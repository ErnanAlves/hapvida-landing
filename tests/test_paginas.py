"""Testes de navegador das páginas de cotação, no celular e no desktop.

Uso, na raiz do projeto:  python tests/test_paginas.py
Usa o Chrome instalado e salva capturas de tela em tests/capturas/.
O /api/lead é simulado aqui; a função real é testada em tests/api-lead.test.js.
"""
import json
import re
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parent.parent
CAPTURAS = RAIZ / 'tests' / 'capturas'
RECEBIDOS = []
FALHAS = []
CELULAR = {'width': 390, 'height': 844}
DESKTOP = {'width': 1366, 'height': 900}
WHATSAPP = 'https://wa.me/5511921578660'

# Substitui o script da Meta: registra as chamadas do fbq em vez de enviar.
FB_FALSO = """
(function () {
  var f = window.fbq;
  function registrar(args) { try { window.registrarFbq(JSON.stringify(args)); } catch (e) {} }
  (f.queue || []).forEach(function (a) { registrar(Array.prototype.slice.call(a)); });
  f.queue = [];
  f.callMethod = function () { registrar(Array.prototype.slice.call(arguments)); };
})();
"""


class Servidor(SimpleHTTPRequestHandler):
    """Serve as páginas com URLs limpas (como o Vercel) e simula o /api/lead."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(RAIZ), **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def translate_path(self, path):
        caminho = urlparse(path).path
        if caminho not in ('', '/') and not Path(caminho).suffix:
            html = RAIZ / (caminho.strip('/') + '.html')
            if html.exists():
                return str(html)
        return super().translate_path(path)

    def send_error(self, code, message=None, explain=None):
        pagina = RAIZ / '404.html'
        if code == 404 and pagina.exists():
            corpo = pagina.read_bytes()
            self.send_response(404)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
            return
        super().send_error(code, message, explain)

    def do_POST(self):
        if urlparse(self.path).path != '/api/lead':
            self.send_error(404)
            return
        tamanho = int(self.headers.get('Content-Length') or 0)
        RECEBIDOS.append({
            'tipo': self.headers.get('Content-Type', ''),
            'corpo': self.rfile.read(tamanho).decode('utf-8'),
        })
        resposta = b'{"ok":true,"crm":"criado"}'
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(resposta)))
        self.end_headers()
        self.wfile.write(resposta)


def checar(condicao, descricao):
    print(('  ok     ' if condicao else '  FALHA  ') + descricao)
    if not condicao:
        FALHAS.append(descricao)


def abrir(navegador, tela, pixel=False, js=True):
    celular = tela['width'] < 600
    contexto = navegador.new_context(viewport=tela, locale='pt-BR', java_script_enabled=js,
                                     is_mobile=celular, has_touch=celular)
    pagina = contexto.new_page()
    erros, scripts_meta, chamadas_fbq = [], [], []
    pagina.on('console', lambda m: erros.append(m.text) if m.type == 'error' else None)
    pagina.on('pageerror', lambda e: erros.append(str(e)))
    pagina.route('https://wa.me/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<p>WhatsApp</p>'))

    def meta(rota):
        scripts_meta.append(rota.request.url)
        rota.fulfill(status=200, content_type='application/javascript', body=FB_FALSO)

    pagina.route('https://connect.facebook.net/**', meta)
    if js:
        pagina.expose_function('registrarFbq', lambda args: chamadas_fbq.append(json.loads(args)))
    if pixel:
        def config(rota):
            original = rota.fetch()
            rota.fulfill(response=original, body=original.text() + "\nwindow.CRIE_CONFIG.pixelId = '1234567890';\n")

        pagina.route('**/assets/config.js', config)
    return contexto, pagina, erros, scripts_meta, chamadas_fbq


def preencher_saude(p, perfil='mei', cnpj='53258050000130', extra=True):
    p.fill('#nome', 'Ana Teste Souza')
    p.fill('#telefone', '85999998888')
    p.check(f'input[name=perfil][value={perfil}]')
    if cnpj:
        p.fill('#cnpj', cnpj)
    p.select_option('#vidas', '2')
    p.fill('#idades', '34, 31')
    p.fill('#cidade', 'Fortaleza')
    p.select_option('#uf', 'CE')
    if extra:
        p.check('input[name=extra]')


def enviar_e_esperar_whatsapp(p):
    with p.expect_navigation(url=re.compile(r'^https://wa\.me/')):
        p.click('button[type=submit]')
    return unquote(p.url.split('text=', 1)[1])


def esperar_script_meta(p):
    try:
        p.wait_for_function('() => !!(window.fbq && window.fbq.callMethod)', timeout=5000)
    except Exception:
        pass


def ultimo_pedido():
    return json.loads(RECEBIDOS[-1]['corpo'])


def testar_saude_celular(navegador, base):
    print('Saúde no celular')
    ctx, p, erros, scripts_meta, _ = abrir(navegador, CELULAR)
    p.goto(base + '/?utm_source=facebook&utm_medium=paid&utm_campaign=saude-teste'
           '&utm_content=video1&utm_term=mei&fbclid=ABC123xyz')
    p.wait_for_load_state('networkidle')
    checar(p.locator('h1').inner_text().startswith('Plano de saúde Hapvida'), 'título da página de saúde')
    checar('Representante de vendas autorizado da Hapvida' in p.locator('.topo').inner_text(), 'frase da Hapvida no topo')
    checar('Representante de vendas autorizado da Hapvida' in p.locator('.rodape').inner_text(), 'frase da Hapvida no rodapé')
    checar('compararam hoje' not in p.locator('body').inner_text(), 'sem o contador "compararam hoje"')
    checar(p.locator('#cookies').is_hidden() and not scripts_meta, 'sem Pixel: sem aviso de cookies e sem script da Meta')
    checar(p.locator('[data-provas]').is_visible(), 'faixa de números visível')
    checar(p.locator('[data-preco]').is_hidden(), 'preço escondido enquanto a condição estiver vazia')
    checar(p.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'sem rolagem lateral')
    p.screenshot(path=str(CAPTURAS / 'saude-celular-topo.png'))
    p.screenshot(path=str(CAPTURAS / 'saude-celular-inteira.png'), full_page=True)

    antes = len(RECEBIDOS)
    p.click('button[type=submit]')
    checar(p.locator('#erro-nome').is_visible() and p.locator('#erro-telefone').is_visible(), 'envio vazio mostra os erros')
    p.locator('[data-cartao]').screenshot(path=str(CAPTURAS / 'saude-celular-erros.png'))
    p.fill('#nome', 'Ana Teste Souza')
    p.fill('#telefone', '8599')
    p.locator('#telefone').press('Tab')
    p.click('button[type=submit]')
    checar(p.locator('#erro-telefone').is_visible(), 'telefone curto é recusado')
    checar(len(RECEBIDOS) == antes, 'nada é enviado enquanto houver erro')

    preencher_saude(p)
    p.locator('#idades').press('Tab')
    checar(p.input_value('#telefone') == '(85) 99999-8888', 'máscara do telefone')
    checar(p.input_value('#cnpj') == '53.258.050/0001-30', 'máscara do CNPJ')
    previa = p.locator('[data-previa-texto]').inner_text()
    checar('Sou Ana Teste Souza' in previa and 'pelo meu MEI' in previa and 'odontológico' in previa, 'prévia da mensagem')
    p.locator('[data-cartao]').screenshot(path=str(CAPTURAS / 'saude-celular-formulario.png'))

    texto = enviar_e_esperar_whatsapp(p)
    checar(p.url.startswith(WHATSAPP + '?text='), 'abre o WhatsApp novo da CRIE')
    checar('plano de saúde Hapvida com odontológico' in texto and 'Fortaleza-CE' in texto, f'mensagem: {texto}')
    checar(len(RECEBIDOS) == antes + 1, 'gravou um pedido em /api/lead antes de abrir o WhatsApp')
    dados = ultimo_pedido()
    checar(dados['produto_base'] == 'saude' and dados['extra'] is True, 'saúde com odonto')
    checar(dados['perfil'] == 'mei' and dados['vidas'] == '2' and dados['idades'] == '34, 31', 'perfil, vidas e idades')
    checar(dados['cnpj'] == '53258050000130' and dados['uf'] == 'CE' and dados['telefone'] == '85999998888', 'CNPJ, UF e telefone')
    origem = dados['origem']
    checar(origem.get('utm_campaign') == 'saude-teste' and origem.get('utm_term') == 'mei'
           and origem.get('fbclid') == 'ABC123xyz', 'UTMs e fbclid')
    checar(dados['consentimento'] is False and dados['fbp'] == '' and dados['fbc'] == '', 'sem Pixel: nada da Meta')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()


def testar_barra_fixa(navegador, base):
    print('Barra fixa no celular')
    ctx, p, erros, _, _ = abrir(navegador, CELULAR)
    p.goto(base + '/')
    p.wait_for_load_state('networkidle')
    checar(p.locator('[data-barra]').is_hidden(), 'escondida no topo')
    p.evaluate("document.querySelector('#rede').scrollIntoView()")
    p.wait_for_timeout(400)
    checar(p.locator('[data-barra]').is_visible(), 'aparece depois do formulário')
    p.screenshot(path=str(CAPTURAS / 'saude-celular-meio.png'))
    p.evaluate("document.querySelector('.final').scrollIntoView()")
    p.wait_for_timeout(400)
    checar(p.locator('[data-barra]').is_hidden(), 'some no fim, onde já existe o botão')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()


def testar_saude_desktop(navegador, base):
    print('Saúde no desktop')
    ctx, p, erros, _, _ = abrir(navegador, DESKTOP)
    p.goto(base + '/')
    p.wait_for_load_state('networkidle')
    p.screenshot(path=str(CAPTURAS / 'saude-desktop-topo.png'))
    p.screenshot(path=str(CAPTURAS / 'saude-desktop-inteira.png'), full_page=True)
    p.click('[data-intencao=revisao]')
    checar(p.locator('[data-nota-intencao]').is_visible(), '"Comparar meu plano" marca a comparação')
    preencher_saude(p, perfil='pf', cnpj=None, extra=False)
    checar(p.locator('[data-campo-cnpj]').is_hidden(), 'pessoa física não vê o campo de CNPJ')
    texto = enviar_e_esperar_whatsapp(p)
    checar('comparar com o plano que tenho hoje' in texto, 'mensagem pede a comparação')
    dados = ultimo_pedido()
    checar(dados['intencao'] == 'revisao' and dados['perfil'] == 'pf' and dados['cnpj'] == '', 'revisão e sem CNPJ')
    checar(dados['origem'] == {}, 'sem UTM na URL: origem vazia')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()


def testar_odonto(navegador, base):
    print('Odonto no celular')
    ctx, p, erros, _, _ = abrir(navegador, CELULAR)
    p.goto(base + '/odonto?utm_source=instagram&utm_campaign=odonto-teste')
    p.wait_for_load_state('networkidle')
    checar(p.locator('h1').inner_text().startswith('Plano odontológico Hapvida'), 'título da página de odonto')
    checar(p.locator('#idades').count() == 0, 'odonto não pede idades')
    checar(p.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'sem rolagem lateral')
    p.screenshot(path=str(CAPTURAS / 'odonto-celular-topo.png'))
    p.screenshot(path=str(CAPTURAS / 'odonto-celular-inteira.png'), full_page=True)
    antes = len(RECEBIDOS)
    p.fill('#nome', 'João Lima')
    p.fill('#telefone', '11912345678')
    p.check('input[name=perfil][value=empresa]')
    checar(p.locator('[data-campo-cnpj]').is_visible(), 'CNPJ aparece para empresa')
    p.fill('#cnpj', '12ABC34501DE35')
    p.select_option('#vidas', '6-10')
    p.fill('#cidade', 'São Paulo')
    p.select_option('#uf', 'SP')
    texto = enviar_e_esperar_whatsapp(p)
    checar('plano odontológico Hapvida' in texto and 'para 6 a 10 pessoas' in texto, f'mensagem: {texto}')
    dados = ultimo_pedido()
    checar(len(RECEBIDOS) == antes + 1 and dados['produto_base'] == 'odonto' and dados['pagina'] == '/odonto', 'pedido de odonto')
    checar(dados['cnpj'] == '12ABC34501DE35', 'CNPJ alfanumérico aceito')
    checar(dados['origem'].get('utm_source') == 'instagram', 'UTM da página de odonto')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()

    print('Odonto no desktop')
    ctx, p, erros, _, _ = abrir(navegador, DESKTOP)
    p.goto(base + '/odonto')
    p.wait_for_load_state('networkidle')
    p.screenshot(path=str(CAPTURAS / 'odonto-desktop-inteira.png'), full_page=True)
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()


def testar_pixel(navegador, base):
    print('Pixel aceito')
    ctx, p, erros, scripts_meta, chamadas = abrir(navegador, CELULAR, pixel=True)
    p.goto(base + '/?utm_source=facebook&fbclid=ABC123xyz')
    p.wait_for_load_state('networkidle')
    checar(p.locator('#cookies').is_visible(), 'aviso de cookies aparece')
    checar(not scripts_meta, 'script da Meta não carrega antes do aceite')
    p.screenshot(path=str(CAPTURAS / 'saude-celular-cookies.png'))
    p.click('#cookies-aceitar')
    esperar_script_meta(p)
    checar(len(scripts_meta) == 1, 'script da Meta carrega depois do aceite')
    preencher_saude(p)
    enviar_e_esperar_whatsapp(p)
    dados = ultimo_pedido()
    leads = [c for c in chamadas if c[:2] == ['track', 'Lead']]
    checar(['init', '1234567890'] in chamadas and ['track', 'PageView'] in chamadas, 'init e PageView')
    checar(len(leads) == 1 and leads[0][3].get('eventID') == dados['eventId'], 'Lead com o mesmo event_id enviado ao servidor')
    checar(dados['consentimento'] is True and dados['fbc'].startswith('fb.1.') and dados['fbc'].endswith('.ABC123xyz'),
           'consentimento e fbc vão para o servidor')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()

    print('Pixel recusado')
    ctx, p, erros, scripts_meta, chamadas = abrir(navegador, CELULAR, pixel=True)
    p.goto(base + '/')
    p.click('#cookies-recusar')
    p.wait_for_timeout(300)
    checar(not scripts_meta, 'recusou: script da Meta não carrega')
    p.reload()
    p.wait_for_load_state('networkidle')
    checar(p.locator('#cookies').is_hidden(), 'a escolha fica guardada')
    checar(p.locator('[data-abrir-cookies]').is_visible(), 'rodapé mostra "Preferências de cookies"')
    p.click('[data-abrir-cookies]')
    checar(p.locator('#cookies').is_visible(), 'preferências reabrem o aviso')
    p.click('#cookies-aceitar')
    esperar_script_meta(p)
    p.click('button[type=submit]')
    p.wait_for_timeout(300)
    checar(not [c for c in chamadas if c[:2] == ['track', 'Lead']], 'formulário inválido não dispara Lead')
    checar(not erros, f'sem erros no console {erros}')
    ctx.close()


def testar_sem_js(navegador, base):
    print('Sem JavaScript')
    ctx, p, _, _, _ = abrir(navegador, CELULAR, js=False)
    p.goto(base + '/')
    p.fill('#nome', 'Teste Sem JS')
    p.fill('#telefone', '85999990000')
    p.check('input[name=perfil][value=pf]')
    p.select_option('#vidas', '1')
    p.fill('#cidade', 'Fortaleza')
    p.select_option('#uf', 'CE')
    antes = len(RECEBIDOS)
    p.click('button[type=submit]')
    p.wait_for_load_state()
    checar(len(RECEBIDOS) == antes + 1 and 'x-www-form-urlencoded' in RECEBIDOS[-1]['tipo'], 'envia por POST para /api/lead')
    checar('Teste' not in p.url and 'telefone' not in p.url, 'dados pessoais não vão para o endereço')
    ctx.close()


def testar_paginas_de_texto(navegador, base):
    print('Política de privacidade e página 404')
    for tela, nome in ((CELULAR, 'celular'), (DESKTOP, 'desktop')):
        ctx, p, erros, _, _ = abrir(navegador, tela)
        p.goto(base + '/politica-de-privacidade')
        p.wait_for_load_state('networkidle')
        texto = p.locator('main').inner_text()
        checar('Política de privacidade' in texto and 'art. 7º' in texto and '12 meses' in texto, f'política completa ({nome})')
        p.screenshot(path=str(CAPTURAS / f'privacidade-{nome}.png'), full_page=True)
        checar(not erros, f'sem erros no console ({nome}) {erros}')
        # O próprio 404 aparece no console do navegador; por isso a checagem vem antes.
        resposta = p.goto(base + '/nao-existe')
        checar(resposta.status == 404 and 'Esta página não existe' in p.locator('h1').inner_text(), f'página 404 ({nome})')
        p.screenshot(path=str(CAPTURAS / f'404-{nome}.png'))
        ctx.close()


def main():
    servidor = ThreadingHTTPServer(('127.0.0.1', 0), Servidor)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{servidor.server_address[1]}'
    CAPTURAS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        navegador = pw.chromium.launch(channel='chrome')
        try:
            testar_saude_celular(navegador, base)
            testar_barra_fixa(navegador, base)
            testar_saude_desktop(navegador, base)
            testar_odonto(navegador, base)
            testar_pixel(navegador, base)
            testar_sem_js(navegador, base)
            testar_paginas_de_texto(navegador, base)
        finally:
            navegador.close()
            servidor.shutdown()
    print()
    print('Tudo certo.' if not FALHAS else f'{len(FALHAS)} falha(s): {FALHAS}')
    return 1 if FALHAS else 0


if __name__ == '__main__':
    sys.exit(main())
