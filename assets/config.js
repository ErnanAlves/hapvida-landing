/*
 * Configuração do site da CRIE Assessoria.
 * Edite só os valores entre aspas e publique de novo.
 */
window.CRIE_CONFIG = {
  // WhatsApp que recebe as cotações (só números: 55 + DDD + número).
  whatsappVendas: '5511921578660',

  // WhatsApp de atendimento para quem já é cliente (aparece no rodapé).
  whatsappAtendimento: '5585991423551',

  // ID do Pixel da Meta (conjunto de dados), só números. Vazio = Pixel desligado.
  // Coloque o mesmo ID na variável META_PIXEL_ID do Vercel (API de Conversões).
  pixelId: '',

  // true = o Pixel só começa depois que a pessoa aceita os cookies (recomendação da ANPD).
  exigirConsentimento: true,

  // Preço "a partir de". Só aparece se o valor E a condição estiverem preenchidos.
  // Exemplo de condição: 'por pessoa, 0 a 18 anos, plano empresarial com coparticipação'.
  precoSaude: { valor: '124,71', condicao: '' },
  precoOdonto: { valor: '', condicao: '' },

  // Números da faixa abaixo do topo. Deixe '' para esconder um item.
  provas: {
    clientes: '+2000',
    notaGoogle: '4,9',
    economiaMedia: 'R$ 250/mês',
  },

  // Depoimentos: só de clientes reais que autorizaram. Mude para true para mostrar.
  mostrarDepoimentos: false,
  depoimentos: [
    {
      texto: 'Migrei meu plano individual e economizei R$ 300/mês. A Hapvida me ofereceu carência zero e em 3 dias eu já estava usando.',
      autor: 'Carla Duarte',
      detalhe: 'contadora, Fortaleza',
    },
    {
      texto: 'Consegui contratar plano empresarial para meus 5 funcionários da lanchonete por menos do que pagava sozinho. Melhor decisão que tomei.',
      autor: 'Marco Silva',
      detalhe: 'dono de lanchonete, Fortaleza',
    },
    {
      texto: 'Como dona de salão de beleza, consegui um plano que cabe no meu bolso, com atendimento de qualidade e as melhores condições.',
      autor: 'Ana Costa',
      detalhe: 'dona de salão de beleza, Fortaleza',
    },
  ],
};
