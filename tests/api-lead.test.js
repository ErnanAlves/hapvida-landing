// Testes da função /api/lead. Rodar na raiz do projeto: node --test tests/api-lead.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const handler = require('../api/lead.js');

const { _interno } = handler;
const sha = (v) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');

const ENV_CRM = {
  CRM_WEBHOOK_URL: 'https://crm.exemplo.test/api/leads/webhook?tenant_id=1',
  WEBHOOK_SECRET_KEY: 'chave-de-teste',
};
const ENV_META = { ...ENV_CRM, META_PIXEL_ID: '1234567890', META_CAPI_TOKEN: 'token-de-teste' };

let sequencia = 0;
function pedido(body, cabecalhos = {}) {
  sequencia += 1;
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: 'www.crieassessoria.com.br',
      origin: 'https://www.crieassessoria.com.br',
      'x-forwarded-for': `203.0.113.${sequencia % 250}`,
      'user-agent': 'NavegadorDeTeste/1.0',
      ...cabecalhos,
    },
    body,
  };
}

function resposta() {
  return {
    statusCode: 0,
    headers: {},
    corpo: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(c) { this.corpo = c || ''; },
    get json() { return JSON.parse(this.corpo); },
  };
}

function fetchFalso(statusCRM = 201, statusMeta = 200) {
  const chamadas = [];
  const f = async (url, opts) => {
    chamadas.push({ url, opts, corpo: JSON.parse(opts.body) });
    const status = url.includes('graph.facebook.com') ? statusMeta : statusCRM;
    return { status, ok: status >= 200 && status < 300 };
  };
  f.chamadas = chamadas;
  return f;
}

function capturarLogs(fn) {
  const logs = [];
  const original = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  return Promise.resolve(fn()).finally(() => { console.error = original; }).then(() => logs);
}

const leadValido = (extra = {}) => ({
  produto_base: 'saude',
  nome: 'Ana Teste Souza',
  telefone: '85999998888',
  perfil: 'mei',
  cnpj: '53258050000130',
  vidas: '2',
  idades: '34, 31',
  cidade: 'Fortaleza',
  uf: 'CE',
  extra: true,
  intencao: 'revisao',
  pagina: '/',
  eventId: 'evento-teste-123',
  consentimento: false,
  fbp: '',
  fbc: '',
  website: '',
  origem: {
    utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'saude-nov',
    utm_content: 'video1', utm_term: 'mei', fbclid: 'ABC123xyz',
  },
  ...extra,
});

test('CNPJ numérico e alfanumérico', () => {
  assert.equal(_interno.cnpjValido('53.258.050/0001-30'), true);
  assert.equal(_interno.cnpjValido('12.ABC.345/01DE-35'), true);
  assert.equal(_interno.cnpjValido('53.258.050/0001-31'), false);
  assert.equal(_interno.cnpjValido('11111111111111'), false);
});

test('telefone com DDD, com ou sem 55', () => {
  assert.equal(_interno.telefoneNacional('(85) 99999-8888'), '85999998888');
  assert.equal(_interno.telefoneNacional('+55 11 92157-8660'), '11921578660');
  assert.equal(_interno.telefoneNacional('8532221111'), '8532221111');
  assert.equal(_interno.telefoneNacional('85 8999-88'), '');
  assert.equal(_interno.telefoneNacional('85899998888'), '');
});

test('recusa valores fora da lista, inclusive __proto__', () => {
  const { erros } = _interno.validar({ ...leadValido(), perfil: '__proto__', vidas: 'constructor' });
  assert.ok(erros.perfil);
  assert.ok(erros.vidas);
});

test('GET responde 405', async () => {
  const res = resposta();
  await handler({ method: 'GET', headers: {} }, res, { env: ENV_CRM, fetch: fetchFalso() });
  assert.equal(res.statusCode, 405);
});

test('pedido de outro site responde 403', async () => {
  const res = resposta();
  await handler(pedido(leadValido(), { origin: 'https://outro-site.exemplo' }), res, { env: ENV_CRM, fetch: fetchFalso() });
  assert.equal(res.statusCode, 403);
});

test('campo isca preenchido: finge sucesso e não chama nada', async () => {
  const f = fetchFalso();
  const res = resposta();
  await handler(pedido(leadValido({ website: 'http://spam.exemplo' })), res, { env: ENV_META, fetch: f });
  assert.equal(res.statusCode, 200);
  assert.equal(f.chamadas.length, 0);
});

test('dados inválidos: 422 com os campos e nada enviado', async () => {
  const f = fetchFalso();
  const res = resposta();
  await handler(pedido(leadValido({ telefone: '123', uf: 'XX', idades: '35, 200', cnpj: '123' })), res, { env: ENV_CRM, fetch: f });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(Object.keys(res.json.erros).sort(), ['cnpj', 'idades', 'telefone', 'uf']);
  assert.equal(f.chamadas.length, 0);
});

test('grava no CRM no formato combinado e não chama a Meta sem consentimento', async () => {
  const f = fetchFalso(201);
  const res = resposta();
  await handler(pedido(leadValido()), res, { env: ENV_META, fetch: f });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json, { ok: true, crm: 'criado', eventId: 'evento-teste-123' });
  assert.equal(f.chamadas.length, 1);

  const { url, opts, corpo } = f.chamadas[0];
  assert.equal(url, 'https://crm.exemplo.test/api/leads/webhook?tenant_id=1');
  assert.equal(opts.headers['X-Webhook-Key'], 'chave-de-teste');
  assert.equal(corpo.tenant_id, 1);
  assert.equal(corpo.origem, 'site');
  assert.equal(corpo.origem_detalhe, 'Site - Saúde | utm_source=facebook | utm_campaign=saude-nov');
  assert.equal(corpo.campanha, 'saude-nov');
  assert.equal(corpo.plano_saude, 'Plano de Saúde');
  assert.equal(corpo.nome, 'Ana Teste Souza');
  assert.equal(corpo.telefone, '85999998888');
  assert.equal(corpo.cidade, 'Fortaleza');
  assert.equal(corpo.uf, 'CE');
  assert.equal(corpo.cpf_cnpj, '53258050000130');
  assert.match(corpo.necessidade_cliente, /^MEI \| 2 vidas \| Idades: 34, 31 \| Também quer: plano odontológico \| Quer comparar com o plano atual/);
  assert.match(corpo.necessidade_cliente, /utm_source=facebook, utm_medium=paid, utm_campaign=saude-nov, utm_content=video1, utm_term=mei/);
  assert.match(corpo.observacoes, /utm_term=mei/);
  assert.match(corpo.observacoes, /fbclid=ABC123xyz/);
  assert.ok(corpo.necessidade_cliente.length <= 1000 && corpo.observacoes.length <= 1000);
});

test('página de odonto vai como "Plano Odontológico"', async () => {
  const f = fetchFalso(201);
  const res = resposta();
  const body = leadValido({ produto_base: 'odonto', perfil: 'empresa', pagina: '/odonto', extra: false, intencao: '', origem: {} });
  await handler(pedido(body), res, { env: ENV_CRM, fetch: f });
  const { corpo } = f.chamadas[0];
  assert.equal(corpo.plano_saude, 'Plano Odontológico');
  assert.equal(corpo.origem_detalhe, 'Site - Odonto');
  assert.equal(corpo.campanha, undefined);
  assert.match(corpo.necessidade_cliente, /^PME\/CNPJ ou MEI \| 2 vidas/);
});

test('com consentimento: Lead para a Meta com hash e o mesmo event_id', async () => {
  const f = fetchFalso(201, 200);
  const res = resposta();
  const fbc = 'fb.1.1764500000000.ABC123xyz';
  const body = leadValido({ consentimento: true, fbc, fbp: 'fb.1.1764500000000.987654321' });
  await handler(pedido(body), res, { env: ENV_META, fetch: f, agora: 1764500000000 });
  assert.equal(f.chamadas.length, 2);

  const meta = f.chamadas.find((c) => c.url.includes('graph.facebook.com'));
  assert.equal(meta.url, 'https://graph.facebook.com/v24.0/1234567890/events');
  assert.equal(meta.corpo.access_token, 'token-de-teste');
  const ev = meta.corpo.data[0];
  assert.equal(ev.event_name, 'Lead');
  assert.equal(ev.event_id, 'evento-teste-123');
  assert.equal(ev.action_source, 'website');
  assert.equal(ev.event_source_url, 'https://www.crieassessoria.com.br/');
  assert.equal(ev.event_time, 1764500000);
  assert.deepEqual(ev.user_data.ph, [sha('5585999998888')]);
  assert.deepEqual(ev.user_data.fn, [sha('ana')]);
  assert.deepEqual(ev.user_data.ln, [sha('souza')]);
  assert.deepEqual(ev.user_data.ct, [sha('fortaleza')]);
  assert.deepEqual(ev.user_data.st, [sha('ce')]);
  assert.deepEqual(ev.user_data.country, [sha('br')]);
  assert.equal(ev.user_data.fbc, fbc);
  assert.ok(ev.user_data.client_ip_address.startsWith('203.0.113.'));
  const bruto = JSON.stringify(ev);
  assert.ok(!bruto.includes('Ana') && !bruto.includes('85999998888') && !bruto.includes('53258050000130'));
});

test('CRM recusou: responde 502 e o log não tem dados pessoais', async () => {
  const f = fetchFalso(401);
  const res = resposta();
  const logs = await capturarLogs(() => handler(pedido(leadValido()), res, { env: ENV_CRM, fetch: f }));
  assert.equal(res.statusCode, 502);
  assert.equal(res.json.crm, 'crm_http_401');
  assert.equal(logs.length, 1);
  assert.ok(!/Ana|85999998888|53258050000130/.test(logs.join(' ')));
});

test('sem a chave secreta: não chama o CRM', async () => {
  const f = fetchFalso();
  const res = resposta();
  await capturarLogs(() => handler(pedido(leadValido()), res, { env: { CRM_WEBHOOK_URL: ENV_CRM.CRM_WEBHOOK_URL }, fetch: f }));
  assert.equal(res.statusCode, 502);
  assert.equal(res.json.crm, 'crm_nao_configurado');
  assert.equal(f.chamadas.length, 0);
});

test('CRM avisa duplicado (mesmo telefone em 30 dias)', async () => {
  const f = fetchFalso(200);
  const res = resposta();
  await handler(pedido(leadValido()), res, { env: ENV_CRM, fetch: f });
  assert.equal(res.json.crm, 'duplicado');
});

test('formulário sem JavaScript: grava e redireciona para o WhatsApp', async () => {
  const f = fetchFalso(201);
  const res = resposta();
  const body = {
    produto_base: 'odonto', nome: 'João Lima', telefone: '(11) 91234-5678', perfil: 'pf',
    vidas: '3', cidade: 'São Paulo', uf: 'SP', website: '',
  };
  await handler(pedido(body, { 'content-type': 'application/x-www-form-urlencoded' }), res, { env: ENV_CRM, fetch: f });
  assert.equal(res.statusCode, 303);
  assert.match(res.headers.location, /^https:\/\/wa\.me\/5511921578660\?text=/);
  assert.match(decodeURIComponent(res.headers.location), /plano odontológico Hapvida/);
  assert.equal(f.chamadas[0].corpo.plano_saude, 'Plano Odontológico');
});

test('limite: o 9º envio do mesmo IP em 1 minuto é recusado', async () => {
  _interno.zerarLimite();
  const f = fetchFalso(201);
  let ultima;
  for (let i = 0; i < 9; i++) {
    ultima = resposta();
    await handler(pedido(leadValido(), { 'x-forwarded-for': '198.51.100.7' }), ultima, { env: ENV_CRM, fetch: f, agora: 1764500000000 + i });
  }
  assert.equal(ultima.statusCode, 429);
});
