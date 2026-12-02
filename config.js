// Configuração pública do painel. A chave de API da Web do Firebase NÃO é secreta
// (quem protege os dados são as regras do Firestore e o login).
// Se deixar a chave vazia, o painel pede na primeira vez e guarda no navegador.
window.PONTO_CONFIG = {
  projectId: 'relogio-ponto-mecanica',
  apiKey: '',
};
