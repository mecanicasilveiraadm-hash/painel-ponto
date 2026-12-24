import { fmtMin, fmtClock, hm, mergeSettings, flagsMarca } from './calc.js';

const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const brDate = d => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const brShort = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const brDateTime = ts => {
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts));
  const o = {}; f.forEach(p => o[p.type] = p.value);
  return `${o.day}/${o.month}/${o.year} às ${o.hour}:${o.minute}`;
};

export function jornadaText(S) {
  S = mergeSettings(S);
  const groups = {};
  for (let d = 1; d <= 7; d++) {
    const wd = d % 7; const b = S.jornada[wd] || [];
    if (!b.length) continue;
    const key = b.map(([i, o]) => `${i}–${o}`).join(' e ');
    const min = b.reduce((a, [i, o]) => a + hm(o) - hm(i), 0);
    (groups[key] ||= { days: [], min }).days.push(WD[wd]);
  }
  const dayList = days => {
    const idx = days.map(d => WD.indexOf(d)); // já em ordem seg..dom
    const seq = idx.every((v, i) => i === 0 || v === (idx[i - 1] + 1) % 7);
    return days.length > 2 && seq ? `${days[0]} a ${days[days.length - 1]}` : days.join(', ');
  };
  const parts = Object.entries(groups).map(([k, g]) => `${dayList(g.days)}: ${k} (${fmtMin(g.min)} por dia)`);
  return parts.join(' · ') || 'Sem jornada definida';
}

function rulesText(S) {
  S = mergeSettings(S);
  const l = [];
  l.push(`Atraso: entrada após ${S.tolAtrasoMarca} min do horário`);
  l.push(`Desconto só acima de ${S.tolAtrasoDia} min/dia`);
  l.push(`Extra só acima de ${S.tolExtraDia} min/dia`);
  const r = S.arredondamento;
  l.push(r.passo ? `Arredondamento de ${r.passo} min (${{ nearest: 'mais próximo', down: 'para baixo', up: 'para cima' }[r.modo]})` : 'Horas em minutos, sem arredondar');
  if (S.adicional.ativo) l.push(`Adicional: ${S.adicional.diaUtil}% dia útil, ${S.adicional.sabado}% sábado, ${S.adicional.domingoFeriado}% dom./fer.`);
  l.push('Horas acertadas por semana (seg a dom)');
  l.push('Semana devendo: perde o DSR seguinte');
  return l.map(esc).join('<br>');
}

function cellFor(day, i) {
  const m = day.marks[i]; if (m === undefined) return '<td></td>';
  const p = day.punches[i] || {};
  const cls = day.late.includes(i) ? ' class="late"' : '';
  const flag = (p.manual ? '<b class="fm">M</b>' : '') + (p.edited ? '<b class="fe">E</b>' : ''); // Q-03: "M E" como no relógio
  return `<td${cls}>${fmtClock(m)}${flag}</td>`;
}

function rowFor(day, nPairs, anterior = false) {
  const cells = Array.from({ length: nPairs * 2 }, (_, i) => cellFor(day, i)).join('');
  let worked = '—', bal = '—', balCls = 'mut', note = '', pill = '';
  const counted = !day.incomplete && day.status !== 'emandamento' && day.status !== 'futuro';
  if (day.marks.length && !day.incomplete) worked = fmtMin(day.worked);
  if (day.incomplete) { bal = 'Incompleto'; balCls = 'bad'; note = `<span class="bad">${esc(day.reason)}: dia não contado</span>`; }
  else if (day.status === 'emandamento') note = 'Em andamento';
  else if (counted && (day.marks.length || day.status === 'falta')) {
    bal = fmtMin(day.net, true); balCls = day.net > 0 ? 'pos' : day.net < 0 ? 'neg' : 'zero';
  }
  if (day.status === 'falta') { pill = `<span class="pill pf">${day.faltaAuto ? 'Falta (automática)' : 'Falta'}</span>`; worked = day.marks.length ? worked : '—'; }
  else if (day.absence) pill = `<span class="pill ${day.absence === 'falta' ? 'pf' : 'pa'}">${esc(day.pill)}</span>`;
  if (day.absence && day.status === 'abonada' && day.absenceLabel !== day.pill) note = esc(day.absenceLabel);
  if (day.atestado) note = esc(day.absenceLabel.slice(day.pill.length).trim().replace(/^\((.*)\)$/, '$1'));
  if (day.holiday) note = `Feriado: ${esc(day.holiday)}`;
  else if (day.status === 'folgasemana') note = 'Descanso';
  if (day.status === 'desligado') note = 'Desligado';
  if (day.extraPct) note += (note ? ' · ' : '') + `adicional ${day.extraPct}%`;
  if (day.dsr) note = (note ? note + ' · ' : '') + `<b class="bad">DSR descontado −${fmtMin(day.dsr.min)}</b> (semana de ${brShort(day.dsr.de)} a ${brShort(day.dsr.ate)})`;
  if (anterior) note = (note ? note + ' · ' : '') + 'antes do período';
  if (day.avisos && day.avisos.length) note = (note ? note + ' ' : '') + day.avisos.map(a => `<b class="warn">⚠ ${esc(a)}</b>`).join(' ');
  if (day.status === 'ok' && day.expected === 0 && day.marks.length) note = (note ? note + ' · ' : '') + 'Dia sem jornada';
  return `<tr class="${[day.incomplete ? 'inc' : '', anterior ? 'ant' : ''].filter(Boolean).join(' ')}"><td class="d">${brShort(day.date)} ${WD[day.weekday]}</td>${cells}<td class="w">${worked}</td><td class="b ${balCls}">${bal}</td><td class="o">${pill}${note ? `<span>${note}</span>` : ''}</td></tr>`;
}

/** Linha do acerto da semana (feature 016), logo depois do último dia dela que aparece. */
function weekRow(w, nPairs) {
  const p = [];
  if (w.compensado) p.push(`${fmtMin(w.compensado)} compensada${w.compensado >= 120 ? 's' : ''}`);
  if (w.aberta) p.push('fora dos totais até a semana fechar');
  else {
    if (w.extra) p.push(`extra ${fmtMin(w.extra)}`);
    if (w.desconto) p.push(`desconto ${fmtMin(w.desconto)}`);
    if (w.perdeDSR && w.fechaEm === w.ate) p.push('perde o DSR do domingo seguinte');
    if (!w.extra && !w.desconto) p.push('saldo zerado');
  }
  if (w.incompletos) p.push(`${w.incompletos} dia(s) incompleto(s) fora da conta`);
  const cls = w.saldo > 0 ? 'pos' : w.saldo < 0 ? 'neg' : 'zero';
  return `<tr class="wk${w.aberta ? ' ab' : ''}"><td class="d" colspan="${1 + nPairs * 2}">${w.aberta ? 'Semana em aberto' : 'Semana'}: ${brShort(w.de)} a ${brShort(w.fechaEm)}</td>
    <td class="w">${fmtMin(w.worked)}</td><td class="b ${cls}">${fmtMin(w.saldo, true)}</td><td class="o">${p.join(' · ')}</td></tr>`;
}

/**
 * Uma página (um funcionário). Recebe o resultado de computePeriod (days, anteriores, weeks, summary).
 * `quadro`: HTML opcional depois dos totais (o painel usa para os valores; o relógio não envia nada).
 */
export function employeePage({ emp, from, to, days, anteriores = [], weeks = [], summary, settings, title, issuedAt, partial, logo, nota, quadro = '' }) {
  const S = mergeSettings(settings);
  const shown = days.filter(d => d.status !== 'futuro');
  const linhas = [...anteriores, ...shown];
  const maxMarks = Math.max(4, ...linhas.map(d => d.marks.length));
  const nPairs = Math.ceil(maxMarks / 2);
  const head = Array.from({ length: nPairs }, () => '<th>Entrada</th><th>Saída</th>').join('');
  const rows = linhas.map((d, i) => {
    const w = weeks.find(x => d.date >= x.de && d.date <= x.ate);
    const fim = w && !(linhas[i + 1] && linhas[i + 1].date <= w.ate);
    return rowFor(d, nPairs, d.date < from) + (fim ? weekRow(w, nPairs) : '');
  }).join('');
  const last = shown.length ? shown[shown.length - 1].date : to;
  const adic = summary.adicionalAtivo
    ? `<div class="box"><div class="lb">Extras equivalentes com adicional</div><div class="vl pos">${fmtMin(summary.weightedExtra)}</div></div>` : '';
  const partialBox = partial ? `
    <div class="partial"><div class="pt">RELATÓRIO PARCIAL</div>
    <div class="pm">Emitido em ${esc(brDateTime(issuedAt))}. Cobre de ${brDate(from)} a ${brDate(last)}.</div>
    <div class="ps">Os dias seguintes não estão incluídos e os totais acima valem somente para este período.</div></div>` : '';
  return `<section class="rp-page">
    <div class="rp-head"><img src="${logo}" alt="Mecânica Silveira"><div class="rt"><div class="t1">${esc(title)}</div>
      <div class="t2">Período: ${brDate(from)} a ${brDate(to)}</div>
      <div class="t3">Emitido em ${esc(brDateTime(issuedAt))}</div>${nota ? `<div class="t3">${esc(nota)}</div>` : ''}</div></div>
    <div class="rp-line"></div>
    <div class="rp-info"><div class="box f"><div class="lb">Funcionário</div><div class="nm">${esc(emp.name)}${emp.active === false ? ' <small>(desligado)</small>' : ''}</div>
      <div class="lb">Jornada: ${esc(jornadaText(S))}</div></div>
      <div class="box rules"><div class="lb">Regras aplicadas</div><div class="rl">${rulesText(S)}</div></div></div>
    <table class="rp-t"><thead><tr><th class="d">Dia</th>${head}<th>Trabalhadas</th><th>Saldo do dia</th><th class="o">Observação</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rp-leg"><i class="sw"></i> Atraso <b class="fm">M</b> Registro manual <b class="fe">E</b> Marcação editada
      <span class="pill pa">Falta abonada</span><span class="pill pf">Falta</span><b class="bad">Incompleto</b> Dia sem todas as marcações: não é contado</div>
    <div class="rp-tot">
      <div class="box"><div class="lb">Horas extras (o que sobrou de cada semana)</div><div class="vl pos">${fmtMin(summary.extra)}</div></div>
      <div class="box"><div class="lb">Descontos (o que faltou em cada semana + DSR)</div><div class="vl neg">${summary.discount ? '−' : ''}${fmtMin(summary.discount)}</div>${summary.dsr ? `<div class="lb">horas ${fmtMin(summary.discount - summary.dsr)} + DSR ${fmtMin(summary.dsr)}</div>` : ''}</div>
      ${adic}
      <div class="box tot"><div class="lb">Total sugerido no período (extras − descontos)</div><div class="vl">${fmtMin(summary.total, true)}</div></div>
    </div>${quadro}
    ${linhas.some(d => d.avisos && d.avisos.length) ? `<div class="rp-warn warn">${linhas.filter(d => d.avisos && d.avisos.length).length} dia(s) com aviso: confira os lançamentos marcados com ⚠.</div>` : ''}
    ${summary.incompletos ? `<div class="rp-warn">${summary.incompletos} dia(s) incompleto(s) não foram contados nos totais.</div>` : ''}
    ${summary.semanasAbertas ? '<div class="rp-warn mutw">Semana em aberto: entra nos totais do relatório que incluir o domingo em que ela termina.</div>' : ''}
    ${partialBox}
  </section>`;
}

/** CSV: uma linha por dia; as colunas da semana saem na linha do último dia dela (feature 016). Só horas, nunca valores. */
export function csvReport(items, S) {
  const lines = [['Funcionário', 'Data', 'Dia', 'Marcações', 'Trabalhadas (min)', 'Extra do dia (min)', 'Desconto do dia (min)', 'Situação', 'Observação',
    'Semana', 'Saldo da semana (min)', 'Extra da semana (min)', 'Desconto da semana (min)', 'DSR descontado (min)'].join(';')];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const status = { ok: 'Normal', incompleto: 'Incompleto', falta: 'Falta', abonada: 'Abonada', feriado: 'Feriado', folgasemana: 'Descanso', emandamento: 'Em andamento', desligado: 'Desligado' };
  for (const { emp, days, anteriores = [], weeks = [] } of items) {
    const linhas = [...anteriores, ...days.filter(d => d.status !== 'futuro')];
    linhas.forEach((d, i) => {
      const marks = d.marks.map((m, k) => fmtClock(m) + (flagsMarca(d.punches[k]) ? ` (${flagsMarca(d.punches[k])})` : '')).join(' ');
      const obs = [d.incomplete ? d.reason : d.absenceLabel || d.holiday || '', d.dsr ? `DSR descontado ${fmtMin(d.dsr.min)} (semana de ${brShort(d.dsr.de)} a ${brShort(d.dsr.ate)})` : '', ...(d.avisos || []).map(a => 'Aviso: ' + a)].filter(Boolean).join(' · ');
      const w = weeks.find(x => d.date >= x.de && d.date <= x.ate);
      const fim = w && !(linhas[i + 1] && linhas[i + 1].date <= w.ate);
      const semana = fim ? [q(`${brShort(w.de)} a ${brShort(w.fechaEm)}${w.aberta ? ' (em aberto)' : ''}`), w.saldo, w.aberta ? '' : w.extra, w.aberta ? '' : w.desconto] : ['', '', '', ''];
      lines.push([q(emp.name + (emp.active === false ? ' (desligado)' : '')), brDate(d.date), WD[d.weekday], q(marks), d.incomplete ? '' : d.worked, d.extra, d.discount, q(status[d.status] || d.status), q(obs),
        ...semana, d.dsr ? d.dsr.min : ''].join(';'));
    });
  }
  return '\uFEFF' + lines.join('\r\n');
}
