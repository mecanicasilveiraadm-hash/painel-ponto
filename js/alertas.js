// Feature 018: situação dos alertas, mostrada em Parâmetros (RN-12). Funções puras.
import { mergeSettings, holidayMap, weekday, localParts, hm, fmtClock } from './calc.js';

const TIPOS = { manha: 'aviso das 9h', tarde: 'aviso das 14:30', parado: 'relógio sem contato', voltou: 'relógio voltou' };
/** Minutos sem conferência, no expediente, até aparecer em vermelho. */
export const CONFERENCIA_ATRASADA_MIN = 60;

function quando(ts, now) {
  const p = localParts(ts), h = fmtClock(p.minutes);
  return p.date === localParts(now).date ? `hoje às ${h}` : `${p.date.slice(8)}/${p.date.slice(5, 7)} às ${h}`;
}

/** Já passou uma hora de expediente hoje sem nenhuma conferência? A noite e a folga não contam como atraso. */
export function conferenciaAtrasada(lastCheck, now, settings, holidays = []) {
  const { date, minutes } = localParts(now);
  const blocos = mergeSettings(settings).jornada[weekday(date)] || [];
  if (!blocos.length || holidayMap([Number(date.slice(0, 4))], holidays)[date]) return false;
  if (minutes < hm(blocos[0][0]) || minutes > hm(blocos[blocos.length - 1][1])) return false;
  return !lastCheck || now - lastCheck > CONFERENCIA_ATRASADA_MIN * 60000;
}

/** Linhas do cartão: [{ nome, texto, vermelho }]. alertas/relogio: documentos de "status", ou null. */
export function situacaoAlertas({ ativo, alertas, relogio, now, settings, holidays }) {
  const a = alertas || {}, r = relogio || {};
  const atrasada = ativo && conferenciaAtrasada(a.lastCheck, now, settings, holidays);
  return [
    { nome: 'Última conferência', texto: (a.lastCheck ? quando(a.lastCheck, now) : 'nenhuma ainda') + (atrasada ? '. Os alertas podem estar parados.' : ''), vermelho: !!atrasada },
    { nome: 'Último aviso enviado', texto: a.lastSent ? `${quando(a.lastSent, now)} (${TIPOS[a.lastKind] || 'aviso'})` : 'nenhum ainda', vermelho: false },
    { nome: 'Último contato do relógio', texto: r.lastContact ? quando(r.lastContact, now) : 'nenhum ainda', vermelho: false },
  ];
}
