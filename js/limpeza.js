// Feature 020: apagar os dados de teste e começar o uso real. Uma única vez, até 03/01/2027 às 23:59.
// Não mexe em telas: recebe o acesso à nuvem (Fire) de fora, para a limpeza inteira ser testada no emulador.
import { calcCopy, ABSENCE_TYPES, atestadoHoras } from './calc.js';
import { brDate, brDateTime } from './report.js';

/** Fim do prazo para COMEÇAR: 04/01/2027 00:00 de Brasília. A nuvem confere de novo (firestore.rules). */
export const PRAZO = Date.parse('2027-01-04T00:00:00-03:00');
export const INICIO_PADRAO = '2027-01-04';
/** N da primeira versão 3.0.N do relógio que sabe fazer a limpeza (DT-11). */
export const VERSAO_MINIMA = 150;
export const CONTATO_MAX_MIN = 10;
export const PALAVRA = 'APAGAR';
/** Ordem da exclusão: os rostos saem primeiro (DT-07). `campo` é o que se lê só para contar. */
export const COLECOES = [
  { col: 'employees', chave: 'funcionarios', nome: 'Funcionários', campo: 'name' },
  { col: 'punches', chave: 'marcacoes', nome: 'Marcações', campo: 'workDay' },
  { col: 'punchHistory', chave: 'historico', nome: 'Registros do histórico', campo: 'action' },
  { col: 'absences', chave: 'ausencias', nome: 'Ausências', campo: 'date' },
];
const LOTE = 200;
const ORDEM = 'limpeza/atual', TABLET = 'limpeza/relogio';
const esperar = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------ decisões puras */
/** RN-01 e RN-09: oferece a limpeza só se ela nunca começou e o prazo não passou. */
export const disponivel = (ordem, now) => !ordem && now < PRAZO;
export const palavraCerta = texto => String(texto ?? '').trim() === PALAVRA;

/** RN-08: { ok, motivo }. relogio = documento status/relogio, ou null. */
export function tabletPronto(relogio, now, minima = VERSAO_MINIMA) {
  if (!relogio?.lastContact) return { ok: false, motivo: 'O tablet ainda não deu sinal. Ligue o tablet no Wi-Fi e espere 5 minutos.' };
  const min = Math.floor((now - relogio.lastContact) / 60000);
  if (min < -CONTATO_MAX_MIN) return { ok: false, motivo: 'A hora do tablet está adiantada. Acerte a data e a hora dele e espere 5 minutos.' };
  if (now - relogio.lastContact > CONTATO_MAX_MIN * 60000) return { ok: false, motivo: `O tablet está sem contato desde ${brDateTime(relogio.lastContact)}. Ligue o tablet no Wi-Fi e espere 5 minutos.` };
  const n = /^3\.0\.(\d+)$/.exec(relogio.version || '');
  if (!n || Number(n[1]) < minima) return { ok: false, motivo: `O tablet está com uma versão antiga (${relogio.version || 'desconhecida'}). No tablet, toque em ⚙ → Procurar atualização, instale a versão nova e espere 5 minutos.` };
  return { ok: true, motivo: `Tablet ligado e atualizado (versão ${relogio.version}).` };
}

/** Data de verdade no formato AAAA-MM-DD (31/02 não vale). */
export const dataValida = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;

/** RN-02 e RN-11: Parâmetros sem as datas de quem saiu, com a falta automática no início do uso real. */
export const parametrosLimpos = (settings, inicio) => ({ ...settings, admissao: {}, desligamento: {}, faltaAutoDesde: inicio });

export const mesmasContagens = (a, b) => [...COLECOES.map(c => c.chave), 'valores'].every(k => a?.[k] === b?.[k]);
const qtd = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const textoContagens = c => `${qtd(c.funcionarios, 'funcionário', 'funcionários')}, ${qtd(c.marcacoes, 'marcação', 'marcações')}, ${qtd(c.historico, 'registro do histórico', 'registros do histórico')}, ${qtd(c.ausencias, 'ausência', 'ausências')} e valores por hora de ${qtd(c.valores, 'funcionário', 'funcionários')}`;

/** RN-12: linha mostrada em Parâmetros; vazia se a limpeza não foi concluída. */
export const textoRegistro = ordem => ordem?.fase === 'concluida'
  ? `Dados de teste apagados em ${brDateTime(ordem.concluidaEm).replace(' às ', ', ')}, por ${ordem.por}: ${textoContagens(ordem.contagens)}.` : '';

/* ------------------------------------------------------ leitura da nuvem */
const ler = async (fire, caminho) => { try { return await fire.get(caminho); } catch (e) { if (e.status === 404) return null; throw e; } };
export const lerOrdem = fire => ler(fire, ORDEM);
export const lerTablet = fire => ler(fire, 'status/relogio');
const comValor = valores => Object.values(valores).filter(l => l?.length).length;
const lerValores = async fire => JSON.parse((await ler(fire, 'settings/valores'))?.json || '{}');

/** Quantos itens existem agora, sem baixar o conteúdo. */
export async function contar(fire) {
  const [valores, ...listas] = await Promise.all([lerValores(fire), ...COLECOES.map(c => fire.list(c.col, [c.campo]))]);
  return { ...Object.fromEntries(COLECOES.map((c, i) => [c.chave, listas[i].length])), valores: comValor(valores) };
}

/** Tudo o que vai sair, menos os códigos do rosto, que nem são pedidos à nuvem (RN-06). */
async function lerTudo(fire) {
  const [funcionarios, marcacoes, historico, ausencias, valores] = await Promise.all([
    fire.list('employees', ['name', 'active', 'termoEm', 'reativadoEm']),
    fire.list('punches'), fire.list('punchHistory'), fire.list('absences'), lerValores(fire)]);
  return { funcionarios, marcacoes, historico, ausencias, valores };
}

/* ------------------------------------------------------ cópia de segurança */
export function nomeCopia(now) {
  const [data, hora] = brDateTime(now).split(' às ');
  return `ponto-dados-de-teste-${data.split('/').reverse().join('-')}-${hora.replace(':', '')}.html`;
}

/** Arquivo que abre em qualquer navegador (interfaces/copia-de-seguranca.md). Função pura. */
export function copiaHtml(dados, { por, now, settings = {} }) {
  const { marcacoes, historico, ausencias, valores } = dados;
  // Só os campos previstos: mesmo que um código do rosto chegue aqui, ele não vai para o arquivo
  const funcionarios = dados.funcionarios.map(({ id, name, active, termoEm, reativadoEm }) => ({ id, name, active, termoEm, reativadoEm }));
  const nomes = Object.fromEntries(funcionarios.map(f => [f.id, f.name]));
  const dia = d => d ? brDate(d) : '', quando = ts => ts ? brDateTime(ts) : '', sim = v => v ? 'sim' : '';
  const tipo = t => ({ ENTRADA: 'Entrada', SAIDA: 'Saída' }[t] || t || '');
  const lado = (ts, t) => ts ? `${tipo(t)} ${quando(ts)}` : '';
  const tabela = (titulo, colunas, linhas) => `<h2>${titulo} (${linhas.length})</h2>
<table><thead><tr>${colunas.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>
${linhas.map(l => `<tr>${l.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>`;
  const acao = h => h.restored ? 'Restaurada' : ({ CRIADA: 'Incluída', EDITADA: 'Editada', EXCLUIDA: 'Excluída' }[h.action] || h.action);
  const porData = campo => (a, b) => (a[campo] || 0) - (b[campo] || 0);
  const contagens = { funcionarios: funcionarios.length, marcacoes: marcacoes.length, historico: historico.length, ausencias: ausencias.length, valores: comValor(valores) };
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Ponto: cópia dos dados de teste</title>
<style>body{font-family:sans-serif;color:#011235;margin:24px}table{border-collapse:collapse;font-size:13px}th{background:#011235;color:#fff;text-align:left}th,td{border:1px solid #D5D9E2;padding:4px 8px}h2{font-size:17px;margin-top:28px}pre{white-space:pre-wrap;word-break:break-all;font-size:11px;background:#EEF0F4;padding:10px}</style></head><body>
<h1>Cópia dos dados de teste do ponto</h1>
<p>Gerada em ${esc(brDateTime(now))}, por ${esc(por)}. Só para consulta: não há como trazer estes dados de volta ao sistema. Os códigos do rosto não estão aqui.</p>
<p>Contém ${esc(textoContagens(contagens))}.</p>
${tabela('Funcionários', ['Nome', 'Situação', 'Termo LGPD', 'Reativação', 'Admissão', 'Desligamento'],
    funcionarios.map(f => [f.name, f.active === false ? 'Desligado' : 'Ativo', dia(f.termoEm), dia(f.reativadoEm), dia(settings.admissao?.[f.id]), dia(settings.desligamento?.[f.id])]))}
${tabela('Marcações', ['Funcionário', 'Dia', 'Data e hora', 'Tipo', 'Origem', 'Corrigida', 'Excluída'],
    [...marcacoes].sort(porData('timestamp')).map(p => [p.employeeName || nomes[p.employeeId], dia(p.workDay), quando(p.timestamp), tipo(p.type), p.source === 'manual' ? 'Manual' : 'Relógio', sim(p.edited), sim(p.deleted)]))}
${tabela('Histórico', ['Data e hora', 'Funcionário', 'Ação', 'Antes', 'Depois', 'Autor'],
    [...historico].sort(porData('changedAt')).map(h => [quando(h.changedAt), h.employeeName, acao(h), lado(h.oldTimestamp, h.oldType), lado(h.newTimestamp, h.newType), h.author || 'Relógio']))}
${tabela('Ausências', ['Funcionário', 'Dia', 'Tipo', 'Horas', 'Abono', 'Observação'],
    [...ausencias].sort((a, b) => String(a.date).localeCompare(String(b.date))).map(a => [nomes[a.employeeId] || a.employeeId, dia(a.date), ABSENCE_TYPES[a.type]?.label || a.type, atestadoHoras(a) ? `${a.from} a ${a.to}` : '', sim(atestadoHoras(a) ? a.abona : ABSENCE_TYPES[a.type]?.abona), a.note]))}
${tabela('Valores por hora', ['Funcionário', 'A partir de', 'Valor (R$)', 'Lançado por', 'Retirado'],
    Object.entries(valores).flatMap(([id, l]) => (l || []).map(v => [nomes[id] || id, dia(v.desde), (v.centavos / 100).toFixed(2).replace('.', ','), v.por, v.retiradoEm ? `${quando(v.retiradoEm)}, por ${v.retiradoPor}` : ''])))}
<h2>Dados em formato técnico</h2>
<pre>${esc(JSON.stringify({ geradaEm: new Date(now).toISOString(), por, admissao: settings.admissao || {}, desligamento: settings.desligamento || {}, funcionarios, marcacoes, historico, ausencias, valores }))}</pre>
</body></html>`;
  return { html, contagens };
}

/** Lê tudo e monta o arquivo. Se as quantidades não baterem com as da tela, não entrega nada (RN-06). */
export async function gerarCopia(fire, { por, now, settings, contagens }) {
  const c = copiaHtml(await lerTudo(fire), { por, now, settings });
  if (!mesmasContagens(c.contagens, contagens)) throw new Error('As quantidades mudaram enquanto a cópia era gerada. Confira os números novos e baixe de novo.');
  return { ...c, nome: nomeCopia(now) };
}

/* ------------------------------------------------------ a limpeza */
export const MENSAGENS = {
  outro: 'A limpeza já foi começada por outra pessoa ou em outra janela. Recarregue o painel para acompanhar.',
  prazo: 'O prazo para apagar os dados de teste terminou em 03/01/2027. Nada foi apagado.',
  incerto: 'A internet falhou e não deu para saber se a limpeza começou. Recarregue o painel: se aparecer “Limpeza não terminada”, toque em “Continuar”.',
  regras: 'As regras novas ainda não foram publicadas no Firebase. Nada foi apagado.',
};
const recusa = codigo => Object.assign(new Error(MENSAGENS[codigo]), { codigo });

/**
 * Cria a ordem, ajusta os Parâmetros, desliga o Modo de testes e apaga os valores por hora, tudo numa gravação só
 * (DT-06). A partir daqui a limpeza não volta atrás. Devolve a ordem criada.
 */
export async function iniciar(fire, { id, por, inicio, settings, whatsapp, contagens, now }) {
  const ns = parametrosLimpos(settings, inicio), em = new Date(now), autoria = { by: por, updatedAt: em };
  const nova = { id, fase: 'andamento', iniciadaEm: em, por, inicioUsoReal: inicio, contagens };
  try {
    await fire.commit([
      { set: ORDEM, novo: true, data: nova },
      { set: 'settings/main', data: { json: JSON.stringify(ns), whatsapp, ...autoria } },
      { set: 'settings/calc', data: { json: JSON.stringify(calcCopy(ns)), ...autoria } },
      { set: 'settings/clock', data: { testMode: false, ...autoria } },
      { del: 'settings/valores' },
    ]);
  } catch (e) {
    // A resposta pode ter se perdido depois de gravar: quem decide é o que está na nuvem
    let ordem;
    try { ordem = await lerOrdem(fire); } catch (e2) { throw recusa(e2.status === 403 ? 'regras' : 'incerto'); }
    if (ordem?.id === id) return ordem;
    if (ordem) throw recusa('outro');
    if (e.status === 403) throw recusa(now >= PRAZO ? 'prazo' : 'regras');
    throw e;
  }
  return nova;
}

/** Repete até 3 vezes quando a falha é passageira (rede, limite ou erro da nuvem). */
async function tentar(fn, pausa) {
  for (let n = 1; ; n++) {
    try { return await fn(); } catch (e) {
      const passageira = !e.status || e.status >= 500 || e.status === 429 || e.status === 409;
      if (!passageira || n === 3) throw e;
      await pausa(2000 * n);
    }
  }
}

/** Apaga uma coleção em lotes até não sobrar nada (DT-07). Repetir não dá erro. */
async function esvaziar(fire, { col, nome }, avisar, pausa) {
  for (let apagados = 0; ;) {
    const ids = await tentar(() => fire.ids(col, LOTE), pausa);
    if (!ids.length) return;
    await tentar(() => fire.commit(ids.map(id => ({ del: `${col}/${id}` }))), pausa);
    avisar({ etapa: 'nuvem', nome, apagados: apagados += ids.length });
  }
}

/**
 * Leva a limpeza já começada até o fim, de qualquer ponto em que tenha parado (RN-10): apaga o que falta, espera o
 * tablet, confere o vazio e conclui. Devolve a ordem; se `parar()` disser que sim durante a espera, ela volta em andamento.
 */
export async function continuar(fire, { avisar = () => {}, pausa = esperar, parar = () => false, intervalo = 10000 } = {}) {
  const ordem = await tentar(() => lerOrdem(fire), pausa);
  if (!ordem) throw new Error('A limpeza ainda não foi começada.');
  if (ordem.fase === 'concluida') return ordem;
  for (const c of COLECOES) await esvaziar(fire, c, avisar, pausa);
  while ((await tentar(() => ler(fire, TABLET), pausa))?.id !== ordem.id) {
    if (parar()) return ordem;
    avisar({ etapa: 'tablet' });
    await pausa(intervalo);
  }
  avisar({ etapa: 'conferencia' });
  for (const c of COLECOES) await esvaziar(fire, c, avisar, pausa);
  try {
    await tentar(() => fire.patch(ORDEM, { fase: 'concluida', concluidaEm: new Date() }), pausa);
  } catch (e) {
    // Outra janela pode ter concluído antes, ou a resposta se perdeu
    if (e.status !== 403) throw e;
    const agora = await lerOrdem(fire);
    if (agora?.fase !== 'concluida') throw e;
  }
  return tentar(() => lerOrdem(fire), pausa);
}
