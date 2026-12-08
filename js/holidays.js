// Feriados pré-carregados (spec: _reversa_forward/002-feriados-regionais). Datas em "AAAA-MM-DD".
// Nacionais + RS + Nova Petrópolis. Carnaval NÃO é feriado na oficina.
const pad = n => String(n).padStart(2, '0');

export function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function nationalHolidays(year) {
  const fixed = [
    ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'],
    ['05-01', 'Dia do Trabalho'], ['09-07', 'Independência do Brasil'],
    ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'], ['11-20', 'Consciência Negra'],
    ['12-25', 'Natal'],
    // Estadual (RS)
    ['09-20', 'Revolução Farroupilha'],
    // Municipais (Nova Petrópolis)
    ['07-25', 'Dia do Colono'], ['10-31', 'Dia da Reforma'],
  ];
  const map = {};
  for (const [md, name] of fixed) map[`${year}-${md}`] = name;
  const e = easter(year);
  const goodFriday = new Date(e.getTime() - 2 * 86400000);
  map[iso(goodFriday)] = 'Sexta-feira Santa';
  const corpusChristi = new Date(e.getTime() + 60 * 86400000);
  map[iso(corpusChristi)] = 'Corpus Christi';
  return map;
}
