/*
 * Testes técnicos (para quem mexe no código).
 * Rodar no terminal:  node calculadora-frete/testes/tecnicos.js
 *
 * Os testes de PREÇO ficam no testes.html / rodar-testes.js.
 * Aqui ficam: mensagem do WhatsApp, parceiros, plano B dos mapas
 * e a verificação do config.
 */
"use strict";
global.window = global;
require("../config.js");
require("../parceiros.js");
var parceiro = require("../js/parceiro.js");
var precos = require("../js/precos.js");
var whatsapp = require("../js/whatsapp.js");
var mapas = require("../js/mapas.js");
var verificarConfig = require("./verificar-config.js");

var falhas = 0, total = 0;
function ok(condicao, nome) {
  total++;
  if (!condicao) falhas++;
  console.log((condicao ? "OK    " : "FALHA ") + nome);
}
function copia(x) { return JSON.parse(JSON.stringify(x)); }
var CFG = global.LFM_CONFIG;

// ---------------- WhatsApp ----------------
(function () {
  var ret = { rua: "Rua Balduíno Taques", numero: "500", bairro: "Centro", cidade: "Ponta Grossa", complemento: "casa amarela" };
  var ent = { rua: "Avenida General Carlos Cavalcanti", numero: "4748", bairro: "Uvaranas", cidade: "Ponta Grossa",
              nomeLocal: "Floricultura X", placeId: "ChIJ123", numeroGoogle: "4748" };
  var msg = whatsapp.montarMensagem({ retirada: ret, entregas: [Object.assign({ minutos: 11, valorTexto: "R$ 29,20" }, ent)],
    totalTexto: "R$ 29,20", tipo: "entrega avulsa", parceiro: "Cliente A", data: "2026-12-05", horario: "14:30", oQue: "" }, CFG);
  ok(msg.indexOf("*Retirada:* Rua Balduíno Taques, 500 – Centro, Ponta Grossa") >= 0, "mensagem: endereço de retirada completo");
  ok(msg.indexOf("*Entrega:* Floricultura X – Avenida General Carlos Cavalcanti, 4748 – Uvaranas, Ponta Grossa") >= 0, "mensagem: nome da loja na entrega");
  ok(msg.indexOf("Complemento: casa amarela") >= 0, "mensagem: complemento");
  ok(msg.indexOf("Valor: R$ 29,20 (entrega avulsa)") >= 0, "mensagem: valor e tipo");
  ok(msg.indexOf("Cliente: Cliente A") >= 0, "mensagem: nome do parceiro");
  ok(msg.indexOf("Data: 05/12/2026") >= 0 && msg.indexOf("O que vai ser entregue: (a combinar)") >= 0, "mensagem: data formatada e campo vazio 'a combinar'");

  // Pedido com 3 entregas (uma fora da cidade)
  var e2 = { rua: "Rua Ermelino de Leão", numero: "10", bairro: "Olarias", cidade: "Ponta Grossa", minutos: 4, valorTexto: "R$ 12,00" };
  var e3 = { rua: "Rua X", numero: "5", cidade: "Carambeí", minutos: 20, valorTexto: "R$ 100,00", obs: "fora de Ponta Grossa, ida e volta" };
  var grupo = whatsapp.montarMensagem({ retirada: ret,
    entregas: [Object.assign({ minutos: 8, valorTexto: "R$ 14,00" }, ent), e2, e3],
    totalTexto: "R$ 126,00", tipo: "3 entregas agrupadas" }, CFG);
  ok(grupo.indexOf("*Entrega 1:* Floricultura X") >= 0 && grupo.indexOf("*Entrega 2:* Rua Ermelino de Leão, 10") >= 0 &&
     grupo.indexOf("*Entrega 3:* Rua X, 5 – Carambeí") >= 0, "mensagem com várias entregas: numera cada uma");
  ok(grupo.indexOf("Valor: R$ 12,00") >= 0 && grupo.indexOf("Valor: R$ 100,00 (fora de Ponta Grossa, ida e volta)") >= 0,
     "mensagem com várias entregas: valor de cada uma");
  ok(!/\bkm\b/i.test(msg) && !/\bkm\b/i.test(grupo), "mensagem não mostra quilometragem (o cliente lê antes de enviar)");
  ok(msg.indexOf("Tempo de carro: cerca de 11 min") >= 0, "mensagem de 1 entrega mostra o tempo de carro");
  ok(grupo.indexOf("*Total: R$ 126,00* (3 entregas agrupadas)") >= 0, "mensagem com várias entregas: total");

  // ---- Links curtos (coordenadas) ----
  var casaGoogle = { rua: "Rua A", numero: "500", numeroGoogle: "500", placeId: "ID1", lat: -25.1058912, lon: -50.1569034, cidade: "Ponta Grossa" };
  var CURTO = "https://maps.google.com/?q=-25.10589,-50.15690";
  ok(whatsapp.linkMapa(casaGoogle, "coordenadas") === CURTO, "link curto: endereço do Google com o mesmo número");
  ok(whatsapp.linkMapa(Object.assign({}, casaGoogle, { numero: "510" }), "coordenadas") === "https://maps.google.com/?q=Rua+A+510+Ponta+Grossa+PR",
     "link curto: número trocado à mão → link curto pelo endereço");
  ok(whatsapp.linkMapa(Object.assign({}, casaGoogle, { numeroGoogle: "", numero: "77" }), "coordenadas") === "https://maps.google.com/?q=Rua+A+77+Ponta+Grossa+PR",
     "link curto: rua sem número no Google → link curto pelo endereço");
  ok(whatsapp.linkMapa(Object.assign({}, casaGoogle, { numeroGoogle: "", numero: "S/N", ehEstabelecimento: true }), "coordenadas") === CURTO,
     "link curto: loja/local do Google → coordenadas do local");
  ok(whatsapp.linkMapa({ rua: "Rua A", numero: "500", lat: -25.1, lon: -50.1, cidade: "Ponta Grossa" }, "coordenadas") === "https://maps.google.com/?q=Rua+A+500+Ponta+Grossa+PR",
     "link curto: mapa gratuito (sem Google) → link curto pelo endereço");
  var legivel = whatsapp.linkMapa({ rua: "Rua Octacília Hasselman de Oliveira", numero: "359", bairro: "Jardim Carvalho", cidade: "Ponta Grossa", nomeLocal: "Track&Field" }, "coordenadas");
  ok(legivel === "https://maps.google.com/?q=Rua+Octacilia+Hasselman+de+Oliveira+359+Jardim+Carvalho+Ponta+Grossa+PR",
     "link pelo endereço legível: sem acento, sem %20, com +");
  ok(whatsapp.linkMapa(casaGoogle, "endereco").indexOf("/maps/search/?api=1&query=Rua+A+500") > 0, 'link: interruptor "endereco" volta o link do Google com o código do local');
  var ruaSemNumero = whatsapp.linkMapa(Object.assign({}, casaGoogle, { numeroGoogle: "", numero: "22" }), "endereco");
  ok(ruaSemNumero.indexOf("query=Rua+A+22") > 0 && ruaSemNumero.indexOf("query_place_id") < 0,
     "link comprido: rua sem número no Google não leva o código da rua (senão o Maps ignora o nº 22)");

  var pedido = { retirada: Object.assign({}, casaGoogle, { rua: "Rua da Loja" }),
    entregas: [Object.assign({ minutos: 5, valorTexto: "R$ 15,00" }, casaGoogle)], totalTexto: "R$ 15,00", tipo: "entrega avulsa" };
  var padrao = whatsapp.montarMensagem(pedido, CFG);
  var blocoRetirada = padrao.split("\n\n")[1];
  ok(blocoRetirada.indexOf("*Retirada:* Rua da Loja, 500") === 0 && blocoRetirada.indexOf("Mapa:") < 0,
     "mensagem padrão: retirada com endereço escrito e SEM link");
  ok(padrao.indexOf("Mapa: " + CURTO) > 0, "mensagem padrão: entrega com link curto");
  var cfgLigado = copia(CFG); cfgLigado.mensagem.linkMapaRetirada = true;
  ok(whatsapp.montarMensagem(pedido, cfgLigado).split("\n\n")[1].indexOf("Mapa: " + CURTO) > 0,
     "interruptor linkMapaRetirada: true → link volta na retirada");
  var cfgSemSecao = copia(CFG); delete cfgSemSecao.mensagem;
  ok(whatsapp.montarMensagem(pedido, cfgSemSecao).indexOf("Mapa: " + CURTO) > 0, "config sem a seção mensagem: usa o padrão (curto, sem retirada)");

  ok(whatsapp.linkMapa(ent).indexOf("query_place_id=ChIJ123") > 0, "mapa: usa o código do local do Google");
  ok(whatsapp.linkMapa(Object.assign({}, ent, { numero: "100" })).indexOf("query_place_id") < 0, "mapa: número trocado à mão → não usa o código do local");
  ok(whatsapp.linkWhatsApp("+55 (42) 99949-8859", "oi").indexOf("https://wa.me/5542999498859?text=oi") === 0, "link do WhatsApp só com números");
})();

// ---------------- Parceiros ----------------
(function () {
  var antes = JSON.stringify(CFG);
  var c = parceiro.montarConfig(CFG, global.LFM_PARCEIROS, "cliente-a");
  ok(c.valorMinimoEntrega === 20 && c.parceiroNome === "Cliente A", "parceiro: aplica mínimo e nome");
  ok(c.dentroDaCidade.modalidades.avulsa.faixas[0].valor === 15, "parceiro: mantém o resto da tabela padrão");
  ok(JSON.stringify(CFG) === antes, "parceiro: não altera a tabela padrão");
  ok(!parceiro.montarConfig(CFG, global.LFM_PARCEIROS, "nao-existe").parceiroAtivo, "parceiro: código desconhecido → tabela padrão");
  ok(!parceiro.montarConfig(CFG, global.LFM_PARCEIROS, "__proto__").parceiroAtivo &&
     !parceiro.montarConfig(CFG, global.LFM_PARCEIROS, "constructor").parceiroAtivo, "parceiro: códigos esquisitos no link são ignorados");
})();

// ---------------- Pedido com várias entregas ----------------
(function () {
  var c = parceiro.montarConfig(CFG, global.LFM_PARCEIROS, "cliente-a");
  ok(precos.podeAgrupar(CFG) && !precos.podeAgrupar(c), "agrupar: padrão pode, cliente só-avulsa não pode");
  var um = precos.calcularPedido({ entregas: [{ distanciaKm: 4, dentroDaCidade: true }] }, CFG);
  var dois = precos.calcularPedido({ entregas: [{ distanciaKm: 4, dentroDaCidade: true }, { distanciaKm: 4, dentroDaCidade: true }] }, CFG);
  ok(um.modalidade === "avulsa" && um.total === 18 && dois.modalidade === "agrupada" && dois.total === 28,
     "agrupar: 1 entrega avulsa (18), 2 entregas agrupadas (14 + 14)");
  var erro = false;
  try { precos.calcularPedido({ entregas: [] }, CFG); } catch (e) { erro = true; }
  ok(erro, "pedido sem entregas é recusado");
})();

// ---------------- Preço: entradas inválidas ----------------
(function () {
  var erro = 0;
  [-1, NaN, "abc"].forEach(function (km) {
    try { precos.calcularFrete({ distanciaKm: km, dentroDaCidade: true, modalidade: "avulsa" }, CFG); } catch (e) { erro++; }
  });
  ok(erro === 3, "preço: recusa distância inválida");
  ok(mapas.mesmaCidade("PONTA GROSSA ", "Ponta Grossa") && mapas.mesmaCidade("Carambei", "Carambeí"), "cidade: ignora acento, maiúscula e espaço");
})();

// ---------------- Verificação do config ----------------
(function () {
  ok(verificarConfig(CFG, global.LFM_PARCEIROS).length === 0, "config atual: sem avisos");
  var ruim = copia(CFG);
  ruim.empresa.whatsapp = "(42) 99949-8859";
  ruim.dentroDaCidade.modalidades.avulsa.faixas[1].ate = 2;
  var avisos = verificarConfig(ruim, {
    "Cliente B": { ajustes: { valorMinimoEntraga: 20, modalidadesPermitidas: ["Avulsa"] } },
  });
  var texto = avisos.join("\n");
  ok(/whatsapp/.test(texto), "verificação: pega WhatsApp com pontuação");
  ok(/ordem crescente/.test(texto), "verificação: pega faixas fora de ordem");
  ok(/valorMinimoEntraga/.test(texto), "verificação: pega erro de digitação no parceiro");
  ok(/"Avulsa" não existe/.test(texto), "verificação: pega modalidade com nome errado");
  ok(/letras minúsculas/.test(texto), "verificação: pega código de parceiro com espaço/maiúscula");
})();

// ---------------- Interruptor do plano B (config.js → mapas.planoB) ----------------
async function testesInterruptor() {
  var erroOriginal = console.error, avisoOriginal = console.warn;
  console.error = function () {}; console.warn = function () {};     // avisos esperados aqui
  function cfgMapas(mudancas) { return Object.assign(copia(CFG.mapas), mudancas); }
  var semChave = mapas.criar(cfgMapas({ provedor: "google", planoB: false }), { google: "COLE_SUA_CHAVE_GOOGLE_AQUI", ors: "x" });
  var e = await semChave.buscar("Rua A").catch(function (x) { return x; });
  ok(semChave.nome === "google" && e && e.semChave, "plano B desligado + sem chave do Google → erro claro (não usa o gratuito)");
  ok(mapas.criar(cfgMapas({ provedor: "google", planoB: true }), { google: "", ors: "x" }).nome === "gratis", "plano B ligado + sem chave → mapa gratuito");
  ok(mapas.criar(cfgMapas({ provedor: "google", planoB: false }), { google: "CHAVE-DE-TESTE-1234567890", ors: "x" }).nome === "google", "plano B desligado + com chave → só Google");
  ok(mapas.criar(cfgMapas({ provedor: "gratis" }), { google: "CHAVE-DE-TESTE-1234567890", ors: "x" }).nome === "gratis", 'provedor "gratis" → só o mapa gratuito');
  ok(CFG.mapas.planoB === false, "config atual: plano B desligado (decisão do Luiz)");
  ok(CFG.mapas.provedor === "gratis" && mapas.criar(CFG.mapas, { google: "CHAVE-DE-TESTE-1234567890", ors: "x" }).nome === "gratis",
     "config atual: mapa gratuito na fase de testes (mesmo com chave do Google no chave.js)");
  console.error = erroOriginal; console.warn = avisoOriginal;
}

// ---------------- Erros do Google explicados em português ----------------
(function () {
  function erro(motivo, msg, status) { var e = new Error(msg || ""); e.motivo = motivo; e.status = status; return e; }
  var x = mapas.explicarErro;
  ok(/chave do Google no chave.js está errada/.test(x(erro("API_KEY_INVALID", "API key not valid"))), "erro Google: chave inválida");
  ok(/faturamento/.test(x(erro("BILLING_DISABLED", "This API method requires billing to be enabled"))), "erro Google: faturamento desativado (reembolso)");
  ok(/travada para um site/.test(x(erro("API_KEY_HTTP_REFERRER_BLOCKED", "Requests from referer <empty> are blocked."))), "erro Google: chave travada para site");
  ok(/Routes API não está ativado/.test(x(erro("SERVICE_DISABLED", "Routes API has not been used in project"), "Routes API")), "erro Google: serviço não ativado");
  ok(/não tem permissão/.test(x(erro("API_KEY_SERVICE_BLOCKED", "Requests to this API ... are blocked."))), "erro Google: chave sem permissão para o serviço");
  ok(/limite diário/.test(x(erro("RESOURCE_EXHAUSTED", "Quota exceeded", 429))), "erro Google: passou do limite diário");
  ok(/FATURAMENTO/.test(x(erro("PERMISSION_DENIED", "busca Google 403: The caller does not have permission", 403))),
     "erro Google: permissão negada para a conta (caso do Luiz em 01/12) aponta o faturamento");
  ok(/código: ALGO_NOVO/.test(x(erro("ALGO_NOVO", "erro estranho", 500))), "erro Google desconhecido mostra o código");
})();

// ---------------- Plano B dos mapas (com motores de mentira) ----------------
function motorFalso(nome, falhar) {
  var chamadas = [];
  function f(tipo, valor) {
    return function () {
      chamadas.push(tipo);
      if (falhar && falhar[tipo]) return Promise.reject(falhar[tipo]);
      return Promise.resolve(valor);
    };
  }
  return { nome: nome, chamadas: chamadas,
    buscar: f("buscar", [{ titulo: nome }]),
    detalhar: f("detalhar", { lat: 1, lon: 2 }),
    rota: f("rota", { km: nome === "google" ? 7 : 7.5, minutos: 10 }) };
}
function erroHttp() { return new Error("403"); }
function erroAbort() { var e = new Error("abort"); e.name = "AbortError"; return e; }

async function testesPlanoB() {
  console.warn = function () {};   // o aviso "usando o mapa gratuito" é esperado aqui
  var g = motorFalso("google"), r = motorFalso("gratis");
  var m = mapas._comReserva(g, r);
  await m.buscar("x");
  ok(m.nome === "google" && r.chamadas.length === 0, "plano B: Google funcionando → não usa o gratuito");

  g = motorFalso("google", { buscar: erroHttp() }); r = motorFalso("gratis");
  m = mapas._comReserva(g, r);
  var res = await m.buscar("x");
  ok(res[0].titulo === "gratis" && m.nome === "gratis", "plano B: busca do Google falha → usa o gratuito na hora");
  await m.rota({}, {});
  ok(g.chamadas.indexOf("rota") < 0, "plano B: depois de trocar, nem tenta mais o Google");

  g = motorFalso("google", { rota: erroHttp() }); r = motorFalso("gratis");
  m = mapas._comReserva(g, r);
  var rota = await m.rota({}, {});
  ok(rota.km === 7.5, "plano B: rota do Google falha → rota pelo gratuito");

  g = motorFalso("google", { buscar: erroAbort() }); r = motorFalso("gratis");
  m = mapas._comReserva(g, r);
  await m.buscar("x").catch(function () {});
  ok(m.nome === "google" && r.chamadas.length === 0, "plano B: busca cancelada (pessoa ainda digitando) não troca de motor");

  var navOriginal = Object.getOwnPropertyDescriptor(global, "navigator");
  Object.defineProperty(global, "navigator", { value: { onLine: false }, configurable: true });
  g = motorFalso("google", { buscar: erroHttp() }); r = motorFalso("gratis");
  m = mapas._comReserva(g, r);
  await m.buscar("x").catch(function () {});
  ok(m.nome === "google", "plano B: celular sem internet não troca de motor");
  if (navOriginal) Object.defineProperty(global, "navigator", navOriginal); else delete global.navigator;

  g = motorFalso("google", { detalhar: erroHttp() }); r = motorFalso("gratis");
  m = mapas._comReserva(g, r);
  var e = await m.detalhar({ placeId: "x" }).catch(function (x) { return x; });
  ok(e && e.digitarDeNovo && m.nome === "gratis", "plano B: detalhe do Google falha → pede para digitar de novo (já no gratuito)");
}

testesInterruptor().then(testesPlanoB).then(function () {
  console.log("\n" + (total - falhas) + "/" + total + " testes técnicos passaram");
  process.exit(falhas ? 1 : 0);
});
