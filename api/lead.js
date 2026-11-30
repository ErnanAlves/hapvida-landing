'use strict';
/**
 * Função do Vercel: recebe o pedido de cotação do site, grava no CRM CRIE e,
 * se a pessoa aceitou os cookies de medição, envia o evento Lead para a
 * API de Conversões da Meta (mesmo event_id do Pixel, para não contar duas vezes).
 *
 * Variáveis de ambiente (Vercel > Settings > Environment Variables):
 *   CRM_WEBHOOK_URL       endereço do webhook do CRM, com ?tenant_id=
 *   WEBHOOK_SECRET_KEY    a mesma chave configurada no CRM (segredo)
 *   CRM_TENANT_ID         opcional, se o endereço não tiver ?tenant_id=
 *   META_PIXEL_ID         ID do Pixel (conjunto de dados)
 *   META_CAPI_TOKEN       token da API de Conversões (segredo)
 *   META_GRAPH_VERSION    opcional, padrão v24.0
 *   META_TEST_EVENT_CODE  opcional, só para testar no Gerenciador de Eventos
 *   SITE_URL              opcional, padrão https://www.crieassessoria.com.br
 *   WHATSAPP_VENDAS       opcional, usado quando o navegador está sem JavaScript
 */
const crypto = require('node:crypto');

const PLANOS = { saude: 'Plano de Saúde', odonto: 'Plano Odontológico' };
const PERFIS = { cnpj: 'PME/CNPJ', mei: 'MEI', pf: 'PF', empresa: 'PME/CNPJ ou MEI' };
const VIDAS = {
  '1': '1 vida', '2': '2 vidas', '3': '3 vidas', '4': '4 vidas', '5': '5 vidas',
  '6-10': '6 a 10 vidas', '11-29': '11 a 29 vidas', '30+': '30 ou mais vidas',
};
const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const CHAVES_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const PERFIL_COM_CNPJ = new Set(['cnpj', 'mei', 'empresa']);
const WHATSAPP_PADRAO = '5511921578660';

/* ---------- limite simples por IP (por instância da função) ---------- */
const tentativas = new Map();
function excedeuLimite(ip, agora) {
  const lista = (tentativas.get(ip) || []).filter((t) => agora - t < 60000);
  lista.push(agora);
  tentativas.set(ip, lista);
  if (tentativas.size > 5000) tentativas.clear();
  return lista.length > 8;
}

/* ---------- limpeza e validação ---------- */
function texto(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function digitos(v) { return String(v == null ? '' : v).replace(/\D+/g, ''); }
function sim(v) { return v === true || v === 1 || v === '1' || v === 'true' || v === 'on'; }
function escolha(mapa, v) { return typeof v === 'string' && Object.prototype.hasOwnProperty.call(mapa, v) ? v : ''; }

function telefoneNacional(v) {
  let d = digitos(v);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (!/^[1-9]{2}/.test(d)) return '';
  if (d.length === 11 && d[2] === '9') return d;
  if (d.length === 10) return d;
  return '';
}

function limparCnpj(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
// CNPJ numérico ou alfanumérico (novas inscrições a partir de julho de 2026).
function cnpjValido(v) {
  const c = limparCnpj(v);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const digito = (base) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < pesos.length; i++) soma += (base.charCodeAt(i) - 48) * pesos[i];
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = digito(c.slice(0, 12));
  const d2 = digito(c.slice(0, 12) + d1);
  return c.slice(12) === `${d1}${d2}`;
}

function lerIdades(v) {
  const bruto = texto(v, 120);
  if (!bruto) return { ok: true, lista: [] };
  const nums = (bruto.match(/\d{1,3}/g) || []).map(Number);
  if (!nums.length || nums.length > 40 || nums.some((n) => n > 120)) return { ok: false, lista: [] };
  return { ok: true, lista: nums };
}

function validar(body) {
  const erros = {};
  const nome = texto(body.nome, 120);
  if (nome.length < 2) erros.nome = 'obrigatorio';
  const telefone = telefoneNacional(body.telefone);
  if (!telefone) erros.telefone = 'invalido';
  const perfil = escolha(PERFIS, body.perfil);
  if (!perfil) erros.perfil = 'invalido';
  const vidas = escolha(VIDAS, body.vidas);
  if (!vidas) erros.vidas = 'invalido';
  const idades = lerIdades(body.idades);
  if (!idades.ok) erros.idades = 'invalido';
  const cidade = texto(body.cidade, 80);
  if (cidade.length < 2) erros.cidade = 'obrigatorio';
  const uf = texto(body.uf, 2).toUpperCase();
  if (!UFS.has(uf)) erros.uf = 'invalido';
  let cnpj = '';
  if (PERFIL_COM_CNPJ.has(perfil) && texto(body.cnpj, 30)) {
    if (cnpjValido(body.cnpj)) cnpj = limparCnpj(body.cnpj);
    else erros.cnpj = 'invalido';
  }
  const produto = body.produto_base === 'odonto' ? 'odonto' : 'saude';
  return {
    erros,
    lead: {
      produto, nome, telefone, perfil, vidas, cnpj, cidade, uf,
      idades: idades.lista,
      extra: sim(body.extra),
      revisao: body.intencao === 'revisao',
    },
  };
}

function lerOrigem(o) {
  const saida = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return saida;
  for (const k of CHAVES_UTM) {
    const v = texto(o[k], 150);
    if (v) saida[k] = v;
  }
  const fbclid = texto(o.fbclid, 500);
  if (/^[\w-]{5,500}$/.test(fbclid)) saida.fbclid = fbclid;
  return saida;
}

function paginaSegura(v) {
  const p = texto(v, 100);
  return /^\/[\w\-/]*$/.test(p) ? p : '/';
}

/* ---------- CRM ---------- */
function montarLeadCRM(lead, origem, pagina, tenantId) {
  const plano = PLANOS[lead.produto];
  const outroPlano = lead.produto === 'saude' ? 'plano odontológico' : 'plano de saúde';
  const utms = CHAVES_UTM.filter((k) => origem[k]).map((k) => `${k}=${origem[k]}`);

  const necessidade = [PERFIS[lead.perfil], VIDAS[lead.vidas]];
  if (lead.idades.length) necessidade.push(`Idades: ${lead.idades.join(', ')}`);
  if (lead.extra) necessidade.push(`Também quer: ${outroPlano}`);
  if (lead.revisao) necessidade.push('Quer comparar com o plano atual');
  if (lead.cnpj) necessidade.push('CNPJ informado');
  // O CRM guarda só um entre necessidade_cliente e observacoes; as UTMs vão nos dois.
  if (utms.length) necessidade.push(`UTMs: ${utms.join(', ')}`);
  if (origem.fbclid) necessidade.push('Veio de anúncio da Meta (fbclid)');

  const detalhe = [`Site - ${lead.produto === 'odonto' ? 'Odonto' : 'Saúde'}`];
  if (origem.utm_source) detalhe.push(`utm_source=${origem.utm_source}`);
  if (origem.utm_campaign) detalhe.push(`utm_campaign=${origem.utm_campaign}`);

  const observacoes = [`UTMs completas: ${utms.length ? utms.join('; ') : 'nenhuma'}`];
  if (origem.fbclid) observacoes.push(`fbclid=${origem.fbclid}`);
  observacoes.push(`Página: ${pagina}`);

  const payload = {
    tenant_id: tenantId,
    origem: 'site',
    origem_detalhe: detalhe.join(' | ').slice(0, 255),
    plano_saude: plano,
    nome: lead.nome,
    telefone: lead.telefone,
    cidade: lead.cidade,
    uf: lead.uf,
    necessidade_cliente: necessidade.join(' | ').slice(0, 1000),
    observacoes: observacoes.join(' | ').slice(0, 1000),
    proxima_acao: 'Enviar cotação pelo WhatsApp',
  };
  if (origem.utm_campaign) payload.campanha = origem.utm_campaign;
  if (lead.cnpj) payload.cpf_cnpj = lead.cnpj;
  return payload;
}

function destinoCRM(env) {
  if (!env.CRM_WEBHOOK_URL) return null;
  let url;
  try { url = new URL(env.CRM_WEBHOOK_URL); } catch (e) { return null; }
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
  const tenant = Number(url.searchParams.get('tenant_id') || env.CRM_TENANT_ID);
  if (!Number.isInteger(tenant) || tenant < 1) return null;
  url.searchParams.set('tenant_id', String(tenant));
  return { url: url.toString(), tenant };
}

async function gravarNoCRM(lead, origem, pagina, env, fetchImpl) {
  const destino = destinoCRM(env);
  if (!destino || !env.WEBHOOK_SECRET_KEY) return { ok: false, motivo: 'crm_nao_configurado' };
  try {
    const r = await fetchImpl(destino.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Key': env.WEBHOOK_SECRET_KEY },
      body: JSON.stringify(montarLeadCRM(lead, origem, pagina, destino.tenant)),
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 201) return { ok: true, situacao: 'criado' };
    if (r.status === 200) return { ok: true, situacao: 'duplicado' };
    return { ok: false, motivo: `crm_http_${r.status}` };
  } catch (e) {
    return { ok: false, motivo: e && e.name === 'TimeoutError' ? 'crm_tempo_esgotado' : 'crm_sem_resposta' };
  }
}

/* ---------- Meta (API de Conversões) ---------- */
function sha256(v) { return crypto.createHash('sha256').update(v, 'utf8').digest('hex'); }
function normalizarNome(v) { return v.toLowerCase().normalize('NFC').replace(/[^\p{L}\s'-]/gu, '').trim(); }

function montarEventoMeta(lead, info) {
  const partes = normalizarNome(lead.nome).split(/\s+/).filter(Boolean);
  const cidade = lead.cidade.toLowerCase().normalize('NFC').replace(/[^\p{L}]/gu, '');
  const userData = {
    ph: [sha256(`55${lead.telefone}`)],
    country: [sha256('br')],
    st: [sha256(lead.uf.toLowerCase())],
  };
  if (cidade) userData.ct = [sha256(cidade)];
  if (partes[0]) userData.fn = [sha256(partes[0])];
  if (partes.length > 1) userData.ln = [sha256(partes[partes.length - 1])];
  if (info.ip) userData.client_ip_address = info.ip;
  if (info.userAgent) userData.client_user_agent = info.userAgent;
  if (/^fb\.\d\.\d{10,13}\.[\w-]{5,500}$/.test(info.fbp)) userData.fbp = info.fbp;
  if (/^fb\.\d\.\d{10,13}\.[\w-]{5,500}$/.test(info.fbc)) userData.fbc = info.fbc;
  return {
    event_name: 'Lead',
    event_time: Math.floor(info.agora / 1000),
    event_id: info.eventId,
    action_source: 'website',
    event_source_url: info.url,
    user_data: userData,
    custom_data: { content_name: PLANOS[lead.produto] },
  };
}

async function enviarParaMeta(lead, info, env, fetchImpl) {
  if (!info.consentimento) return { ok: false, motivo: 'sem_consentimento' };
  if (!/^\d{5,20}$/.test(env.META_PIXEL_ID || '') || !env.META_CAPI_TOKEN) return { ok: false, motivo: 'meta_desligada' };
  const versao = /^v\d+\.\d+$/.test(env.META_GRAPH_VERSION || '') ? env.META_GRAPH_VERSION : 'v24.0';
  const corpo = { data: [montarEventoMeta(lead, info)], access_token: env.META_CAPI_TOKEN };
  if (env.META_TEST_EVENT_CODE) corpo.test_event_code = env.META_TEST_EVENT_CODE;
  try {
    const r = await fetchImpl(`https://graph.facebook.com/${versao}/${env.META_PIXEL_ID}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(4000),
    });
    return r.ok ? { ok: true } : { ok: false, motivo: `meta_http_${r.status}` };
  } catch (e) {
    return { ok: false, motivo: 'meta_sem_resposta' };
  }
}

/* ---------- respostas ---------- */
function responder(res, status, dados) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(dados));
}
function redirecionar(res, url) {
  res.statusCode = 303;
  res.setHeader('Location', url);
  res.end();
}
function responderHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CRIE Assessoria</title><body style="font-family:system-ui,sans-serif;padding:24px;line-height:1.5">${html}</body></html>`);
}

function cabecalho(req, nome) {
  const v = req.headers && req.headers[nome];
  return Array.isArray(v) ? v[0] : (v || '');
}
function mesmaOrigem(req) {
  const origin = cabecalho(req, 'origin');
  if (!origin) return true;
  const host = (cabecalho(req, 'x-forwarded-host') || cabecalho(req, 'host')).split(',')[0].trim();
  try { return new URL(origin).host === host; } catch (e) { return false; }
}

/* ---------- entrada ---------- */
async function handler(req, res, deps) {
  const env = (deps && deps.env) || process.env;
  const fetchImpl = (deps && deps.fetch) || globalThis.fetch;
  const agora = (deps && deps.agora) || Date.now();
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return responder(res, 405, { ok: false, erro: 'metodo' });
  }
  if (!mesmaOrigem(req)) return responder(res, 403, { ok: false, erro: 'origem' });

  const ip = (cabecalho(req, 'x-forwarded-for').split(',')[0] || cabecalho(req, 'x-real-ip')).trim();
  if (excedeuLimite(ip || 'sem-ip', agora)) return responder(res, 429, { ok: false, erro: 'limite' });

  let body;
  try { body = req.body; } catch (e) { body = null; }
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return responder(res, 400, { ok: false, erro: 'corpo' });

  const viaJson = cabecalho(req, 'content-type').includes('application/json');
  const pagina = paginaSegura(body.pagina || (body.produto_base === 'odonto' ? '/odonto' : '/'));

  // Campo isca: pessoas não veem, robôs preenchem. Responde como sucesso e descarta.
  if (texto(body.website, 200)) return viaJson ? responder(res, 200, { ok: true }) : redirecionar(res, pagina);

  const { erros, lead } = validar(body);
  if (Object.keys(erros).length) {
    if (viaJson) return responder(res, 422, { ok: false, erros });
    return responderHtml(res, 422, `<p>Faltou preencher algum campo do formulário.</p><p><a href="${pagina}#cotacao">Voltar e conferir</a></p>`);
  }

  const origem = lerOrigem(body.origem);
  const eventId = /^[\w-]{8,64}$/.test(String(body.eventId || '')) ? String(body.eventId) : crypto.randomUUID();
  const siteUrl = (env.SITE_URL || 'https://www.crieassessoria.com.br').replace(/\/+$/, '');
  const info = {
    consentimento: body.consentimento === true,
    eventId,
    agora,
    url: siteUrl + pagina,
    ip,
    userAgent: texto(cabecalho(req, 'user-agent'), 400),
    fbp: texto(body.fbp, 600),
    fbc: texto(body.fbc, 600),
  };

  const [crm, meta] = await Promise.all([
    gravarNoCRM(lead, origem, pagina, env, fetchImpl),
    enviarParaMeta(lead, info, env, fetchImpl),
  ]);
  // Só códigos de motivo no log: nada de nome, telefone ou CNPJ.
  if (!crm.ok) console.error(`[lead] CRM não gravou: ${crm.motivo}`);
  if (!meta.ok && /^meta_(http|sem_resposta)/.test(meta.motivo)) console.error(`[lead] Meta: ${meta.motivo}`);

  if (!viaJson) {
    const numero = digitos(env.WHATSAPP_VENDAS) || WHATSAPP_PADRAO;
    const mensagem = `Olá! Sou ${lead.nome}. Quero uma cotação do ${PLANOS[lead.produto].toLowerCase()} Hapvida.`;
    return redirecionar(res, `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`);
  }
  return responder(res, crm.ok ? 200 : 502, { ok: crm.ok, crm: crm.ok ? crm.situacao : crm.motivo, eventId });
}

module.exports = handler;
module.exports._interno = {
  validar, telefoneNacional, cnpjValido, lerIdades, lerOrigem, montarLeadCRM, montarEventoMeta,
  destinoCRM, zerarLimite: () => tentativas.clear(),
};
