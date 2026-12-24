// F014 (3.0.9): espelho com horas no relógio. Cola pura entre os dados do relógio e o cálculo do painel.
// O relógio (Android) roda este arquivo, calc.js e report.js num WebView: a conta é a mesma do painel.
import * as C from './calc.js';
import { employeePage, csvReport, brDateTime } from './report.js';

/**
 * input: { punches, employees, ids, absences, holidays, settings, from, to, issuedAt, dataDe, now }
 *  - punches: marcações do relógio (de from−6 dias até to), formato do painel (ts, workDay, employeeId, manual, edited, deleted)
 *  - employees: [{ id, name, active, reativadoEm }]; ids: funcionários escolhidos (vazio/nulo = todos)
 *  - settings: cópia dos Parâmetros (settings/calc) ou nulo (usa os padrões)
 *  - dataDe: quando o relógio baixou ausências, feriados e Parâmetros (ms) ou nulo
 * Devolve { emps, conferencia: { incompletos, faltas }, html, csv } — nunca valores em R$ (RN-03).
 */
export function espelhoRelogio(input) {
  const S = C.mergeSettings(input.settings);
  const now = input.now ?? Date.now();
  const today = C.todayKey(now, S.virada);
  const { from, to } = input;
  const punches = input.punches || [];
  const employees = input.employees || [];
  const data = {
    punches, absences: input.absences || [], holidays: input.holidays || [],
    inativos: employees.filter(e => !e.active).map(e => e.id),
    reativados: Object.fromEntries(employees.filter(e => e.reativadoEm).map(e => [e.id, e.reativadoEm])),
  };
  const emps = escolhidos(employees, input.ids, punches, S, from, to);
  const conferencia = {
    incompletos: C.incompleteList(emps, from, to, data, S, today),
    faltas: C.faltaAutoList(emps, from, to, data, S, today),
  };
  const items = emps.map(emp => ({ emp, ...C.computePeriod(emp.id, from, to, data, S, today) }));
  const nota = (input.dataDe ? `Dados de ${brDateTime(input.dataDe)} (relógio)` : 'Sem dados da nuvem: ausências e feriados locais não incluídos')
    + (input.settings ? '' : ' · Parâmetros padrão: o painel ainda não enviou a cópia');
  const html = items.map(it => employeePage({
    emp: it.emp, from, to, days: it.days, summary: it.summary, settings: S, title: 'Relatório de ponto',
    issuedAt: input.issuedAt ?? now, partial: false, logo: 'painel/img/logo.png', nota,
  })).join('');
  return { emps: emps.map(e => e.id), conferencia, html, csv: csvReport(items, S) };
}

/** Um funcionário escolhido, ou "todos": ativos + desligados com batida no período ou desligamento nele (como o espelho, Q-06). */
export function escolhidos(employees, ids, punches, settings, from, to) {
  const sorted = [...employees].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (ids && ids.length) return sorted.filter(e => ids.includes(e.id));
  const S = C.mergeSettings(settings);
  const comMarca = new Set(punches.filter(p => !p.deleted && p.workDay >= from && p.workDay <= to).map(p => p.employeeId));
  return sorted.filter(e => e.active || comMarca.has(e.id) || ((S.desligamento[e.id] || '') >= from && (S.desligamento[e.id] || '') <= to));
}
