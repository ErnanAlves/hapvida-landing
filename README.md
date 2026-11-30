# Site da CRIE Assessoria: campanha Meta Hapvida (saúde e odonto)

Atenção: este repositório é público. Nunca coloque chaves, tokens ou senhas em arquivos daqui; elas vão só nas variáveis de ambiente do Vercel.

## Páginas

| Endereço | Arquivo | Para quê |
|---|---|---|
| `/` | `index.html` | Plano de saúde (CNPJ, MEI e pessoa física) |
| `/odonto` | `odonto.html` | Plano odontológico |
| `/politica-de-privacidade` | `politica-de-privacidade.html` | Política de privacidade (LGPD) |
| qualquer outro | `404.html` | Página não encontrada |
| `/api/lead` | `api/lead.js` | Função do Vercel que grava o pedido no CRM e avisa a Meta |

## Como o formulário funciona

1. A pessoa preenche e o navegador confere os campos.
2. Com o formulário válido, o Pixel dispara o evento `Lead`, se a pessoa aceitou os cookies.
3. O pedido vai para `/api/lead`. A função grava no CRM com a chave secreta e, havendo consentimento, envia o mesmo `Lead` pela API de Conversões. O `event_id` é o mesmo, então a Meta não conta duas vezes.
4. O WhatsApp de vendas abre com a mensagem pronta. Se o servidor demorar mais de 4 segundos, o WhatsApp abre do mesmo jeito, porque a mensagem já leva os dados.

As UTMs (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`) e o `fbclid` da URL do anúncio vão junto com o pedido.

## O que editar no dia a dia: `assets/config.js`

- `whatsappVendas` e `whatsappAtendimento`: números com 55 + DDD.
- `pixelId`: ID do Pixel. Vazio deixa o Pixel desligado.
- `exigirConsentimento`: `true` faz o Pixel esperar o aceite dos cookies.
- `precoSaude` e `precoOdonto`: o preço só aparece com `valor` e `condicao` preenchidos (faixa etária, produto, coparticipação, cidade).
- `provas`: números da faixa abaixo do topo. Use `''` para esconder um item.
- `mostrarDepoimentos` e `depoimentos`: ligue só com depoimentos reais e autorizados.

## Variáveis de ambiente no Vercel

Projeto `hapvida-landing` > Settings > Environment Variables, marcando Production e Preview. Depois de criar ou mudar uma variável, publique de novo.

| Nome | O que colocar | Segredo |
|---|---|---|
| `CRM_WEBHOOK_URL` | Endereço do webhook de leads do CRM, com `?tenant_id=` | não |
| `WEBHOOK_SECRET_KEY` | A mesma chave configurada no CRM | sim |
| `META_PIXEL_ID` | O mesmo ID do `pixelId` do `config.js` | não |
| `META_CAPI_TOKEN` | Token da API de Conversões (Gerenciador de Eventos > o Pixel > Configurações > Gerar token de acesso) | sim |
| `META_TEST_EVENT_CODE` | Só durante o teste no Gerenciador de Eventos; apague depois | não |
| `META_GRAPH_VERSION` | Opcional; o padrão é `v24.0` | não |

O que o CRM recebe: `origem` `site`, `plano_saude` `Plano de Saúde` ou `Plano Odontológico`, `origem_detalhe` `Site - Saúde | utm_source=... | utm_campaign=...`, `campanha`, `cpf_cnpj` (só se a pessoa informar o CNPJ), `necessidade_cliente` e `observacoes`. O CRM guarda só um entre `necessidade_cliente` e `observacoes`, por isso as UTMs vão nos dois.

## Antes de subir os anúncios

- [ ] Autorização de marca da Hapvida para anunciar.
- [ ] Condição do preço "a partir de" no `config.js`.
- [ ] Preço do odonto e registro ANS do produto odontológico (comentário no rodapé de `odonto.html`).
- [ ] Confirmar os números da faixa (+2000 clientes, nota 4,9, economia média de R$ 250/mês).
- [ ] Confirmar o prazo de guarda de 12 meses escrito na política de privacidade.
- [ ] Na prévia do Vercel, fazer um envio de teste e conferir o lead no CRM e o evento no Gerenciador de Eventos (com `META_TEST_EVENT_CODE`).

## LGPD: registro resumido

- **Finalidades:** cotação e contato pedidos pela pessoa; saber qual anúncio trouxe o contato; medir anúncios (só com consentimento); proteger o formulário.
- **Bases legais:** art. 7º, V (procedimentos preliminares a contrato), IX (legítimo interesse) e I (consentimento para Pixel e API de Conversões).
- **Minimização:** sem CPF, sem e-mail e sem dados de saúde; idades e CNPJ são opcionais; UTM e `fbclid` ficam só na sessão do navegador.
- **Retenção:** pedidos sem contrato por até 12 meses após o último contato, depois apagados ou anonimizados (o CRM tem a rota de anonimização).
- **Eliminação:** pedido pelo WhatsApp de atendimento.
- **Operadores:** Vercel (site e função), Railway (CRM), Meta (WhatsApp; Pixel e API de Conversões com consentimento), Google Fonts.
- **Transferência internacional:** esses fornecedores podem processar dados fora do Brasil (art. 33).
- **Logs:** a função registra só códigos de erro, nunca nome, telefone ou CNPJ.

## Testes

```
node --test tests/api-lead.test.js
python tests/test_paginas.py
```

O primeiro testa a função do servidor. O segundo abre as páginas no Chrome instalado (Playwright), no celular e no desktop, e salva capturas em `tests/capturas/`. A pasta `tests/` não vai para o Vercel.

## Publicação

O Vercel publica a branch `main` em produção (`www.crieassessoria.com.br`). As outras branches geram uma prévia protegida pelo login do Vercel.
