import assert from 'node:assert/strict';
import { computeDay, computePeriod, fmtMin, incompleteList, monthRange, todayKey, roundMin } from '../js/calc.js';
import { nationalHolidays, easter } from '../js/holidays.js';

// helper: timestamp local (America/Sao_Paulo = UTC-3, sem horário de verão desde 2019)
const T = (date, hhmm) => Date.parse(`${date}T${hhmm}:00-03:00`);
const P = (date, ...hs) => hs.map(h => ({ ts: T(date, h), workDay: date }));
const TODAY = '2026-12-31';
let n = 0; const t = (name, fn) => { fn(); n++; };

t('feriados', () => {
  assert.equal(easter(2026).toISOString().slice(0, 10), '2026-04-05');
  const h = nationalHolidays(2026);
  assert.equal(h['2026-04-03'], 'Sexta-feira Santa');
  assert.equal(h['2026-12-25'], 'Natal');
  assert.equal(h['2026-11-20'], 'Consciência Negra');
});
t('formatação', () => {
  assert.equal(fmtMin(528), '8:48'); assert.equal(fmtMin(-12, true), '−0:12'); assert.equal(fmtMin(0, true), '0:00');
  assert.equal(fmtMin(25, true), '+0:25');
});
t('dia normal exato', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '18:00'), null, null, null, TODAY);
  assert.equal(d.worked, 528); assert.equal(d.net, 0); assert.equal(d.status, 'ok'); assert.deepEqual(d.late, []);
});
t('extra acima da tolerância conta tudo', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '18:25'), null, null, null, TODAY);
  assert.equal(d.extra, 25); assert.equal(d.net, 25);
});
t('extra dentro da tolerância não conta', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '18:08'), null, null, null, TODAY);
  assert.equal(d.net, 0);
});
t('desconto acima da tolerância', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '17:30'), null, null, null, TODAY);
  assert.equal(d.discount, 30); assert.equal(d.net, -30);
});
t('atraso destacado e descontado', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:55', '12:00', '13:30', '18:00'), null, null, null, TODAY);
  assert.deepEqual(d.late, [0]); assert.equal(d.discount, 13);
});
t('atraso dentro da tolerância não destaca', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:46', '12:00', '13:30', '18:00'), null, null, null, TODAY);
  assert.deepEqual(d.late, []); assert.equal(d.net, 0);
});
t('atraso na volta do almoço', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:50', '18:00'), null, null, null, TODAY);
  assert.deepEqual(d.late, [2]); assert.equal(d.discount, 20);
});
t('marcação ímpar = incompleto, não conta', () => {
  const d = computeDay('2026-12-15', P('2026-12-15', '07:42', '12:00', '13:30'), null, null, null, TODAY);
  assert.equal(d.incomplete, true); assert.equal(d.net, 0); assert.equal(d.reason, 'marcação ímpar');
});
t('dia sem marcação no passado = incompleto', () => {
  const d = computeDay('2026-12-02', [], null, null, null, TODAY);
  assert.equal(d.incomplete, true); assert.equal(d.reason, 'sem nenhuma marcação');
});
t('hoje em andamento não é incompleto', () => {
  const d = computeDay('2026-12-31', P('2026-12-31', '07:42'), null, null, null, '2026-12-31');
  assert.equal(d.status, 'emandamento'); assert.equal(d.incomplete, false);
  assert.equal(computeDay('2026-12-31', [], null, null, null, '2026-12-31').incomplete, false);
});
t('futuro ignorado', () => {
  assert.equal(computeDay('2027-01-04', [], null, null, null, TODAY).status, 'futuro');
});
t('falta desconta jornada inteira', () => {
  const d = computeDay('2026-12-24', [], { type: 'falta' }, null, null, TODAY);
  assert.equal(d.discount, 528); assert.equal(d.net, -528); assert.equal(d.status, 'falta'); assert.equal(d.incomplete, false);
});
t('atestado e falta abonada não descontam', () => {
  const a = computeDay('2026-12-23', [], { type: 'atestado' }, null, null, TODAY);
  assert.equal(a.net, 0); assert.equal(a.status, 'abonada'); assert.equal(a.pill, 'Falta abonada');
  const b = computeDay('2026-12-22', [], { type: 'abonada' }, null, null, TODAY);
  assert.equal(b.net, 0);
  const c = computeDay('2026-12-21', [], { type: 'ferias' }, null, null, TODAY);
  assert.equal(c.net, 0); assert.equal(c.absenceLabel, 'Férias');
});
t('feriado sem trabalho', () => {
  const d = computeDay('2026-12-25', [], null, 'Natal', null, TODAY);
  assert.equal(d.status, 'feriado'); assert.equal(d.net, 0); assert.equal(d.incomplete, false);
});
t('feriado trabalhado = tudo extra', () => {
  const d = computeDay('2026-12-25', P('2026-12-25', '08:00', '12:00'), null, 'Natal', null, TODAY);
  assert.equal(d.extra, 240);
});
t('sábado trabalhado = extra; sábado vazio ok', () => {
  assert.equal(computeDay('2026-12-05', P('2026-12-05', '08:00', '11:30'), null, null, null, TODAY).extra, 210);
  const e = computeDay('2026-12-05', [], null, null, null, TODAY);
  assert.equal(e.incomplete, false); assert.equal(e.status, 'folgasemana');
});
t('turno cruzando a virada', () => {
  const ps = [{ ts: T('2026-12-07', '22:00'), workDay: '2026-12-07' }, { ts: T('2026-12-08', '01:00'), workDay: '2026-12-07' }];
  assert.equal(computeDay('2026-12-07', ps, null, null, null, TODAY).worked, 180);
});
t('arredondamento', () => {
  assert.equal(roundMin(23, { passo: 15, modo: 'nearest' }), 30);
  assert.equal(roundMin(23, { passo: 15, modo: 'down' }), 15);
  assert.equal(roundMin(16, { passo: 15, modo: 'up' }), 30);
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '18:23'),
    null, null, { arredondamento: { passo: 15, modo: 'down' } }, TODAY);
  assert.equal(d.extra, 15);
});
t('tolerâncias configuráveis', () => {
  const d = computeDay('2026-12-01', P('2026-12-01', '07:42', '12:00', '13:30', '18:08'), null, null, { tolExtraDia: 5 }, TODAY);
  assert.equal(d.extra, 8);
});
t('adicional desativado por padrão e ativado', () => {
  const sat = P('2026-12-05', '08:00', '12:00');
  assert.equal(computeDay('2026-12-05', sat, null, null, null, TODAY).extraPct, null);
  const on = { adicional: { ativo: true, diaUtil: 50, sabado: 50, domingoFeriado: 100 } };
  assert.equal(computeDay('2026-12-05', sat, null, null, on, TODAY).extraPct, 50);
  assert.equal(computeDay('2026-12-06', P('2026-12-06', '08:00', '12:00'), null, null, on, TODAY).extraPct, 100);
  assert.equal(computeDay('2026-12-25', P('2026-12-25', '08:00', '12:00'), null, 'Natal', on, TODAY).extraPct, 100);
});
t('período e resumo do mês + lista de incompletos', () => {
  const [f, l] = monthRange('2026-12');
  assert.deepEqual([f, l], ['2026-12-01', '2026-12-31']);
  const data = {
    punches: [
      ...P('2026-12-01', '07:42', '12:00', '13:30', '18:30').map(p => ({ ...p, employeeId: 'a' })),
      ...P('2026-12-02', '07:42', '12:00', '13:30', '17:40').map(p => ({ ...p, employeeId: 'a' })),
      ...P('2026-12-03', '07:42', '12:00', '13:30').map(p => ({ ...p, employeeId: 'a' })),
      { ...P('2026-12-04', '08:00')[0], employeeId: 'a', deleted: true },
    ],
    absences: [{ employeeId: 'a', date: '2026-12-04', type: 'abonada' }],
    holidays: [{ date: '2026-12-08', name: 'Aniversário da cidade' }],
  };
  const r = computePeriod('a', '2026-12-01', '2026-12-04', data, null, '2026-12-10');
  assert.equal(r.summary.extra, 30); assert.equal(r.summary.discount, 20); assert.equal(r.summary.total, 10);
  assert.equal(r.summary.incompletos, 1); assert.equal(r.summary.abonadas, 1);
  const inc = incompleteList([{ id: 'a', name: 'Ana' }], '2026-12-01', '2026-12-10', data, null, '2026-12-10');
  assert.deepEqual(inc.map(i => i.date), ['2026-12-03', '2026-12-07', '2026-12-09', '2026-12-10'].filter(d => d !== '2026-12-10'));
  assert.ok(!inc.some(i => i.date === '2026-12-08')); // feriado local
});
t('virada do dia', () => {
  assert.equal(todayKey(T('2026-12-02', '03:30')), '2026-12-01');
  assert.equal(todayKey(T('2026-12-02', '04:00')), '2026-12-02');
});
console.log(`${n} grupos de testes OK`);
