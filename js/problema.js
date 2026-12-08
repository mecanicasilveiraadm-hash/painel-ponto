// "Reportar problema" (spec _reversa_forward/005-versao-novidades-reportar). Funções puras, testadas em test/test.mjs.

export const MAX_TEXTO = 1000;

export const LUGARES = ['Marcação', 'Cadastro', 'Registros e relatórios', 'Nuvem (sincronização)', 'Ajustes', 'Marcações', 'Ausências e feriados', 'Relatórios', 'Parâmetros', 'Histórico de alterações', 'Problemas do relógio', 'Outro'];

const pad = n => String(n).padStart(2, '0');

/** Data e hora de Brasília (UTC-3, sem horário de verão) no formato 08/12/2026 14:03. */
export function quando(ts) {
  const d = new Date(ts - 3 * 3600 * 1000);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Texto obrigatório, sem espaços nas pontas, até MAX_TEXTO caracteres. Vazio → ''. */
export function limparTexto(texto) {
  return String(texto ?? '').trim().slice(0, MAX_TEXTO);
}

/** Mensagem pronta para o WhatsApp. */
export function textoProblema({ texto, aparelho, lugar, versao, ts, autor }) {
  return [
    'Ponto — problema relatado',
    `Onde: ${aparelho} · ${lugar || 'Outro'}`,
    `Versão: ${versao || '?'}`,
    `Quando: ${quando(ts)}`,
    `Quem: ${autor || aparelho}`,
    '---',
    limparTexto(texto),
  ].join('\n');
}

/** Só dígitos; 10 ou 11 dígitos (DDD + número) recebem o 55 do Brasil. Inválido → ''. */
export function numeroWhatsApp(numero) {
  let d = String(numero ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d.length >= 12 && d.length <= 15 ? d : '';
}

/** Link wa.me com o texto; '' se o número for inválido. */
export function linkWhatsApp(numero, texto) {
  const n = numeroWhatsApp(numero);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : '';
}

/** Valida a lista de novidades: [{data:'AAAA-MM-DD', titulo, itens:[...]}], mais recente primeiro. Devolve erros. */
export function errosNovidades(lista) {
  const erros = [];
  if (!Array.isArray(lista) || !lista.length) return ['lista vazia'];
  lista.forEach((n, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n?.data || '')) erros.push(`item ${i}: data inválida`);
    if (!String(n?.titulo || '').trim()) erros.push(`item ${i}: sem título`);
    if (!Array.isArray(n?.itens) || !n.itens.length || n.itens.some(x => !String(x || '').trim())) erros.push(`item ${i}: itens vazios`);
    if (i && n?.data > lista[i - 1]?.data) erros.push(`item ${i}: fora de ordem`);
  });
  return erros;
}
