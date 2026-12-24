// Feature 016 (3.2.2): valor por hora e valores em R$. SÓ no painel: este arquivo não vai para o APK do relógio (RN-21).
// Funções puras. Guardado em settings/valores, que só os gestores leem.
import { fmtMin, segunda, addDays } from './calc.js';
import { brDate, brDateTime } from './report.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 123456 (centavos) → "R$ 1.234,56"; negativo com "−". */
export function fmtBRL(centavos) {
  const a = Math.abs(Math.round(centavos));
  const reais = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${centavos < 0 && a ? '−' : ''}R$ ${reais},${String(a % 100).padStart(2, '0')}`;
}

/** Texto digitado → centavos. Aceita "20", "20,5", "20,50", "20.50" e "1.234,56". Lança erro com o motivo. */
export function lerValor(texto) {
  const t = String(texto ?? '').replace(/R\$/i, '').trim();
  if (!t) throw new Error('Informe o valor por hora.');
  const n = t.includes(',') ? t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') : t;
  if (!/^-?\d+(\.\d+)?$/.test(n)) throw new Error('Valor inválido. Exemplo: 20,50.');
  if (/\.\d{3,}$/.test(n)) throw new Error('Use no máximo 2 casas decimais. Exemplo: 20,50.');
  const centavos = Math.round(Number(n) * 100);
  if (centavos <= 0) throw new Error('O valor por hora precisa ser maior que zero.');
  return centavos;
}

/** Lançamentos que valem (não retirados), do mais antigo para o mais novo. */
export const validos = lista => (lista || []).filter(v => !v.retiradoEm).sort((a, b) => a.desde.localeCompare(b.desde));

/** RN-15: o valor de início mais recente que não seja posterior ao dia. Nulo = sem valor. */
export function valorEm(lista, date) {
  const v = validos(lista).filter(x => x.desde <= date);
  return v.length ? v[v.length - 1].centavos : null;
}

/**
 * E001: dias sem valor no espelho em que o primeiro valor começa. O mês é o do domingo da semana da data, e o espelho
 * conta desde a segunda-feira da primeira semana, que pode cair no mês anterior (RN-11). Nulo = nenhum.
 */
export function diasSemValor(lista) {
  const v = validos(lista)[0]; if (!v) return null;
  const mes = addDays(segunda(v.desde), 6).slice(0, 7), de = segunda(mes + '-01');
  return de < v.desde ? { mes, de, ate: addDays(v.desde, -1) } : null;
}

/** E001: texto do aviso no cadastro; vazio quando não falta nenhum dia. */
export function avisoInicio(lista) {
  const f = diasSemValor(lista); if (!f) return '';
  const dias = f.de === f.ate ? `o dia ${brDate(f.de)} fica` : `os dias de ${brDate(f.de)} a ${brDate(f.ate)} ficam`;
  return `Atenção: no espelho de ${f.mes.slice(5)}/${f.mes.slice(0, 4)}, ${dias} sem valor. Se a pessoa já trabalhava antes de ${brDate(addDays(f.ate, 1))}, use a data de início ${brDate(f.de)} ou uma anterior.`;
}

/** Nova lista com o lançamento incluído. Não muda os anteriores (RN-16). */
export function incluirValor(lista, { id, desde, centavos, por, em }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde || '')) throw new Error('Informe a data de início.');
  if (!Number.isInteger(centavos) || centavos <= 0) throw new Error('O valor por hora precisa ser maior que zero.');
  if (validos(lista).some(v => v.desde === desde)) throw new Error(`Já existe um valor com início em ${brDate(desde)}. Corrija ou retire o que está lá.`);
  return [...(lista || []), { id, desde, centavos, por, em }];
}

/** Nova lista com o lançamento marcado como retirado: deixa de valer, mas continua guardado (RN-16). */
export function retirarValor(lista, id, { por, em }) {
  if (!validos(lista).some(v => v.id === id)) throw new Error('Este valor já foi alterado por outra pessoa. Abra de novo.');
  return lista.map(v => v.id === id ? { ...v, retiradoPor: por, retiradoEm: em } : v);
}

/** Corrigir = retirar o errado e incluir o certo. */
export const corrigirValor = (lista, id, novo) => incluirValor(retirarValor(lista, id, novo), novo);

/**
 * RN-17 a RN-20: R$ de um funcionário. r = resultado de computePeriod.
 * Devolve centavos { extras, horas, dsr, descontos, saldo, usados } ou { semValor: true, datas }; com `desde` se existe valor, mas ele começa depois (E001).
 */
export function dinheiro(r, lista) {
  const fechadas = r.weeks.filter(w => !w.aberta);
  const extras = fechadas.flatMap(w => w.extras), dividas = fechadas.flatMap(w => w.dividas);
  const datas = [...extras, ...dividas, ...r.dsrs].map(x => x.date).filter(d => valorEm(lista, d) === null).sort();
  const primeiro = validos(lista)[0];
  if (datas.length || !primeiro) return { semValor: true, datas, ...(primeiro && { desde: primeiro.desde }) };
  const soma = (l, pct) => l.reduce((a, x) => a + x.min * valorEm(lista, x.date) * (100 + (pct ? x.pct : 0)), 0);
  const cent = n => Math.round(n / 6000); // minutos × centavos × percentual ÷ (60 × 100)
  const e = cent(soma(extras, true)), h = cent(soma(dividas)), d = cent(soma(r.dsrs));
  const usados = [];
  for (const x of [...r.anteriores, ...r.days]) {
    const c = valorEm(lista, x.date);
    if (c !== null && x.status !== 'futuro' && usados[usados.length - 1]?.centavos !== c) usados.push({ desde: x.date, centavos: c });
  }
  return { extras: e, horas: h, dsr: d, descontos: h + d, saldo: e - h - d, usados };
}

const cor = c => c > 0 ? 'pos' : c < 0 ? 'neg' : 'zero';
const menos = c => c ? fmtBRL(-c) : fmtBRL(0);

const soDesde = v => `valor só a partir de ${brDate(v.desde)}`;

/** Quadro em R$ da página do funcionário (só no espelho mensal). */
export function quadroValores(m) {
  if (m.semValor && m.desde) return `<div class="rp-rs sem"><b>V${soDesde(m).slice(1)}.</b> Há horas ou DSR a acertar em ${brDate(m.datas[0])}, antes dessa data. Os valores em R$ não foram calculados, e esta pessoa está fora do total geral. Corrija a data de início em Parâmetros → Valor por hora.</div>`;
  if (m.semValor) return `<div class="rp-rs sem"><b>Sem valor/hora${m.datas.length && m.datas[0] !== undefined ? ` em ${brDate(m.datas[0])}` : ''}.</b> Os valores em R$ não foram calculados, e esta pessoa está fora do total geral. Cadastre em Parâmetros → Valor por hora.</div>`;
  const usado = m.usados.map((u, i) => fmtBRL(u.centavos) + (i ? ` a partir de ${brDate(u.desde)}` : '')).join(', ');
  return `<div class="rp-rs"><div class="lb">Valor por hora: ${usado}</div><div class="rs">
    <div><span class="lb">Extras</span><b class="${cor(m.extras)}">${fmtBRL(m.extras)}</b></div>
    <div><span class="lb">Horas descontadas</span><b class="${cor(-m.horas)}">${menos(m.horas)}</b></div>
    <div><span class="lb">DSR descontado</span><b class="${cor(-m.dsr)}">${menos(m.dsr)}</b></div>
    <div class="sal"><span class="lb">Saldo em R$</span><b>${fmtBRL(m.saldo)}</b></div></div></div>`;
}

/** Primeira página do espelho: todos os funcionários e o total geral (RF-11). items: [{ emp, summary, valores }] */
export function paginaResumo({ items, from, to, issuedAt, partial, logo, title = 'Espelho de ponto' }) {
  const com = items.filter(i => !i.valores.semValor), sem = items.filter(i => i.valores.semValor);
  const tot = k => com.reduce((a, i) => a + i.valores[k], 0);
  const neg = min => min ? '−' + fmtMin(min) : fmtMin(0);
  const nome = e => esc(e.name) + (e.active === false ? ' <small>(desligado)</small>' : '');
  const linha = ({ emp, summary: s, valores: v }) => `<tr><td class="d">${nome(emp)}${s.incompletos ? ` <small class="bad">${s.incompletos} dia(s) incompleto(s)</small>` : ''}</td>
    <td>${fmtMin(s.extra)}</td><td>${neg(s.discount - s.dsr)}</td><td>${neg(s.dsr)}</td>
    ${v.semValor ? `<td colspan="4" class="bad">${v.desde ? soDesde(v) : 'sem valor/hora'}</td>` : `<td class="r">${fmtBRL(v.extras)}</td><td class="r">${menos(v.horas)}</td><td class="r">${menos(v.dsr)}</td><td class="r b ${cor(v.saldo)}">${fmtBRL(v.saldo)}</td>`}</tr>`;
  return `<section class="rp-page rp-resumo">
    <div class="rp-head"><img src="${logo}" alt="Mecânica Silveira"><div class="rt"><div class="t1">Resumo do ${esc(title.toLowerCase())}</div>
      <div class="t2">Período: ${brDate(from)} a ${brDate(to)}</div><div class="t3">Emitido em ${esc(brDateTime(issuedAt))}</div></div></div>
    <div class="rp-line"></div>
    <table class="rp-t"><thead><tr><th class="d" rowspan="2">Funcionário</th><th colspan="3">Horas</th><th colspan="4">Valores</th></tr>
      <tr><th>Extras</th><th>Desconto</th><th>DSR</th><th>Extras</th><th>Desconto</th><th>DSR</th><th>Saldo</th></tr></thead>
      <tbody>${items.map(linha).join('')}</tbody>
      <tfoot><tr><td class="d" colspan="4">Total geral${sem.length ? ` (${com.length} de ${items.length} funcionários)` : ''}</td><td class="r">${fmtBRL(tot('extras'))}</td><td class="r">${menos(tot('horas'))}</td><td class="r">${menos(tot('dsr'))}</td><td class="r">${fmtBRL(tot('saldo'))}</td></tr></tfoot></table>
    ${sem.length ? `<div class="rp-warn">Fora do total geral, por falta de valor/hora: ${sem.map(i => esc(i.emp.name) + (i.valores.desde ? ` (${soDesde(i.valores)})` : '')).join(', ')}.</div>` : ''}
    <div class="rp-leg">Uso interno. As horas são acertadas por semana, de segunda a domingo; a semana conta no mês em que termina.</div>
    ${partial ? `<div class="partial"><div class="pt">RELATÓRIO PARCIAL</div><div class="pm">Emitido em ${esc(brDateTime(issuedAt))}. Só entram as semanas já fechadas.</div></div>` : ''}
  </section>`;
}
