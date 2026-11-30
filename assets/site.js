/*
 * CRIE Assessoria — comportamento das páginas de cotação.
 *
 * Formulário: valida no navegador, grava em /api/lead (função do Vercel que
 * repassa ao CRM) e abre o WhatsApp com a mensagem pronta.
 * Pixel da Meta: só carrega com o ID em config.js e, se exigido, depois que a
 * pessoa aceita os cookies. O evento Lead só sai quando o formulário é válido.
 */
(function () {
  'use strict';

  var CFG = window.CRIE_CONFIG || {};
  var PAGINA = document.body.getAttribute('data-pagina') || '';
  var CHAVE_COOKIES = 'crie_cookies';
  var CHAVE_ORIGEM = 'crie_origem';
  var CHAVES_ORIGEM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
  var CAMPOS = ['nome', 'telefone', 'perfil', 'cnpj', 'vidas', 'idades', 'cidade', 'uf'];
  var PRODUTO_NOME = { saude: 'Plano de Saúde', odonto: 'Plano Odontológico' };

  var TEXTO_VIDAS = {
    '1': 'só para mim', '2': 'para 2 pessoas', '3': 'para 3 pessoas', '4': 'para 4 pessoas',
    '5': 'para 5 pessoas', '6-10': 'para 6 a 10 pessoas', '11-29': 'para 11 a 29 pessoas',
    '30+': 'para 30 pessoas ou mais'
  };
  var TEXTO_PERFIL = {
    cnpj: 'pelo CNPJ da minha empresa',
    mei: 'pelo meu MEI',
    pf: 'como pessoa física',
    empresa: 'pela minha empresa (CNPJ ou MEI)'
  };
  var PERFIL_COM_CNPJ = { cnpj: true, mei: true, empresa: true };

  /* ---------- utilidades ---------- */
  function $(sel, raiz) { return (raiz || document).querySelector(sel); }
  function $$(sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); }
  function digitos(v) { return String(v == null ? '' : v).replace(/\D+/g, ''); }
  function limpo(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function ler(onde, chave) { try { return window[onde].getItem(chave); } catch (e) { return null; } }
  function gravar(onde, chave, valor) { try { window[onde].setItem(chave, valor); } catch (e) { /* navegação privada */ } }
  function novoId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function lerCookie(nome) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + nome + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function linkWhatsApp(numero, texto) {
    return 'https://wa.me/' + digitos(numero) + (texto ? '?text=' + encodeURIComponent(texto) : '');
  }

  /* ---------- de onde a pessoa veio (UTM e clique da Meta), só nesta visita ---------- */
  function guardarOrigem() {
    var params = new URLSearchParams(window.location.search);
    var achou = {};
    CHAVES_ORIGEM.forEach(function (k) {
      var v = params.get(k);
      if (v) achou[k] = v.slice(0, 200);
    });
    if (Object.keys(achou).length) {
      achou.quando = Date.now();
      gravar('sessionStorage', CHAVE_ORIGEM, JSON.stringify(achou));
    }
  }
  function lerOrigem() {
    try { return JSON.parse(ler('sessionStorage', CHAVE_ORIGEM) || '{}') || {}; } catch (e) { return {}; }
  }

  /* ---------- Pixel da Meta com consentimento ---------- */
  var pixelId = limpo(CFG.pixelId);
  var pixelLigado = /^\d{5,20}$/.test(pixelId);
  var scriptPixel = false;

  function escolhaCookies() { return ler('localStorage', CHAVE_COOKIES); }
  function podeMedir() {
    return pixelLigado && (CFG.exigirConsentimento === false || escolhaCookies() === 'aceito');
  }
  function criarFila() {
    if (window.fbq) return;
    var f = window.fbq = function () {
      if (f.callMethod) f.callMethod.apply(f, arguments); else f.queue.push(arguments);
    };
    if (!window._fbq) window._fbq = f;
    f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
  }
  function carregarPixel() {
    if (scriptPixel) return;
    scriptPixel = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
  }
  function medir(evento, dados, eventId) {
    if (!pixelLigado || !window.fbq) return;
    if (eventId) window.fbq('track', evento, dados || {}, { eventID: eventId });
    else window.fbq('track', evento, dados || {});
  }
  function abrirAviso() {
    var aviso = $('#cookies');
    if (!aviso) return;
    aviso.hidden = false;
    document.body.classList.add('com-aviso');
  }
  function fecharAviso() {
    var aviso = $('#cookies');
    if (aviso) aviso.hidden = true;
    document.body.classList.remove('com-aviso');
  }
  function iniciarPixel() {
    if (!pixelLigado) return;
    criarFila();
    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');

    var aceitar = $('#cookies-aceitar');
    var recusar = $('#cookies-recusar');
    if (aceitar) aceitar.addEventListener('click', function () {
      gravar('localStorage', CHAVE_COOKIES, 'aceito');
      fecharAviso();
      if (scriptPixel) window.fbq('consent', 'grant'); else carregarPixel();
    });
    if (recusar) recusar.addEventListener('click', function () {
      gravar('localStorage', CHAVE_COOKIES, 'recusado');
      fecharAviso();
      if (scriptPixel) window.fbq('consent', 'revoke');
    });
    $$('[data-abrir-cookies]').forEach(function (botao) {
      var item = botao.closest('li') || botao;
      item.hidden = false;
      botao.addEventListener('click', abrirAviso);
    });

    if (podeMedir()) carregarPixel();
    else if (CFG.exigirConsentimento !== false && escolhaCookies() !== 'recusado') abrirAviso();
  }

  /* ---------- conteúdo que vem de config.js ---------- */
  function aplicarConfig() {
    var preco = PAGINA === 'odonto' ? CFG.precoOdonto : CFG.precoSaude;
    var caixa = $('[data-preco]');
    if (caixa && preco && limpo(preco.valor) && limpo(preco.condicao)) {
      $('[data-preco-valor]', caixa).textContent = 'R$ ' + limpo(preco.valor);
      $('[data-preco-condicao]', caixa).textContent = limpo(preco.condicao);
      caixa.hidden = false;
    }

    var provas = CFG.provas || {};
    var algumaProva = false;
    $$('[data-prova]').forEach(function (item) {
      var valor = limpo(provas[item.getAttribute('data-prova')]);
      if (!valor) return;
      $('[data-prova-valor]', item).textContent = valor;
      item.hidden = false;
      algumaProva = true;
    });
    var faixaProvas = $('[data-provas]');
    if (faixaProvas && algumaProva) faixaProvas.hidden = false;

    var secao = $('[data-depoimentos]');
    if (secao && CFG.mostrarDepoimentos === true && Array.isArray(CFG.depoimentos)) {
      var lista = $('[data-depoimentos-lista]', secao);
      CFG.depoimentos.forEach(function (d) {
        if (!d || !limpo(d.texto) || !limpo(d.autor)) return;
        var figura = document.createElement('figure');
        figura.className = 'depoimento';
        var citacao = document.createElement('blockquote');
        citacao.textContent = limpo(d.texto);
        var autor = document.createElement('figcaption');
        autor.textContent = limpo(d.autor) + (limpo(d.detalhe) ? ', ' + limpo(d.detalhe) : '');
        figura.appendChild(citacao);
        figura.appendChild(autor);
        lista.appendChild(figura);
      });
      if (lista.children.length) secao.hidden = false;
    }
  }

  function prepararLinksWhatsApp() {
    $$('[data-wa]').forEach(function (link) {
      var tipo = link.getAttribute('data-wa');
      var numero = tipo === 'atendimento' ? CFG.whatsappAtendimento : CFG.whatsappVendas;
      if (!digitos(numero)) return;
      link.href = linkWhatsApp(numero, link.getAttribute('data-wa-msg') || '');
      if (tipo !== 'atendimento') {
        link.addEventListener('click', function () {
          medir('Contact', { content_name: PRODUTO_NOME[PAGINA] || 'Site' });
        });
      }
    });
  }

  /* ---------- formulário ---------- */
  function formatarTelefone(v) {
    var d = digitos(v);
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length > 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length > 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    if (d.length > 2) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length) return '(' + d;
    return '';
  }
  function telefoneNacional(v) {
    var d = digitos(v);
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    if (!/^[1-9]{2}/.test(d)) return '';
    if (d.length === 11 && d.charAt(2) === '9') return d;
    if (d.length === 10) return d;
    return '';
  }

  function limparCnpj(v) { return String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14); }
  function formatarCnpj(v) {
    var c = limparCnpj(v);
    var s = c.slice(0, 2);
    if (c.length > 2) s += '.' + c.slice(2, 5);
    if (c.length > 5) s += '.' + c.slice(5, 8);
    if (c.length > 8) s += '/' + c.slice(8, 12);
    if (c.length > 12) s += '-' + c.slice(12, 14);
    return s;
  }
  // Aceita o CNPJ numérico e o alfanumérico (novas inscrições a partir de julho de 2026).
  function cnpjValido(v) {
    var c = limparCnpj(v);
    if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
    function digito(base) {
      var pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      var soma = 0;
      for (var i = 0; i < pesos.length; i++) soma += (base.charCodeAt(i) - 48) * pesos[i];
      var resto = soma % 11;
      return resto < 2 ? 0 : 11 - resto;
    }
    var d1 = digito(c.slice(0, 12));
    var d2 = digito(c.slice(0, 12) + d1);
    return c.slice(12) === String(d1) + String(d2);
  }

  function lerIdades(v) {
    var texto = limpo(v);
    if (!texto) return { ok: true, lista: [] };
    var semPalavras = texto.replace(/\banos?\b/gi, ' ').replace(/\be\b/gi, ' ');
    if (/[^\d\s,.;\/-]/.test(semPalavras)) return { ok: false, lista: [] };
    var nums = (semPalavras.match(/\d{1,3}/g) || []).map(Number);
    if (!nums.length || nums.length > 40 || nums.some(function (n) { return n > 120; })) return { ok: false, lista: [] };
    return { ok: true, lista: nums };
  }

  function dadosDoForm(form) {
    var el = form.elements;
    var marcado = form.querySelector('input[name="perfil"]:checked');
    var perfil = marcado ? marcado.value : '';
    return {
      produtoBase: form.getAttribute('data-produto') === 'odonto' ? 'odonto' : 'saude',
      nome: limpo(el.nome && el.nome.value).slice(0, 120),
      telefone: el.telefone ? el.telefone.value : '',
      perfil: perfil,
      cnpj: PERFIL_COM_CNPJ[perfil] && el.cnpj ? limparCnpj(el.cnpj.value) : '',
      vidas: el.vidas ? el.vidas.value : '',
      idades: el.idades ? el.idades.value : '',
      cidade: limpo(el.cidade && el.cidade.value).slice(0, 80),
      uf: el.uf ? el.uf.value : '',
      extra: !!(el.extra && el.extra.checked),
      intencao: el.intencao ? el.intencao.value : '',
      website: el.website ? el.website.value : ''
    };
  }

  function validar(d) {
    var erros = {};
    if (d.nome.length < 2) erros.nome = 'Escreva seu nome.';
    if (!telefoneNacional(d.telefone)) erros.telefone = 'Confira o número: DDD + número, com 10 ou 11 dígitos.';
    if (!d.perfil) erros.perfil = 'Escolha para quem é o plano.';
    if (d.cnpj && !cnpjValido(d.cnpj)) erros.cnpj = 'Confira o CNPJ ou deixe o campo em branco.';
    if (!d.vidas) erros.vidas = 'Escolha quantas pessoas vão entrar.';
    if (!lerIdades(d.idades).ok) erros.idades = 'Use só números separados por vírgula, como 35, 33, 7.';
    if (d.cidade.length < 2) erros.cidade = 'Escreva sua cidade.';
    if (!d.uf) erros.uf = 'Escolha o estado.';
    return erros;
  }

  function mostrarErros(form, erros) {
    CAMPOS.forEach(function (campo) {
      var msg = erros[campo] || '';
      var aviso = form.querySelector('[data-erro="' + campo + '"]');
      if (aviso) { aviso.textContent = msg; aviso.hidden = !msg; }
      var alvos = campo === 'perfil'
        ? $$('input[name="perfil"]', form)
        : (form.elements[campo] ? [form.elements[campo]] : []);
      alvos.forEach(function (el) {
        if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
      });
      if (campo === 'perfil') {
        var grupo = form.querySelector('[data-grupo-perfil]');
        if (grupo) grupo.classList.toggle('com-erro', !!msg);
      }
    });
  }

  function focarPrimeiroErro(form, erros) {
    var campo = CAMPOS.filter(function (c) { return erros[c]; })[0];
    if (!campo) return;
    var el = campo === 'perfil' ? form.querySelector('input[name="perfil"]') : form.elements[campo];
    if (el && el.focus) el.focus();
  }

  function textoWhatsApp(d) {
    var oQue;
    if (d.produtoBase === 'odonto') oQue = d.extra ? 'do plano odontológico Hapvida e do plano de saúde' : 'do plano odontológico Hapvida';
    else oQue = d.extra ? 'do plano de saúde Hapvida com odontológico' : 'do plano de saúde Hapvida';
    var detalhes = [TEXTO_PERFIL[d.perfil], TEXTO_VIDAS[d.vidas]].filter(Boolean).join(', ');
    var idades = lerIdades(d.idades).lista;
    var texto = 'Olá! Sou ' + (d.nome || 'cliente') + '. Quero uma cotação ' + oQue;
    if (detalhes) texto += ', ' + detalhes;
    if (idades.length) texto += ' (idades: ' + idades.join(', ') + ')';
    texto += '.';
    if (d.cidade) texto += ' Cidade: ' + d.cidade + (d.uf ? '-' + d.uf : '') + '.';
    if (d.intencao === 'revisao') texto += ' Também quero comparar com o plano que tenho hoje.';
    return texto;
  }

  function atualizarPrevia(form) {
    var caixa = $('[data-previa]', form);
    if (!caixa) return;
    var d = dadosDoForm(form);
    caixa.hidden = d.nome.length < 2;
    if (!caixa.hidden) $('[data-previa-texto]', caixa).textContent = textoWhatsApp(d);
  }

  function atualizarCampoCnpj(form) {
    var campo = form.querySelector('[data-campo-cnpj]');
    if (!campo) return;
    var marcado = form.querySelector('input[name="perfil"]:checked');
    campo.hidden = !(marcado && PERFIL_COM_CNPJ[marcado.value]);
  }

  function enviarLead(corpo, limiteMs) {
    var pedido;
    try {
      pedido = window.fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
        keepalive: true,
        credentials: 'same-origin'
      }).then(function (r) { return r.ok; }, function () { return false; });
    } catch (e) {
      pedido = Promise.resolve(false);
    }
    // O WhatsApp abre mesmo se o servidor demorar: a mensagem leva os dados.
    var espera = new Promise(function (pronto) { setTimeout(function () { pronto(false); }, limiteMs); });
    return Promise.race([pedido, espera]);
  }

  function fbcDoClique(origem) {
    return origem && origem.fbclid ? 'fb.1.' + (origem.quando || Date.now()) + '.' + origem.fbclid : '';
  }

  function mostrarSucesso(form, nome, whatsapp) {
    var cartao = form.closest('[data-cartao]');
    var aviso = cartao && $('[data-sucesso]', cartao);
    if (!aviso) return;
    $('[data-sucesso-nome]', aviso).textContent = nome.split(' ')[0];
    $('[data-sucesso-link]', aviso).href = whatsapp;
    form.hidden = true;
    aviso.hidden = false;
    aviso.focus();
  }

  function aoEnviar(evento) {
    evento.preventDefault();
    var form = evento.currentTarget;
    if (form.getAttribute('data-enviando')) return;
    form.setAttribute('data-tentou', '1');

    var d = dadosDoForm(form);
    var erros = validar(d);
    mostrarErros(form, erros);
    if (Object.keys(erros).length) { focarPrimeiroErro(form, erros); return; }

    var botao = form.querySelector('button[type="submit"]');
    var rotulo = $('[data-botao-texto]', botao);
    var textoBotao = rotulo ? rotulo.textContent : '';
    form.setAttribute('data-enviando', '1');
    botao.disabled = true;
    if (rotulo) rotulo.textContent = 'Enviando…';

    var eventId = novoId();
    var origem = lerOrigem();
    var medindo = podeMedir();
    var whatsapp = linkWhatsApp(CFG.whatsappVendas, textoWhatsApp(d));
    medir('Lead', { content_name: PRODUTO_NOME[d.produtoBase] }, eventId);

    enviarLead({
      produto_base: d.produtoBase,
      nome: d.nome,
      telefone: digitos(d.telefone),
      perfil: d.perfil,
      cnpj: d.cnpj,
      vidas: d.vidas,
      idades: lerIdades(d.idades).lista.join(', '),
      cidade: d.cidade,
      uf: d.uf,
      extra: d.extra,
      intencao: d.intencao,
      pagina: window.location.pathname,
      eventId: eventId,
      origem: origem,
      consentimento: medindo,
      fbp: medindo ? lerCookie('_fbp') : '',
      fbc: medindo ? (lerCookie('_fbc') || fbcDoClique(origem)) : '',
      website: d.website
    }, 4000).then(function () {
      mostrarSucesso(form, d.nome, whatsapp);
      form.removeAttribute('data-enviando');
      botao.disabled = false;
      if (rotulo) rotulo.textContent = textoBotao;
      window.location.assign(whatsapp);
    });
  }

  function prepararForm(form) {
    function mascara(campo, formatar) {
      if (!campo) return;
      campo.addEventListener('input', function (e) {
        if (e.inputType && e.inputType.indexOf('delete') === 0) return;
        campo.value = formatar(campo.value);
      });
      campo.addEventListener('blur', function () { campo.value = formatar(campo.value); });
    }
    mascara(form.elements.telefone, formatarTelefone);
    mascara(form.elements.cnpj, formatarCnpj);

    function aoMudar() {
      atualizarCampoCnpj(form);
      atualizarPrevia(form);
      if (form.getAttribute('data-tentou')) mostrarErros(form, validar(dadosDoForm(form)));
    }
    form.addEventListener('input', aoMudar);
    form.addEventListener('change', aoMudar);
    form.addEventListener('submit', aoEnviar);

    var cartao = form.closest('[data-cartao]');
    var outra = cartao && $('[data-nova-cotacao]', cartao);
    if (outra) outra.addEventListener('click', function () {
      form.reset();
      form.removeAttribute('data-tentou');
      mostrarErros(form, {});
      $('[data-sucesso]', cartao).hidden = true;
      form.hidden = false;
      aoMudar();
      if (form.elements.nome) form.elements.nome.focus();
    });

    aoMudar();
  }

  function prepararIntencao() {
    $$('[data-intencao]').forEach(function (link) {
      link.addEventListener('click', function () {
        var form = $('[data-form-cotacao]');
        if (!form || !form.elements.intencao) return;
        form.elements.intencao.value = link.getAttribute('data-intencao');
        var nota = $('[data-nota-intencao]', form);
        if (nota) nota.hidden = false;
        atualizarPrevia(form);
        window.setTimeout(function () {
          if (form.elements.nome) form.elements.nome.focus({ preventScroll: true });
        }, 450);
      });
    });
  }

  function prepararBarraFixa() {
    var barra = $('[data-barra]');
    var hero = $('.hero');
    var final = $('.final');
    if (!barra || !hero || !('IntersectionObserver' in window)) return;
    var visiveis = [];
    var observador = new IntersectionObserver(function (itens) {
      itens.forEach(function (item) {
        var i = visiveis.indexOf(item.target);
        if (item.isIntersecting && i < 0) visiveis.push(item.target);
        if (!item.isIntersecting && i >= 0) visiveis.splice(i, 1);
      });
      barra.hidden = visiveis.length > 0;
    });
    observador.observe(hero);
    if (final) observador.observe(final);
  }

  function iniciar() {
    guardarOrigem();
    iniciarPixel();
    aplicarConfig();
    prepararLinksWhatsApp();
    $$('[data-form-cotacao]').forEach(prepararForm);
    prepararIntencao();
    prepararBarraFixa();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
