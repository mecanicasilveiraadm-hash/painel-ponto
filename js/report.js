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
  if (S.adicional.ativo) l.push(`Adicional: ${S.adicional.diaUtil}% dia útil, ${S.adicional.sabado}% sábado, ${S.adicional.domingoFeriado}% dom./feriado`);
  return l.map(esc).join('<br>');
}

function cellFor(day, i) {
  const m = day.marks[i]; if (m === undefined) return '<td></td>';
  const p = day.punches[i] || {};
  const cls = day.late.includes(i) ? ' class="late"' : '';
  const flag = (p.manual ? '<b class="fm">M</b>' : '') + (p.edited ? '<b class="fe">E</b>' : ''); // Q-03: "M E" como no relógio
  return `<td${cls}>${fmtClock(m)}${flag}</td>`;
}

function rowFor(day, nPairs) {
  const cells = Array.from({ length: nPairs * 2 }, (_, i) => cellFor(day, i)).join('');
  let worked = '—', bal = '—', balCls = 'mut', note = '', pill = '';
  const counted = !day.incomplete && day.status !== 'emandamento' && day.status !== 'futuro';
  if (day.marks.length && !day.incomplete) worked = fmtMin(day.worked);
  if (day.incomplete) { bal = 'Incompleto'; balCls = 'bad'; note = `<span class="bad">${esc(day.reason)}: dia não contado</span>`; }
  else if (day.status === 'emandamento') note = 'Em andamento';
  else if (counted && (day.marks.length || day.status === 'falta' || day.dsr)) {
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
  if (day.dsr) note = (note ? note + ' · ' : '') + `DSR descontado −${fmtMin(day.dsr.min)} (${day.dsr.motivo === 'falta' ? 'falta' : 'atestado'} de ${brShort(day.dsr.from)})`;
  if (day.avisos && day.avisos.length) note = (note ? note + ' ' : '') + day.avisos.map(a => `<b class="warn">⚠ ${esc(a)}</b>`).join(' ');
  if (day.status === 'ok' && day.expected === 0 && day.marks.length) note = (note ? note + ' · ' : '') + 'Dia sem jornada: tudo é extra';
  return `<tr class="${day.incomplete ? 'inc' : ''}"><td class="d">${brShort(day.date)} ${WD[day.weekday]}</td>${cells}<td class="w">${worked}</td><td class="b ${balCls}">${bal}</td><td class="o">${pill}${note ? `<span>${note}</span>` : ''}</td></tr>`;
}

/** Uma página (um funcionário). */
export function employeePage({ emp, from, to, days, summary, settings, title, issuedAt, partial, logo, nota }) {
  const S = mergeSettings(settings);
  const shown = days.filter(d => d.status !== 'futuro');
  const maxMarks = Math.max(4, ...shown.map(d => d.marks.length));
  const nPairs = Math.ceil(maxMarks / 2);
  const head = Array.from({ length: nPairs }, () => '<th>Entrada</th><th>Saída</th>').join('');
  const rows = shown.map(d => rowFor(d, nPairs)).join('');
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
    <table class="rp-t"><thead><tr><th class="d">Dia</th>${head}<th>Trabalhadas</th><th>Extra / desc.</th><th class="o">Observação</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rp-leg"><i class="sw"></i> Atraso <b class="fm">M</b> Registro manual <b class="fe">E</b> Marcação editada
      <span class="pill pa">Falta abonada</span><span class="pill pf">Falta</span><b class="bad">Incompleto</b> Dia sem todas as marcações: não é contado</div>
    <div class="rp-tot">
      <div class="box"><div class="lb">Horas extras (soma dos dias positivos)</div><div class="vl pos">${fmtMin(summary.extra)}</div></div>
      <div class="box"><div class="lb">Descontos (soma dos dias negativos)</div><div class="vl neg">${summary.discount ? '−' : ''}${fmtMin(summary.discount)}</div></div>
      ${adic}
      <div class="box tot"><div class="lb">Total sugerido no período (extras + descontos)</div><div class="vl">${fmtMin(summary.total, true)}</div></div>
    </div>
    ${shown.some(d => d.avisos && d.avisos.length) ? `<div class="rp-warn warn">${shown.filter(d => d.avisos && d.avisos.length).length} dia(s) com aviso: confira os lançamentos marcados com ⚠.</div>` : ''}
    ${summary.incompletos ? `<div class="rp-warn">${summary.incompletos} dia(s) incompleto(s) não foram contados nos totais.</div>` : ''}
    ${partialBox}
  </section>`;
}

export function csvReport(items, S) {
  const lines = [['Funcionário', 'Data', 'Dia', 'Marcações', 'Trabalhadas (min)', 'Extra (min)', 'Desconto (min)', 'Situação', 'Observação'].join(';')];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const status = { ok: 'Normal', incompleto: 'Incompleto', falta: 'Falta', abonada: 'Abonada', feriado: 'Feriado', folgasemana: 'Descanso', emandamento: 'Em andamento', desligado: 'Desligado' };
  for (const { emp, days } of items) for (const d of days) {
    if (d.status === 'futuro') continue;
    const marks = d.marks.map((m, i) => fmtClock(m) + (flagsMarca(d.punches[i]) ? ` (${flagsMarca(d.punches[i])})` : '')).join(' ');
    const obs = [d.incomplete ? d.reason : d.absenceLabel || d.holiday || '', d.dsr ? `DSR descontado ${fmtMin(d.dsr.min)} (${d.dsr.motivo} de ${brShort(d.dsr.from)})` : '', ...(d.avisos || []).map(a => 'Aviso: ' + a)].filter(Boolean).join(' · ');
    lines.push([q(emp.name + (emp.active === false ? ' (desligado)' : '')), brDate(d.date), WD[d.weekday], q(marks), d.incomplete ? '' : d.worked, d.extra, d.discount, q(status[d.status] || d.status), q(obs)].join(';'));
  }
  return '﻿' + lines.join('\r\n');
}
