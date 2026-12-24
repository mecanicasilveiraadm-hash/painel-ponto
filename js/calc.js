// Motor de cálculo do ponto. Funções puras (sem acesso a rede ou tela).
import { nationalHolidays } from './holidays.js';

export const TZ = 'America/Sao_Paulo';

export const DEFAULT_SETTINGS = {
  // jornada por dia da semana (0=domingo ... 6=sábado): lista de blocos [entrada, saída]
  jornada: {
    0: [], 6: [],
    1: [['08:00', '12:00'], ['13:30', '17:54']],
    2: [['08:00', '12:00'], ['13:30', '17:54']],
    3: [['08:00', '12:00'], ['13:30', '17:54']],
    4: [['08:00', '12:00'], ['13:30', '17:54']],
    5: [['08:00', '12:00'], ['13:30', '17:54']],
  },
  tolAtrasoMarca: 5,   // minutos: atraso até isso não é destacado, por marcação de entrada
  tolAtrasoDia: 10,    // minutos: falta de horas no dia até isso não gera desconto
  tolExtraDia: 10,     // minutos: sobra de horas no dia até isso não conta como extra
  arredondamento: { passo: 0, modo: 'nearest' }, // passo em min (0 = sem); modo nearest|down|up
  adicional: { ativo: false, diaUtil: 50, sabado: 50, domingoFeriado: 100 },
  virada: '04:00',
  // feature 011: dia útil passado sem batida e sem ausência vira falta a partir desta data ('' = desligado)
  faltaAutoDesde: '2026-12-01',
  admissao: {}, // id do funcionário → 'AAAA-MM-DD' (opcional, só no painel)
  desligamento: {}, // feature 012: id do funcionário desligado → 'AAAA-MM-DD' (último dia do vínculo, só no painel)
};

/**
 * F014 (RN-04): cópia dos Parâmetros que o relógio pode ler (settings/calc).
 * Lista branca: só as chaves de DEFAULT_SETTINGS; qualquer outra (ex.: valor/hora da 3.2.2) fica de fora.
 */
export function calcCopy(s) {
  const m = mergeSettings(s);
  return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map(k => [k, m[k]]));
}

export function mergeSettings(s) {
  const d = DEFAULT_SETTINGS;
  s = s || {};
  return {
    ...d, ...s,
    jornada: { ...d.jornada, ...(s.jornada || {}) },
    arredondamento: { ...d.arredondamento, ...(s.arredondamento || {}) },
    adicional: { ...d.adicional, ...(s.adicional || {}) },
    admissao: { ...(s.admissao || {}) },
    desligamento: { ...(s.desligamento || {}) },
  };
}

export const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const pad = n => String(n).padStart(2, '0');

export function fmtMin(min, sign = false) {
  const neg = min < 0; const a = Math.abs(Math.round(min));
  const s = `${Math.floor(a / 60)}:${pad(a % 60)}`;
  if (!sign) return neg ? '−' + s : s;
  return min === 0 ? s : (neg ? '−' : '+') + s;
}
export const fmtClock = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

const fmtParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function localParts(ts) {
  const o = {};
  for (const p of fmtParts.formatToParts(new Date(ts))) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, minutes: Number(o.hour) * 60 + Number(o.minute) };
}
export const todayKey = (ts = Date.now(), virada = '04:00') => {
  const p = localParts(ts);
  return p.minutes < hm(virada) ? addDays(p.date, -1) : p.date;
};

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
export const weekday = dateStr => { const [y, m, d] = dateStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
export function daysBetween(from, to) {
  const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out;
}
export const monthRange = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${ym}-01`, `${ym}-${pad(last)}`];
};

// minuto do dia de trabalho (após a virada, pode passar de 1440)
export function workMinute(ts, workDay) {
  const p = localParts(ts);
  return p.date > workDay ? p.minutes + 1440 : p.minutes;
}

export function roundMin(min, r) {
  if (!r || !r.passo) return min;
  const f = min / r.passo;
  const v = r.modo === 'down' ? Math.floor(f) : r.modo === 'up' ? Math.ceil(f) : Math.round(f);
  return v * r.passo;
}

export const ABSENCE_TYPES = {
  ferias: { label: 'Férias', abona: true },
  atestado: { label: 'Atestado', abona: true, pill: 'Falta abonada' },
  folga: { label: 'Folga', abona: true },
  abonada: { label: 'Falta abonada', abona: true },
  falta: { label: 'Falta', abona: false },
};

// Atestado por horas (feature 009): {type:'atestado', mode:'horas', from:'HH:MM', to:'HH:MM', abona, dsr}
export const atestadoHoras = ab => !!(ab && ab.type === 'atestado' && ab.mode === 'horas' && ab.from && ab.to && hm(ab.from) < hm(ab.to));

// Minutos abonados: parte de [from, to] dentro dos blocos da jornada em que não havia marcação (D1)
export function abonoMin(blocks, from, to, marks) {
  const f = hm(from), t = hm(to);
  let tot = 0;
  for (const [i, o] of blocks) {
    const s = Math.max(f, hm(i)), e = Math.min(t, hm(o));
    if (e <= s) continue;
    let covered = 0;
    for (let k = 0; k + 1 < marks.length; k += 2) covered += Math.max(0, Math.min(e, marks[k + 1]) - Math.max(s, marks[k]));
    tot += Math.max(0, e - s - covered);
  }
  return tot;
}

// Valor do DSR em minutos: jornada da semana ÷ 6 (D2)
export function dsrMin(settings) {
  const S = mergeSettings(settings);
  let week = 0;
  for (let wd = 0; wd < 7; wd++) for (const [i, o] of (S.jornada[wd] || [])) week += hm(o) - hm(i);
  return Math.round(week / 6);
}

export function holidayMap(years, local = []) {
  const map = {};
  for (const y of years) Object.assign(map, nationalHolidays(y));
  for (const h of local) if (h && h.date) map[h.date] = h.name || 'Feriado';
  return map;
}

/**
 * Calcula um dia de um funcionário.
 * punches: [{ts, workDay, ...}] já filtrados (não excluídos) do dia
 * absence: {type} | null ; holiday: nome | null ; today: workDay atual
 */
export function computeDay(date, punches, absence, holiday, settings, today, opts = {}) {
  const S = mergeSettings(settings);
  const wd = weekday(date);
  const blocks = S.jornada[wd] || [];
  const workingDay = blocks.length > 0;
  const expectedBase = blocks.reduce((a, [i, o]) => a + hm(o) - hm(i), 0);
  const ps = [...punches].sort((a, b) => a.ts - b.ts);
  const marks = ps.map(p => workMinute(p.ts, date));
  const res = {
    date, weekday: wd, marks, punches: ps, holiday: holiday || null,
    absence: absence ? absence.type : null, absenceLabel: null, pill: null,
    worked: 0, expected: 0, net: 0, extra: 0, discount: 0, extraPct: null,
    late: [], status: 'ok', incomplete: false, reason: null, atestado: null, dsr: null, avisos: [], faltaAuto: false,
  };
  const ah = atestadoHoras(absence);
  const abType0 = absence && !ah ? ABSENCE_TYPES[absence.type] : null;
  // Q-20/Q-21 (feature 010): com batidas, a ausência de dia inteiro não vale para o cálculo (a marcação vence) + aviso
  const abType = abType0 && marks.length === 0 ? abType0 : null;
  if (abType0 && marks.length) res.avisos.push(abType0.abona ? 'Dia abonado com batidas' : 'Falta registrada, mas há batidas');
  if (ah && marks.length) {
    const f = hm(absence.from), t = hm(absence.to);
    let sobre = 0;
    for (let k = 0; k + 1 < marks.length; k += 2) sobre += Math.max(0, Math.min(t, marks[k + 1]) - Math.max(f, marks[k]));
    if (sobre > 0) res.avisos.push('Atestado sobreposto às batidas');
  }

  // atrasos (só destaque): cada entrada comparada ao início do bloco correspondente
  if (workingDay && !holiday && !(abType && abType.abona)) {
    marks.forEach((m, i) => {
      if (i % 2 === 0) {
        const b = blocks[i / 2];
        const noAtestado = ah && hm(b?.[0] || '00:00') >= hm(absence.from) && hm(b?.[0] || '00:00') < hm(absence.to);
        if (b && !noAtestado && m > hm(b[0]) + S.tolAtrasoMarca) res.late.push(i);
      }
    });
  }

  let worked = 0;
  for (let i = 0; i + 1 < marks.length; i += 2) worked += Math.max(0, marks[i + 1] - marks[i]);
  res.worked = worked;

  const isToday = today && date === today;
  const isFuture = today && date > today;
  if (abType0) { res.absenceLabel = abType0.label; res.pill = abType0.pill || abType0.label; }
  let abono = 0;
  if (ah) {
    const abona = !!absence.abona, dsr = !abona && !!absence.dsr;
    abono = abona && workingDay && !holiday ? abonoMin(blocks, absence.from, absence.to, marks) : 0;
    res.atestado = { from: absence.from, to: absence.to, abona, dsr, abonado: abono };
    res.pill = `Atestado ${absence.from}–${absence.to}`;
    res.absenceLabel = `${res.pill} (${abona ? 'abonado' : dsr ? 'descontado + DSR' : 'descontado'})`;
  }

  if (isFuture) { res.status = 'futuro'; return res; }
  // feature 012 (Q-06): desligado, depois do desligamento (ou sem data informada), dia sem batida fica em branco.
  // feature 013 (D3): reativado, o mesmo vale até a véspera da reativação (o período em que esteve fora).
  const fora = opts.desligado || (opts.reativadoEm && date < opts.reativadoEm);
  if (marks.length === 0 && !absence && fora && (!opts.desligadoEm || date > opts.desligadoEm)) {
    res.status = 'desligado'; return res;
  }

  const odd = marks.length % 2 === 1;
  const expected = (holiday || (abType && abType.abona)) ? 0 : expectedBase - abono;
  res.expected = expected;

  if (odd) {
    if (isToday) { res.status = 'emandamento'; return res; }
    res.status = 'incompleto'; res.incomplete = true; res.reason = 'marcação ímpar'; return res;
  }

  if (abType && !abType.abona) { // falta injustificada
    res.status = 'falta';
    if (marks.length === 0) { res.discount = expectedBase; res.net = -expectedBase; return finish(res, S, wd, false); }
  }
  if (marks.length === 0) {
    if (abType) { res.status = abType.abona ? 'abonada' : 'falta'; return res; }
    if (ah && workingDay && !holiday && abono >= expectedBase) { res.status = 'abonada'; return res; }
    if (holiday) { res.status = 'feriado'; return res; }
    if (!workingDay) { res.status = 'folgasemana'; return res; }
    if (isToday) { res.status = 'emandamento'; return res; }
    if (!absence && opts.inicioFalta && date >= opts.inicioFalta) { // falta automática (feature 011)
      res.status = 'falta'; res.faltaAuto = true; res.pill = 'Falta (automática)'; res.absenceLabel = 'Falta (automática)';
      res.discount = expectedBase; res.net = -expectedBase; return res;
    }
    res.status = 'incompleto'; res.incomplete = true; res.reason = 'sem nenhuma marcação'; return res;
  }
  if (res.status !== 'falta') res.status = holiday ? 'feriado' : (abType ? 'abonada' : 'ok');
  return finish(res, S, wd, !!holiday);
}

function finish(res, S, wd, isHoliday) {
  const diff = res.worked - res.expected;
  let net = 0;
  if (diff > 0) net = diff > S.tolExtraDia ? diff : 0;
  else if (diff < 0) net = -diff > S.tolAtrasoDia ? diff : 0;
  // dias sem jornada (fim de semana/feriado): tudo é extra, sem tolerância de desconto
  if (res.expected === 0 && res.worked > 0) net = res.worked > S.tolExtraDia ? res.worked : 0;
  net = roundMin(net, S.arredondamento);
  if (res.status === 'falta' && res.worked === 0) return res; // já definido
  res.net = net;
  res.extra = net > 0 ? net : 0;
  res.discount = net < 0 ? -net : 0;
  if (S.adicional.ativo && res.extra > 0) {
    res.extraPct = (isHoliday || wd === 0) ? S.adicional.domingoFeriado
      : wd === 6 ? S.adicional.sabado : S.adicional.diaUtil;
  }
  return res;
}

export function summarize(days, S) {
  S = mergeSettings(S);
  let extra = 0, discount = 0, weighted = 0, worked = 0, incompletos = 0, faltas = 0, abonadas = 0;
  for (const d of days) {
    extra += d.extra; discount += d.discount; worked += d.worked;
    weighted += d.extra * (1 + (d.extraPct || 0) / 100);
    if (d.incomplete) incompletos++;
    if (d.status === 'falta') faltas++;
    if (d.status === 'abonada') abonadas++;
  }
  return { extra, discount, total: extra - discount, worked, weightedExtra: Math.round(weighted),
    adicionalAtivo: S.adicional.ativo, incompletos, faltas, abonadas };
}

/**
 * Período completo de um funcionário.
 * data: {punches:[{employeeId, workDay, ts, deleted}], absences:[{employeeId,date,type}], holidays:[{date,name}]}
 */
export function computePeriod(employeeId, from, to, data, settings, today) {
  const S = mergeSettings(settings);
  const years = new Set(daysBetween(from, to).map(d => Number(d.slice(0, 4))));
  const hmap = holidayMap(years, data.holidays || []);
  // calcula também os 6 dias antes de `from`: o DSR do primeiro domingo olha a semana anterior (feature 010)
  const desligado = (data.inativos || []).includes(employeeId);
  // feature 013 (D3): data da reativação feita no relógio (employees.reativadoEm)
  const reativadoEm = (data.reativados || {})[employeeId] || '';
  const opts = {
    inicioFalta: inicioFalta(employeeId, S, data), desligado, reativadoEm,
    desligadoEm: desligado || reativadoEm ? S.desligamento[employeeId] || '' : '',
  };
  const all = daysBetween(addDays(from, -6), to).map(date => {
    const ps = (data.punches || []).filter(p => p.employeeId === employeeId && p.workDay === date && !p.deleted);
    const ab = (data.absences || []).find(a => a.employeeId === employeeId && a.date === date) || null;
    return computeDay(date, ps, ab, hmap[date] || null, S, today, opts);
  });
  aplicaDSR(all, S);
  const days = all.filter(d => d.date >= from);
  return { days, summary: summarize(days, S) };
}

/**
 * DSR (features 009 e 010): no domingo seguinte à semana (seg a sáb), no máximo um por semana,
 * se na semana houve falta sem batidas ou atestado por horas "descontar DSR" que descontou horas.
 */
export function aplicaDSR(days, settings) {
  const min = dsrMin(settings);
  if (!min) return days;
  const byDate = Object.fromEntries(days.map(d => [d.date, d]));
  for (const d of days) {
    if (d.weekday !== 0 || d.status === 'futuro' || d.status === 'desligado') continue;
    for (let k = 6; k >= 1; k--) {
      const x = byDate[addDays(d.date, -k)];
      if (!x) continue;
      const motivo = x.status === 'falta' && x.marks.length === 0 ? 'falta'
        : x.atestado && x.atestado.dsr && !x.atestado.abona && x.discount > 0 ? 'atestado' : null;
      if (!motivo) continue;
      d.dsr = { min, from: x.date, motivo };
      d.discount += min; d.net -= min;
      break;
    }
  }
  return days;
}

// Início da falta automática do funcionário (feature 011): a data mais recente entre Parâmetros e a admissão
export function inicioFalta(employeeId, settings, data = {}) {
  const S = mergeSettings(settings);
  // desligado só tem falta automática se a data do desligamento foi informada (feature 012, D5-B)
  if (!S.faltaAutoDesde || ((data.inativos || []).includes(employeeId) && !S.desligamento[employeeId])) return null;
  const adm = S.admissao[employeeId] || '';
  return adm > S.faltaAutoDesde ? adm : S.faltaAutoDesde;
}

export function faltaAutoList(employees, from, to, data, settings, today) {
  const out = [];
  for (const e of employees) {
    const r = computePeriod(e.id, from, to, data, settings, today);
    for (const d of r.days) if (d.faltaAuto) out.push({ employeeId: e.id, name: e.name, date: d.date });
  }
  return out;
}

export function incompleteList(employees, from, to, data, settings, today) {
  const out = [];
  for (const e of employees) {
    const r = computePeriod(e.id, from, to, data, settings, today);
    for (const d of r.days) if (d.incomplete) out.push({ employeeId: e.id, name: e.name, date: d.date, reason: d.reason });
  }
  return out;
}

/* ---------------------------------------------- feature 012: painel igual ao relógio */

/** Q-01: como no relógio, recusa data/hora mais de 1 minuto no futuro. */
export const ehFuturo = (ts, now = Date.now()) => ts > now + 60000;

/** Q-03: sinal da marcação, igual ao relógio: "M", "E" ou "M E". */
export const flagsMarca = p => [p && p.manual ? 'M' : '', p && p.edited ? 'E' : ''].filter(Boolean).join(' ');

/**
 * Q-04/Q-16: sugestão de tipo ao incluir, igual ao relógio (PunchRules.suggest).
 * Com marcação no dia antes do horário: o oposto da última. Sem: Saída de 11:00 a 12:45 e de 17:00 a 19:00
 * em dia útil (seg a sex, no próprio dia civil); Entrada no resto.
 */
export function sugestaoTipo(punchesDoDia, ts, virada = '04:00') {
  const antes = (punchesDoDia || []).filter(p => !p.deleted && p.ts <= ts).sort((a, b) => a.ts - b.ts);
  if (antes.length) return antes[antes.length - 1].type === 'SAIDA' ? 'ENTRADA' : 'SAIDA';
  const lp = localParts(ts), day = todayKey(ts, virada);
  if (day !== lp.date) return 'ENTRADA';
  const wd = weekday(day);
  if (wd === 0 || wd === 6) return 'ENTRADA';
  const m = lp.minutes;
  return (m >= hm('11:00') && m < hm('12:45')) || (m >= hm('17:00') && m < hm('19:00')) ? 'SAIDA' : 'ENTRADA';
}

/**
 * Q-15: "o período todo" de uma ausência = os dias seguidos com a mesma situação, pulando dias sem jornada
 * e feriados. Atestado por horas é sempre só o dia. Retorna as ausências (documentos) em ordem de data.
 */
export function periodoAusencia(absences, employeeId, date, settings, localHolidays = []) {
  const S = mergeSettings(settings);
  const mine = Object.fromEntries((absences || []).filter(a => a.employeeId === employeeId).map(a => [a.date, a]));
  const base = mine[date];
  if (!base) return [];
  if (atestadoHoras(base)) return [base];
  const years = new Set(); for (let k = -130; k <= 130; k += 30) years.add(Number(addDays(date, k).slice(0, 4)));
  const hmap = holidayMap(years, localHolidays);
  const same = a => a && a.type === base.type && !atestadoHoras(a);
  const pula = d => !(S.jornada[weekday(d)] || []).length || !!hmap[d];
  const out = [base];
  for (const dir of [-1, 1]) {
    let d = date;
    for (let k = 0; k < 130; k++) {
      d = addDays(d, dir);
      if (same(mine[d])) { out.push(mine[d]); continue; }
      if (!mine[d] && pula(d)) continue;
      break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
