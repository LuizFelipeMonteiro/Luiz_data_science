/*
 * Conversa com os serviços de mapa.
 *
 * Existem dois "motores" com as mesmas funções:
 *   - google  → Google Places (endereço COM número) + Google Routes (distância)
 *   - gratis  → Photon/OpenStreetMap (endereço) + OpenRouteService (distância)
 *
 * Qual usar fica em config.js → mapas.provedor.
 * O plano B (gratuito quando o Google falha) é o interruptor mapas.planoB.
 *
 * Cada motor tem:
 *   buscar(texto, sinal, sessao)  → sugestões enquanto a pessoa digita
 *   detalhar(item, sessao)        → completa a sugestão escolhida (coordenadas, número, bairro…)
 *   rota(origem, destino)         → { km, minutos } de carro
 */
(function (global) {
  "use strict";

  // ============================================================
  //  Utilidades
  // ============================================================

  function normalizar(texto) {
    return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  }

  function mesmaCidade(cidade, nomeCidade) {
    return normalizar(cidade) === normalizar(nomeCidade);
  }

  // Quantas das palavras digitadas (3+ letras) aparecem no título
  function notaParecido(texto, titulo) {
    var t = normalizar(titulo);
    return normalizar(texto).split(/\s+/).filter(function (p) {
      return p.length >= 3 && t.indexOf(p) >= 0;
    }).length;
  }

  // Lê a resposta e transforma erro do serviço em mensagem legível
  function lerJson(r, nome) {
    return r.json().catch(function () { return null; }).then(function (dados) {
      if (!r.ok) {
        var e = dados && dados.error;
        var msg = e && (e.message || (typeof e === "string" ? e : ""));
        var erro = new Error(nome + " " + r.status + (msg ? ": " + msg : ""));
        erro.status = r.status;
        erro.motivo = motivoDoErro(e);      // ex.: "BILLING_DISABLED", "API_KEY_INVALID"
        throw erro;
      }
      return dados;
    });
  }

  // O Google manda o motivo do erro em error.details[].reason (ou error.status)
  function motivoDoErro(e) {
    if (!e || typeof e !== "object") return "";
    var comMotivo = (e.details || []).filter(function (d) { return d && d.reason; })[0];
    return (comMotivo && comMotivo.reason) || e.status || "";
  }

  /*
   * Traduz um erro do Google para português, dizendo o que fazer.
   * Usado no testes.html (botão "Testar conexão com os mapas") e no Console (F12).
   */
  function explicarErro(erro, servico) {
    var m = ((erro && erro.motivo) || "") + " " + ((erro && erro.message) || "");
    servico = servico || "serviço do Google";
    if (/API_KEY_INVALID|API key not valid/i.test(m)) {
      return "A chave do Google no chave.js está errada ou incompleta. Copie de novo em console.cloud.google.com → APIs e serviços → Credenciais e cole entre as aspas.";
    }
    if (/BILLING|billing/.test(m)) {
      return "O faturamento da conta Google está desativado (pode ter sido o reembolso). Em console.cloud.google.com → Faturamento, confira se a conta está ativa e ligada ao projeto LFM Calculadora.";
    }
    if (/REFERRER|referer/i.test(m)) {
      return "A chave do Google está travada para um site (Credenciais → editar chave → Restrições de aplicativo). Para testar no computador, deixe \"Nenhuma\" por enquanto.";
    }
    if (/SERVICE_DISABLED|has not been used|it is disabled/i.test(m)) {
      return "O " + servico + " não está ativado. Ative em console.cloud.google.com → APIs e serviços → Biblioteca.";
    }
    if (/API_KEY_SERVICE_BLOCKED|are blocked/i.test(m)) {
      return "A chave não tem permissão para o " + servico + ". Em Credenciais → editar chave → Restrições de API, marque Places API (New) e Routes API.";
    }
    if (/RESOURCE_EXHAUSTED|RATE_LIMIT|quota/i.test(m) || (erro && erro.status === 429)) {
      return "Passou do limite diário de pedidos ao Google. Amanhã volta sozinho; para aumentar, mude a cota no console do Google.";
    }
    if (erro && erro.name === "TypeError") {
      return "Não foi possível falar com o Google (sem internet, ou o navegador bloqueou o pedido).";
    }
    // Permissão negada sem motivo específico: problema na conta/projeto, não num serviço só
    if (/PERMISSION_DENIED|caller does not have permission/i.test(m)) {
      return "O Google negou permissão para a conta inteira (busca e rotas). Quase sempre é o FATURAMENTO: " +
        "a conta de faturamento foi encerrada ou suspensa (por exemplo, depois de um reembolso) ou o projeto ficou sem conta ligada. " +
        "Confira em console.cloud.google.com → Faturamento e veja se chegou e-mail do Google Cloud. " +
        "Se o faturamento estiver ativo, confira a chave em APIs e serviços → Credenciais.";
    }
    return "O Google recusou o pedido: " + ((erro && erro.message) || "erro desconhecido") +
      (erro && erro.motivo ? " (código: " + erro.motivo + ")" : "");
  }

  // Identificador de "sessão" do Google: junta as buscas de UM endereço
  // com o detalhe escolhido, para o Google cobrar como um pacote só.
  function novaSessao() {
    if (global.crypto && global.crypto.randomUUID) return global.crypto.randomUUID();
    return "s-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }

  // ============================================================
  //  Motor GOOGLE
  // ============================================================

  function motorGoogle(cfg, chave) {
    var g = cfg.google;

    function cabecalhos(campos) {
      var h = { "Content-Type": "application/json", "X-Goog-Api-Key": chave };
      if (campos) h["X-Goog-FieldMask"] = campos;
      return h;
    }

    function buscar(texto, sinal, sessao) {
      return fetch(g.autocompleteUrl, {
        method: "POST",
        signal: sinal,
        headers: cabecalhos(),
        body: JSON.stringify({
          input: texto,
          languageCode: "pt-BR",
          regionCode: "br",
          includedRegionCodes: ["br"],
          locationBias: { circle: {
            center: { latitude: cfg.centro.lat, longitude: cfg.centro.lon },
            radius: g.raioBuscaMetros,
          } },
          sessionToken: sessao,
        }),
      })
        .then(function (r) { return lerJson(r, "busca Google"); })
        .then(function (dados) {
          return (dados.suggestions || [])
            .filter(function (s) { return s.placePrediction; })
            .slice(0, 5)
            .map(function (s) {
              var p = s.placePrediction;
              var fmt = p.structuredFormat || {};
              var tipos = p.types || [];
              return {
                placeId: p.placeId,
                titulo: (fmt.mainText && fmt.mainText.text) || (p.text && p.text.text) || "",
                subtitulo: ((fmt.secondaryText && fmt.secondaryText.text) || "").replace(/, Brasil$|, Brazil$/, ""),
                ehEstabelecimento: tipos.indexOf("establishment") >= 0,
              };
            });
        });
    }

    // Pega um pedaço do endereço pelo tipo (ex.: "route" = rua)
    function parte(componentes, tipo, curto) {
      for (var i = 0; i < componentes.length; i++) {
        if ((componentes[i].types || []).indexOf(tipo) >= 0) {
          return curto ? componentes[i].shortText : componentes[i].longText;
        }
      }
      return "";
    }

    function detalhar(item, sessao) {
      var url = g.detalhesUrl + encodeURIComponent(item.placeId) +
        "?languageCode=pt-BR&regionCode=br&sessionToken=" + encodeURIComponent(sessao);
      // Só os campos do pacote básico ("Essentials"), que é o mais barato
      return fetch(url, { headers: cabecalhos("location,addressComponents,formattedAddress") })
        .then(function (r) { return lerJson(r, "detalhe Google"); })
        .then(function (d) {
          var c = d.addressComponents || [];
          return Object.assign({}, item, {
            lat: d.location.latitude,
            lon: d.location.longitude,
            rua: parte(c, "route"),
            numero: parte(c, "street_number"),
            numeroGoogle: parte(c, "street_number"),   // para saber se a pessoa trocou o número depois
            bairro: parte(c, "sublocality_level_1") || parte(c, "sublocality") || parte(c, "neighborhood"),
            cidade: parte(c, "administrative_area_level_2") || parte(c, "locality"),   // município
            nomeLocal: item.ehEstabelecimento ? item.titulo : "",
            enderecoGoogle: d.formattedAddress || "",
          });
        });
    }

    function rota(origem, destino) {
      function ponto(e) { return { location: { latLng: { latitude: e.lat, longitude: e.lon } } }; }
      return fetch(g.rotasUrl, {
        method: "POST",
        headers: cabecalhos("routes.distanceMeters,routes.duration"),
        body: JSON.stringify({
          origin: ponto(origem),
          destination: ponto(destino),
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_UNAWARE",   // pacote básico, sem trânsito em tempo real
        }),
      })
        .then(function (r) { return lerJson(r, "rota Google"); })
        .then(function (d) {
          if (!d.routes || !d.routes.length) throw new Error("rota Google: nenhuma rota encontrada");
          var segundos = parseFloat(String(d.routes[0].duration || "0").replace("s", ""));
          return { km: d.routes[0].distanceMeters / 1000, minutos: segundos / 60 };
        });
    }

    return { nome: "google", buscar: buscar, detalhar: detalhar, rota: rota };
  }

  // ============================================================
  //  Motor GRATUITO (Photon + OpenRouteService)
  // ============================================================

  function motorGratis(cfg, chaveOrs) {
    var gr = cfg.gratis;

    function titulo(p) {
      if (p.type === "street") return p.name;
      if (p.type === "house" && p.street) {
        return p.name && p.name !== p.street
          ? p.name + " – " + p.street + (p.housenumber ? ", " + p.housenumber : "")
          : p.street + (p.housenumber ? ", " + p.housenumber : "");
      }
      return p.name || p.street || "";
    }

    function subtitulo(p) {
      var partes = [];
      if (p.type !== "street" && p.type !== "house" && p.street) {
        partes.push(p.street + (p.housenumber ? ", " + p.housenumber : ""));
      }
      if (p.district && p.district !== p.name) partes.push(p.district);
      if (p.city && p.city !== p.name) partes.push(p.city);
      else if (p.county && p.county !== p.name) partes.push(p.county);
      return partes.join(" · ");
    }

    function buscarPhoton(texto, sinal) {
      var url = new URL(gr.buscaUrl);
      url.searchParams.set("q", texto);
      url.searchParams.set("lat", cfg.centro.lat);
      url.searchParams.set("lon", cfg.centro.lon);
      url.searchParams.set("bbox", gr.regiao.join(","));
      url.searchParams.set("limit", 8);
      url.searchParams.set("lang", "default");

      return fetch(url, { signal: sinal })
        .then(function (r) { return lerJson(r, "busca"); })
        .then(function (dados) {
          var vistos = {};
          return dados.features
            .map(function (f) {
              var p = f.properties;
              var ehLocal = p.type !== "street" && p.type !== "house";   // loja, escola, praça…
              return {
                titulo: titulo(p),
                subtitulo: subtitulo(p),
                rua: p.type === "street" ? p.name : (p.street || ""),
                numero: p.housenumber || "",
                nomeLocal: ehLocal || (p.type === "house" && p.name && p.name !== p.street) ? (p.name || "") : "",
                bairro: p.district || "",
                cidade: p.city || (p.type === "city" ? p.name : "") || p.county || "",
                lat: f.geometry.coordinates[1],
                lon: f.geometry.coordinates[0],
              };
            })
            .filter(function (s) {             // tira sugestões repetidas
              var k = s.titulo + "|" + s.subtitulo;
              if (!s.titulo || vistos[k]) return false;
              vistos[k] = true;
              return true;
            })
            // quem tem no nome as palavras digitadas sobe para o topo
            .map(function (s, i) { return { s: s, i: i, nota: notaParecido(texto, s.titulo) }; })
            .sort(function (a, b) { return b.nota - a.nota || a.i - b.i; })
            .map(function (x) { return x.s; })
            .slice(0, 5);
        });
    }

    // Busca RESERVA (OpenRouteService), usada quando o Photon não responde.
    // Acha ruas pelo nome e alguns locais; não aceita o número no texto, então ele é tirado.
    function buscarReserva(texto, sinal) {
      if (!chaveOrs) return Promise.reject(new Error("sem chave de rotas (arquivo chave.js)"));
      var semNumero = texto.replace(/[,\s]+\d+[a-zA-Z]?\s*$/, "").trim() || texto;
      var url = new URL(gr.buscaReservaUrl);
      url.searchParams.set("api_key", chaveOrs);
      url.searchParams.set("text", semNumero);
      url.searchParams.set("focus.point.lat", cfg.centro.lat);
      url.searchParams.set("focus.point.lon", cfg.centro.lon);
      url.searchParams.set("boundary.country", "BRA");
      url.searchParams.set("boundary.rect.min_lon", gr.regiao[0]);
      url.searchParams.set("boundary.rect.min_lat", gr.regiao[1]);
      url.searchParams.set("boundary.rect.max_lon", gr.regiao[2]);
      url.searchParams.set("boundary.rect.max_lat", gr.regiao[3]);
      url.searchParams.set("size", 6);

      return fetch(url, { signal: sinal })
        .then(function (r) { return lerJson(r, "busca reserva"); })
        .then(function (dados) {
          var vistos = {};
          return (dados.features || [])
            .map(function (f) {
              var p = f.properties;
              var cidade = p.locality || p.localadmin || (p.layer === "locality" ? p.name : "") || p.county || "";
              var ehRua = p.layer === "street";
              var ehEndereco = p.layer === "address";
              var rua = ehRua ? p.name : (p.street || "");
              var sub = [];
              if (!ehRua && !ehEndereco && p.street) sub.push(p.street + (p.housenumber ? ", " + p.housenumber : ""));
              if (p.neighbourhood) sub.push(p.neighbourhood);
              if (cidade && cidade !== p.name) sub.push(cidade);
              return {
                titulo: ehEndereco ? rua + (p.housenumber ? ", " + p.housenumber : "") : p.name,
                subtitulo: sub.join(" · "),
                rua: rua,
                numero: p.housenumber || "",
                nomeLocal: !ehRua && !ehEndereco && p.layer !== "locality" ? p.name : "",
                bairro: p.neighbourhood || "",
                cidade: cidade,
                lat: f.geometry.coordinates[1],
                lon: f.geometry.coordinates[0],
              };
            })
            .filter(function (s) {
              var k = s.titulo + "|" + s.subtitulo;
              if (!s.titulo || vistos[k]) return false;
              vistos[k] = true;
              return true;
            })
            .slice(0, 5);
        });
    }

    // Photon primeiro; se ele não responder, a busca reserva assume
    function buscar(texto, sinal) {
      return buscarPhoton(texto, sinal).catch(function (erro) {
        if (erro && erro.name === "AbortError") throw erro;
        console.warn("Photon (busca de endereços gratuita) não respondeu – usando a busca reserva do OpenRouteService.", erro);
        return buscarReserva(texto, sinal);
      });
    }

    // A sugestão do mapa gratuito já vem completa
    function detalhar(item) { return Promise.resolve(item); }

    function rota(origem, destino) {
      if (!chaveOrs) return Promise.reject(new Error("sem chave de rotas (arquivo chave.js)"));
      var url = new URL(gr.rotaUrl);
      url.searchParams.set("api_key", chaveOrs);
      url.searchParams.set("start", origem.lon + "," + origem.lat);
      url.searchParams.set("end", destino.lon + "," + destino.lat);
      return fetch(url)
        .then(function (r) { return lerJson(r, "rota"); })
        .then(function (d) {
          var resumo = d.features[0].properties.summary;
          return { km: resumo.distance / 1000, minutos: resumo.duration / 60 };
        });
    }

    return { nome: "gratis", buscar: buscar, detalhar: detalhar, rota: rota,
             _buscarPhoton: buscarPhoton, _buscarReserva: buscarReserva };   // separados, para o diagnóstico
  }

  // ============================================================
  //  Escolha do motor
  // ============================================================

  function chavePreenchida(chave) {
    return typeof chave === "string" && chave.length > 20 && chave.indexOf("COLE_") !== 0;
  }

  /*
   * Plano B: usa o Google; se ele falhar (conta pausada, limite diário,
   * Google fora do ar), troca para o gratuito e continua dali em diante.
   * O cliente nunca fica sem calculadora.
   */
  function motorComReserva(principal, reserva) {
    var motor = { nome: principal.nome };
    var usandoReserva = false;

    function trocar(erro) {
      if (usandoReserva) return;
      usandoReserva = true;
      motor.nome = reserva.nome;
      console.warn("Google indisponível – usando o mapa gratuito. Motivo: " + explicarErro(erro), erro);
    }
    function deveTrocar(erro) {
      if (usandoReserva || (erro && erro.name === "AbortError")) return false;
      // celular sem internet: o problema não é o Google, então não troca de motor
      return !(global.navigator && global.navigator.onLine === false);
    }

    motor.buscar = function (texto, sinal, sessao) {
      if (usandoReserva) return reserva.buscar(texto, sinal, sessao);
      return principal.buscar(texto, sinal, sessao).catch(function (erro) {
        if (!deveTrocar(erro)) throw erro;
        trocar(erro);
        return reserva.buscar(texto, sinal, sessao);      // já tenta de novo pelo gratuito
      });
    };

    motor.detalhar = function (item, sessao) {
      if (!item.placeId) return reserva.detalhar(item, sessao);   // sugestão do gratuito
      return principal.detalhar(item, sessao).catch(function (erro) {
        if (deveTrocar(erro)) trocar(erro);
        var e = new Error("Google falhou ao detalhar; digite o endereço de novo");
        e.digitarDeNovo = true;
        throw e;
      });
    };

    // A rota só precisa das coordenadas, então serve para endereços de qualquer motor
    motor.rota = function (origem, destino) {
      if (usandoReserva) return reserva.rota(origem, destino);
      return principal.rota(origem, destino).catch(function (erro) {
        if (!deveTrocar(erro)) throw erro;
        trocar(erro);
        return reserva.rota(origem, destino);
      });
    };

    return motor;
  }

  /*
   * Só Google (plano B desligado): se o Google recusar, o erro segue para a tela
   * (que mostra o botão do WhatsApp) e o Console (F12) explica o motivo.
   */
  function motorSoGoogle(google) {
    function avisar(erro) {
      if (!(erro && erro.name === "AbortError")) console.error("Google recusou: " + explicarErro(erro), erro);
      throw erro;
    }
    return {
      nome: "google",
      buscar: function (texto, sinal, sessao) { return google.buscar(texto, sinal, sessao).catch(avisar); },
      detalhar: function (item, sessao) { return google.detalhar(item, sessao).catch(avisar); },
      rota: function (origem, destino) { return google.rota(origem, destino).catch(avisar); },
    };
  }

  // Sem chave do Google e sem plano B: tudo falha com um motivo claro
  function motorIndisponivel(motivo) {
    function falhar() { var e = new Error(motivo); e.semChave = true; return Promise.reject(e); }
    return { nome: "google", buscar: falhar, detalhar: falhar, rota: falhar };
  }

  function criar(cfg, chaves) {
    if (cfg.provedor !== "google") return motorGratis(cfg, chaves.ors);   // escolheu só o mapa gratuito
    var temChave = chavePreenchida(chaves.google);

    if (cfg.planoB) {
      var gratis = motorGratis(cfg, chaves.ors);
      if (temChave) return motorComReserva(motorGoogle(cfg, chaves.google), gratis);
      console.warn("Chave do Google não encontrada no chave.js – usando o mapa gratuito.");
      return gratis;
    }

    if (!temChave) {
      console.error("Chave do Google não encontrada no chave.js – a busca de endereços não vai funcionar.");
      return motorIndisponivel("Não há chave do Google no chave.js.");
    }
    return motorSoGoogle(motorGoogle(cfg, chaves.google));
  }

  /*
   * Diagnóstico (botão "Testar conexão com os mapas" no testes.html).
   * Faz 1 busca e 1 rota em cada serviço e devolve [{ nome, ok, texto }].
   * Custo: desprezível (2 pedidos ao Google por clique).
   */
  function diagnosticar(cfg, chaves) {
    var resultados = [];
    function ok(nome, texto) { resultados.push({ nome: nome, ok: true, texto: texto }); }
    function falha(nome, texto) { resultados.push({ nome: nome, ok: false, texto: texto }); }
    var centro = { lat: cfg.centro.lat, lon: cfg.centro.lon };
    var uepg = { lat: -25.0947, lon: -50.1033 };          // ponto fixo para testar a rota
    var cadeia = Promise.resolve();
    var soGratis = cfg.provedor !== "google";

    // ---- Google ----
    if (soGratis) {
      ok("Google", 'Desligado de propósito no config.js (mapas.provedor = "' + cfg.provedor + '"). ' +
        'Para ligar: pague a ativação no Google, coloque a chave no chave.js e troque para "google".');
    } else if (!chavePreenchida(chaves.google)) {
      falha("Google", "Não há chave do Google no chave.js desta pasta. Copie o chave.js que tem a chave (ou cole a chave nele). " +
        (cfg.planoB ? "Sem ela, a calculadora usa o mapa gratuito." : "Sem ela, a calculadora não busca endereços (o cliente vê o botão do WhatsApp)."));
    } else {
      var g = motorGoogle(cfg, chaves.google);
      cadeia = cadeia
        .then(function () { return g.buscar("Ponta Grossa", undefined, novaSessao()); })
        .then(function () { ok("Google – busca de endereços", "Funcionando."); },
              function (e) { falha("Google – busca de endereços", explicarErro(e, "Places API (New)")); })
        .then(function () { return g.rota(centro, uepg); })
        .then(function () { ok("Google – rotas", "Funcionando."); },
              function (e) { falha("Google – rotas", explicarErro(e, "Routes API")); });
    }

    // ---- Mapa gratuito: é o principal (provedor "gratis") ou o plano B ----
    if (!soGratis && !cfg.planoB) {
      return cadeia.then(function () {
        ok("Plano B (mapa gratuito)", "Desligado no config.js (mapas.planoB = false). Se o Google falhar, o cliente vê um botão para chamar no WhatsApp.");
        return resultados;
      });
    }
    var rotulo = soGratis ? "Mapa gratuito" : "Plano B";
    var gr = motorGratis(cfg, chaves.ors);
    return cadeia
      .then(function () { return gr._buscarPhoton("Ponta Grossa"); })
      .then(function () { ok(rotulo + " – endereços (Photon)", "Funcionando."); },
            function () { falha(rotulo + " – endereços (Photon)", "Não respondeu (fora do ar ou sem internet). A calculadora usa a busca reserva abaixo, que acha ruas pelo nome, mas não lojas."); })
      .then(function () { return gr._buscarReserva("Rua Nestor Guimaraes"); })
      .then(function (r) {
              if (r.length) ok(rotulo + " – endereços reserva (OpenRouteService)", "Funcionando.");
              else falha(rotulo + " – endereços reserva (OpenRouteService)", "Respondeu, mas não achou uma rua de teste de Ponta Grossa.");
            },
            function (e) {
              falha(rotulo + " – endereços reserva (OpenRouteService)", /sem chave/.test(e.message)
                ? "Não há chave do OpenRouteService no chave.js desta pasta."
                : (e.status === 401 || e.status === 403)
                  ? "A chave do OpenRouteService no chave.js não vale (apagada ou errada). Crie outra em openrouteservice.org → Dashboard e cole no chave.js."
                  : "Recusou o pedido: " + e.message);
            })
      .then(function () { return gr.rota(centro, uepg); })
      .then(function () { ok(rotulo + " – rotas (OpenRouteService)", "Funcionando."); },
            function (e) {
              var texto;
              if (/sem chave/.test(e.message)) texto = "Não há chave do OpenRouteService no chave.js desta pasta.";
              else if (e.status === 401 || e.status === 403) texto = "A chave do OpenRouteService no chave.js não vale (apagada ou errada). Crie outra em openrouteservice.org → Dashboard e cole no chave.js.";
              else texto = "Recusou o pedido: " + e.message;
              falha(rotulo + " – rotas (OpenRouteService)", texto);
            })
      .then(function () { return resultados; });
  }

  global.LFM = global.LFM || {};
  global.LFM.mapas = { criar: criar, mesmaCidade: mesmaCidade, novaSessao: novaSessao, explicarErro: explicarErro, chavePreenchida: chavePreenchida,
                       diagnosticar: diagnosticar, _comReserva: motorComReserva };
  if (typeof module !== "undefined" && module.exports) module.exports = global.LFM.mapas;
})(typeof window !== "undefined" ? window : globalThis);
