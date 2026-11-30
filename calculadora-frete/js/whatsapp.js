/*
 * Monta a mensagem pronta e o link do WhatsApp.
 *
 * Só monta texto: não envia nada sozinho. Quem envia é a pessoa,
 * apertando "enviar" no WhatsApp. Nenhum dado fica guardado.
 *
 * Reaproveitável depois no agendamento.
 */
(function (global) {
  "use strict";

  // "Rua Balduíno Taques, 500 – Centro, Ponta Grossa"
  function enderecoCompleto(e) {
    var rua = e.rua || e.titulo;
    var linha = rua + (e.numero ? ", " + e.numero : "");
    if (e.nomeLocal && e.nomeLocal !== rua) linha = e.nomeLocal + " – " + linha;
    var lugar = [e.bairro, e.cidade].filter(Boolean).join(", ");
    return lugar ? linha + " – " + lugar : linha;
  }

  /*
   * As coordenadas apontam para a casa/loja certa?
   *  - Endereço do Google com o MESMO número que o Google achou → sim.
   *  - Loja/local do Google (sem número) → sim, o ponto é o próprio local.
   *  - Rua sem número, número trocado à mão ou mapa gratuito → não
   *    (o ponto seria o meio da rua). Aí o link vai pelo endereço escrito.
   */
  function localExato(e) {
    if (!e.placeId) return false;
    return e.numeroGoogle ? e.numero === e.numeroGoogle : !!e.ehEstabelecimento;
  }

  /*
   * Link que abre o endereço no Google Maps / GPS do celular.
   *   tipo "coordenadas" → link curto (maps.google.com/?q=lat,lon) quando o ponto é exato
   *   tipo "endereco"    → link pelo endereço escrito (mais comprido)
   */
  function linkMapa(e, tipo) {
    var exato = localExato(e);
    if (tipo === "coordenadas" && exato && e.lat != null && e.lon != null) {
      return "https://maps.google.com/?q=" + e.lat.toFixed(5) + "," + e.lon.toFixed(5);
    }
    var rua = e.rua || e.titulo;
    var busca = textoParaLink([rua, e.numero, e.bairro, e.cidade, "PR"].filter(Boolean).join(" "));
    if (tipo === "coordenadas") {
      // Sem ponto exato: link curto pela busca do endereço (o Maps acha o número)
      return "https://maps.google.com/?q=" + busca;
    }
    var link = "https://www.google.com/maps/search/?api=1&query=" + busca;
    // Código do local do Google: só quando ele é o lugar exato. (Se for só a RUA,
    // o Maps abriria a rua e ignoraria o número digitado; aí vai só o texto.)
    if (exato) link += "&query_place_id=" + encodeURIComponent(e.placeId);
    return link;
  }

  /*
   * Endereço em formato de link LEGÍVEL: sem acento e com "+" no lugar do espaço.
   * "Rua Octacília Hasselman, 359" → "Rua+Octacilia+Hasselman+359"
   * (em vez de "Rua%20Octac%C3%ADlia%20Hasselman%2C%20359"). O Google Maps entende igual.
   */
  function textoParaLink(texto) {
    return String(texto)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")   // tira acentos
      .replace(/[^A-Za-z0-9]+/g, " ")                        // tira vírgulas, &, # etc.
      .trim()
      .replace(/ /g, "+");
  }

  function formatarData(iso) {           // "2026-12-05" → "05/12/2026"
    if (!iso) return "";
    var p = iso.split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso;
  }

  // tipoLink: "coordenadas", "endereco" ou null (sem link)
  function blocoEndereco(rotulo, e, tipoLink) {
    var linhas = ["*" + rotulo + ":* " + enderecoCompleto(e)];
    if (e.complemento) linhas.push("Complemento: " + e.complemento);
    if (tipoLink) linhas.push("Mapa: " + linkMapa(e, tipoLink));
    return linhas.join("\n");
  }

  /**
   * @param {Object} d
   *   retirada: { titulo, rua, bairro, cidade, nomeLocal, numero, complemento, placeId, lat, lon }
   *   entregas: [ { (mesmos campos do endereço), minutos, valorTexto, obs } ]   ← uma ou várias
   *   (a quilometragem NÃO vai na mensagem: o cliente lê o texto antes de enviar)
   *   totalTexto, tipo (ex.: "entrega avulsa", "3 entregas agrupadas"),
   *   cargaEspecial (bool), parceiro (texto ou null),
   *   data ("AAAA-MM-DD"), horario ("HH:MM"), oQue (texto)
   */
  function montarMensagem(d, config) {
    var aCombinar = "(a combinar)";
    var especial = d.cargaEspecial ? "\nCarga especial: sim" : "";
    // Interruptores do config.js → mensagem (com valores padrão se faltarem)
    var opcoes = config.mensagem || {};
    var tipoLink = opcoes.linkMapa === "endereco" ? "endereco" : "coordenadas";
    var partes = [
      "*Pedido de entrega – " + config.empresa.nome + "*" + (d.parceiro ? "\nCliente: " + d.parceiro : ""),
      blocoEndereco("Retirada", d.retirada, opcoes.linkMapaRetirada ? tipoLink : null),
    ];

    if (d.entregas.length === 1) {
      var e = d.entregas[0];
      partes.push(blocoEndereco("Entrega", e, tipoLink));
      partes.push((e.minutos ? "Tempo de carro: cerca de " + e.minutos + " min\n" : "") +
        "Valor: " + d.totalTexto + (d.tipo ? " (" + d.tipo + ")" : "") + especial);
    } else {
      d.entregas.forEach(function (e, i) {
        partes.push(blocoEndereco("Entrega " + (i + 1), e, tipoLink) + "\n" +
          "Valor: " + e.valorTexto + (e.obs ? " (" + e.obs + ")" : ""));
      });
      partes.push("*Total: " + d.totalTexto + "*" + (d.tipo ? " (" + d.tipo + ")" : "") + especial);
    }

    partes.push("Data: " + (formatarData(d.data) || aCombinar) + "\n" +
      "Horário: " + (d.horario || aCombinar) + "\n" +
      "O que vai ser entregue: " + (d.oQue || aCombinar));
    return partes.join("\n\n");
  }

  function linkWhatsApp(numero, texto) {
    return "https://wa.me/" + String(numero).replace(/\D/g, "") + "?text=" + encodeURIComponent(texto);
  }

  var api = { montarMensagem: montarMensagem, linkWhatsApp: linkWhatsApp, enderecoCompleto: enderecoCompleto, linkMapa: linkMapa };
  global.LFM = global.LFM || {};
  global.LFM.whatsapp = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
