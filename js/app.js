import { Fire, LS } from './fire.js';
import * as C from './calc.js';
import { employeePage, csvReport, brDate, brShort, brDateTime } from './report.js';
import * as V from './valores.js';
import { situacaoAlertas } from './alertas.js';
import * as L from './limpeza.js';
import { textoProblema, linkWhatsApp, numeroWhatsApp, limparTexto, MAX_TEXTO, ehFalha, resumoFalha, textoFalha, temFalhaPendente, LUGAR_FALHA } from './problema.js';

const cfg = window.PONTO_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const app = $('#app');
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WDLONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const S = { fire: null, admin: null, employees: [], settings: C.mergeSettings(), holidays: [], absences: [], tab: 'marcacoes', pending: null, testMode: true, whatsapp: '', falhasPendentes: false, limpeza: null };
const VERSION = window.PONTO_VERSION || 'dev';
let apiKey = cfg.apiKey || LS.get('ponto.apiKey') || '';

function toast(msg, bad = false) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), bad ? 5000 : 2600);
}
function modal(html) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="md">${html}</div>`; document.body.append(ov);
  ov.close = () => ov.remove(); return ov;
}
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const nowDate = () => C.todayKey();
const nowTime = () => C.fmtClock(C.localParts(Date.now()).minutes);
const tsFrom = (date, time) => Date.parse(`${date}T${time}:00-03:00`);
const empName = id => S.employees.find(e => e.id === id)?.name || '(removido)';
const settingsKey = () => S.settings;

/* ---------------------------------------------------------------- login */
function loginView(msg = '') {
  app.innerHTML = `<div class="login"><img src="img/logo.png" alt="Mecânica Silveira"><h1>Painel do Ponto</h1>
    <form id="lf">
      <label>E-mail</label><input id="em" type="email" autocomplete="username" required>
      <label>Senha</label><input id="pw" type="password" autocomplete="current-password" required>
      ${apiKey ? '' : '<label>Chave de API da Web (só na primeira vez)</label><input id="ak" placeholder="AIza..." required>'}
      <button class="btn" style="width:100%;margin-top:16px">Entrar</button>
      <div class="err" id="er">${esc(msg)}</div>
    </form></div>`;
  $('#lf').onsubmit = async ev => {
    ev.preventDefault(); $('#er').textContent = '';
    if (!apiKey) apiKey = $('#ak').value.trim();
    S.fire = new Fire(apiKey, cfg.projectId);
    try {
      await S.fire.signIn($('#em').value.trim(), $('#pw').value);
      LS.set('ponto.apiKey', apiKey);
      await boot();
    } catch (e) { if (!cfg.apiKey && /API/.test(e.message)) { apiKey = ''; LS.del('ponto.apiKey'); } loginView(e.message); }
  };
}

async function boot() {
  app.innerHTML = '<div class="login">Carregando…</div>';
  try {
    const me = await S.fire.get('admins/' + S.fire.uid);
    S.admin = { uid: S.fire.uid, name: me.name || me.nome || S.fire.email };
  } catch (e) {
    S.fire.signOut();
    return loginView(e.status === 403 || e.status === 404
      ? 'Este usuário não está cadastrado como gestor (coleção admins).' : 'Erro ao validar acesso: ' + e.message);
  }
  await reloadBase();
  shell();
}
// F014: o relógio lê só esta cópia (settings/calc), nunca settings/main
const gravaCopiaCalc = settings => S.fire.set('settings/calc', { json: JSON.stringify(C.calcCopy(settings)), by: S.admin.name, updatedAt: new Date() });
async function reloadBase() {
  const f = S.fire;
  const [emps, abs, hol] = await Promise.all([f.list('employees'), f.list('absences'), f.list('holidays')]);
  S.employees = emps.map(e => ({ id: e.id, name: e.name, active: e.active !== false, termoEm: e.termoEm || '', reativadoEm: e.reativadoEm || '' })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  S.absences = abs; S.holidays = hol;
  try { const st = await f.get('settings/main'); S.settings = C.mergeSettings(JSON.parse(st.json)); S.whatsapp = st.whatsapp || ''; } catch { S.settings = C.mergeSettings(); }
  // Modo de testes: documento separado, que o relógio também lê. Sem documento = ligado.
  // F014 (RN-04): cópia dos Parâmetros de cálculo para o relógio (sem WhatsApp e sem valores)
  try { const cc = await f.get('settings/calc'); if (cc.json !== JSON.stringify(C.calcCopy(S.settings))) await gravaCopiaCalc(S.settings); }
  catch (e) { if (e.status === 404) { try { await gravaCopiaCalc(S.settings); } catch { /* tenta de novo na próxima entrada */ } } }
  try { const ck = await f.get('settings/clock'); S.testMode = ck.testMode !== false; } catch { S.testMode = true; }
  // F020: limpeza dos dados de teste. Sem as regras novas (403) ou sem resposta, segue como se nunca tivesse começado
  try { S.limpeza = await L.lerOrdem(f); } catch { S.limpeza = null; }
  // F008 (RN-09): sem Modo de testes, a aba aparece só se houver falha automática não enviada
  if (!S.testMode) {
    try { S.falhasPendentes = temFalhaPendente(await f.query('problems', [], 'createdAt', { desc: true, limit: 50 })); } catch { S.falhasPendentes = false; }
  }
}

/* ---------------------------------------------------------------- shell */
const BASE_TABS = [['marcacoes', 'Marcações'], ['ausencias', 'Ausências e feriados'], ['relatorios', 'Relatórios'], ['parametros', 'Parâmetros'], ['historico', 'Histórico de alterações']];
const tabs = () => S.testMode || S.falhasPendentes ? [...BASE_TABS, ['problemas', 'Problemas do relógio']] : BASE_TABS;
const tabName = k => tabs().find(([x]) => x === k)?.[1] || 'Outro';
function shell() {
  if (!tabs().some(([k]) => k === S.tab)) S.tab = 'marcacoes';
  app.innerHTML = `<header class="top"><img src="img/logo.png" alt=""><b>Painel do Ponto</b><button class="ver" id="ver" title="Ver novidades">v${esc(VERSION)}</button><span class="sp"></span>
    ${S.testMode ? '<button class="rep" id="rep">Reportar problema</button>' : ''}
    <span class="who">${esc(S.admin.name)}</span><button class="btn ghost sm" id="out" style="background:none;color:#fff;border-color:#fff">Sair</button></header>
    <nav class="tabs">${tabs().map(([k, n]) => `<button data-k="${k}" class="${S.tab === k ? 'on' : ''}">${n}</button>`).join('')}</nav>
    ${S.limpeza?.fase === 'andamento' ? `<div class="aviso"><b>Limpeza não terminada.</b> Não cadastre ninguém nem lance nada até ela terminar. <button class="btn red sm" id="lpc">Continuar</button></div>` : ''}<main id="main"></main>`;
  if (S.limpeza?.fase === 'andamento') $('#lpc').onclick = () => limpezaAndamento();
  $('#out').onclick = () => { S.fire.signOut(); loginView(); };
  $('#ver').onclick = () => showNews();
  if (S.testMode) $('#rep').onclick = () => reportDialog();
  app.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.k));
  go(S.tab);
  if (LS.get('ponto.novidadesVistas') !== VERSION) { LS.set('ponto.novidadesVistas', VERSION); showNews(); }
}
function go(tab) {
  S.tab = tab;
  app.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.k === tab));
  ({ marcacoes: viewPunches, ausencias: viewAbsences, relatorios: viewReports, parametros: viewParams, historico: viewHistory, problemas: viewProblems })[tab]();
}

/* ------------------------------------------- versão e novidades (F005) */
async function showNews() {
  const ov = modal('<h3>Novidades</h3><p class="note">Carregando…</p>');
  try {
    const r = await fetch('novidades/novidades.json', { cache: 'no-cache' });
    const lista = await r.json();
    ov.querySelector('.md').innerHTML = `<h3>Novidades</h3><p class="note">Versão atual: <b>${esc(VERSION)}</b></p><div class="news">${lista.map(n => `<h4>${brDate(n.data)} — ${esc(n.titulo)}</h4><ul>${n.itens.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}</div>
      <div class="ac"><button class="btn" id="nx">Fechar</button></div>`;
  } catch (e) {
    ov.querySelector('.md').innerHTML = `<h3>Novidades</h3><p class="err">Não foi possível carregar: ${esc(e.message)}</p><div class="ac"><button class="btn" id="nx">Fechar</button></div>`;
  }
  $('#nx', ov).onclick = ov.close;
}

/* --------------------------------------- Reportar problema (F005, painel) */
function abrirWhatsApp(texto) {
  const link = linkWhatsApp(S.whatsapp, texto);
  if (!link) { toast('Cadastre o WhatsApp em Parâmetros.', true); return false; }
  window.open(link, '_blank', 'noopener');
  return true;
}
function reportDialog() {
  const ov = modal(`<h3>Reportar problema</h3><p class="note">O WhatsApp abre com o texto pronto, já com a versão, a tela e a data. É só enviar.</p>
    <div class="fl">Onde aconteceu<select id="rl">${tabs().map(([k, n]) => `<option ${k === S.tab ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option>Outro</option></select></div>
    <div class="fl">O que aconteceu<textarea id="rt" maxlength="${MAX_TEXTO}" placeholder="Ex.: o espelho saiu sem o sábado"></textarea></div>
    <div class="ac"><button class="btn ghost" id="rc">Cancelar</button><button class="btn red" id="rs">Abrir WhatsApp</button></div>`);
  $('#rc', ov).onclick = ov.close;
  $('#rs', ov).onclick = () => {
    const texto = limparTexto($('#rt', ov).value);
    if (!texto) return toast('Descreva o problema.', true);
    const msg = textoProblema({ texto, aparelho: 'Painel', lugar: $('#rl', ov).value, versao: VERSION, ts: Date.now(), autor: S.admin.name });
    if (abrirWhatsApp(msg)) ov.close();
  };
}

/* ---------------------------------------------- Problemas do relógio */
async function viewProblems() {
  $('#main').innerHTML = `<div class="card"><h2>Problemas do relógio</h2><p class="sub">Relatos feitos na área do administrador do relógio e falhas automáticas (quando o app fechou por erro). Chegam na sincronização. Toque em “Enviar ao WhatsApp” para mandar o texto pronto.</p><div id="pr">Carregando…</div></div>`;
  try {
    const list = await S.fire.query('problems', [], 'createdAt', { desc: true, limit: 100 });
    $('#pr').innerHTML = list.length ? `<table class="t"><thead><tr><th>Quando</th><th>Onde</th><th>Versão</th><th>O que aconteceu</th><th></th></tr></thead><tbody>${list.map(p => `
      <tr><td>${brDateTime(p.createdAt)}</td><td>${ehFalha(p) ? `<span class="tag bad">${esc(LUGAR_FALHA)}</span>` : esc(p.place)}</td><td>${esc(p.version)}</td>
      <td style="white-space:pre-wrap">${ehFalha(p) ? `${esc(resumoFalha(p))} <button class="btn ghost sm" data-det="${esc(p.id)}">Ver detalhes</button>` : esc(p.text)}</td>
      <td>${p.sentAt ? `<span class="tag ok">enviado ${brDateTime(p.sentAt)}${p.sentBy ? ' · ' + esc(p.sentBy) : ''}</span> ` : ''}<button class="btn ${p.sentAt ? 'ghost' : 'red'} sm" data-pid="${esc(p.id)}">${p.sentAt ? 'Enviar de novo' : 'Enviar ao WhatsApp'}</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="note">Nenhum problema relatado no relógio.</p>';
    $('#pr').querySelectorAll('[data-det]').forEach(b => b.onclick = () => crashDetails(list.find(x => x.id === b.dataset.det)));
    $('#pr').querySelectorAll('[data-pid]').forEach(b => b.onclick = async () => {
      const p = list.find(x => x.id === b.dataset.pid);
      const msg = ehFalha(p) ? textoFalha(p)
        : textoProblema({ texto: p.text, aparelho: 'Relógio', lugar: p.place, versao: p.version, ts: p.createdAt, autor: 'Relógio' });
      if (!abrirWhatsApp(msg)) return;
      try {
        await S.fire.patch('problems/' + p.id, { sentAt: new Date(), sentBy: S.admin.name });
        if (ehFalha(p) && !S.testMode) { S.falhasPendentes = temFalhaPendente(list.map(x => x.id === p.id ? { ...x, sentAt: 1 } : x)); }
        viewProblems();
      } catch (e) { toast('WhatsApp aberto, mas não consegui marcar como enviado: ' + e.message, true); }
    });
  } catch (e) { $('#pr').innerHTML = `<p class="err">Erro ao carregar: ${esc(e.message)}${e.status === 403 ? ' (cole as regras novas no Firebase)' : ''}</p>`; }
}
/** F008 (RN-08, RN-10): texto técnico completo da falha, com "Copiar detalhes" para colar na conversa com o Claude. */
function crashDetails(p) {
  const detalhe = p.detail || p.text || '';
  const ov = modal(`<h3>Falha automática</h3><p class="note">Versão ${esc(p.version)} · ${brDateTime(p.createdAt)}${(Number(p.count) || 1) > 1 ? ` · aconteceu ${Number(p.count)} vezes, a última em ${brDateTime(p.lastAt || p.createdAt)}` : ''}</p>
    <pre style="max-height:55vh;overflow:auto;white-space:pre-wrap;font-size:12px;background:#f4f5f8;padding:10px;border-radius:6px">${esc(detalhe)}</pre>
    <div class="ac"><button class="btn ghost" id="dx">Fechar</button><button class="btn red" id="dc">Copiar detalhes</button></div>`);
  $('#dx', ov).onclick = ov.close;
  $('#dc', ov).onclick = async () => {
    try { await navigator.clipboard.writeText(detalhe); toast('Detalhes copiados. Cole na conversa com o Claude.'); }
    catch { toast('Não consegui copiar. Selecione o texto e copie à mão.', true); }
  };
}
const empOptions = (sel, all) => (all ? '<option value="">Todos</option>' : '') +
  S.employees.map(e => `<option value="${e.id}" ${e.id === sel ? 'selected' : ''}>${esc(e.name)}${e.active ? '' : ' (inativo)'}</option>`).join('');

/* --------------------------------------------------------------- dados */
async function loadPunches(from, to) {
  const docs = await S.fire.query('punches', [['workDay', '>=', from], ['workDay', '<=', to]]);
  return docs.map(d => ({
    id: d.id, employeeId: d.employeeId, employeeName: d.employeeName, ts: d.timestamp, workDay: d.workDay,
    type: d.type, manual: d.source === 'manual', edited: !!d.edited, deleted: !!d.deleted, revision: d.revision || 0,
  }));
}
const dataFor = punches => ({ punches, absences: S.absences, holidays: S.holidays, inativos: S.employees.filter(e => !e.active).map(e => e.id),
  reativados: Object.fromEntries(S.employees.filter(e => e.reativadoEm).map(e => [e.id, e.reativadoEm])) });

/* ------------------------------------------------------------ marcações */
const filt = { emp: '', from: '', to: '', showDel: false };
async function viewPunches() {
  const today = nowDate();
  if (!filt.from) { filt.from = C.addDays(today, -6); filt.to = today; }
  $('#main').innerHTML = `<div class="card"><h2>Marcações</h2><p class="sub">Clique numa marcação para corrigir ou excluir. As alterações chegam ao relógio na próxima sincronização.</p>
    <div class="bar"><label>Funcionário<select id="fe">${empOptions(filt.emp, true)}</select></label>
    <label>De<input type="date" id="ff" value="${filt.from}"></label><label>Até<input type="date" id="ft" value="${filt.to}"></label>
    <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="fd" ${filt.showDel ? 'checked' : ''}> mostrar excluídas</label>
    <span class="grow"></span><button class="btn" id="fa">+ Incluir marcação</button></div>
    <div id="pl">Carregando…</div></div>`;
  const reload = () => { filt.emp = $('#fe').value; filt.from = $('#ff').value; filt.to = $('#ft').value; filt.showDel = $('#fd').checked; viewPunches(); };
  ['fe', 'ff', 'ft', 'fd'].forEach(i => $('#' + i).onchange = reload);
  $('#fa').onclick = () => punchDialog(null, { employeeId: filt.emp, date: filt.to || today });
  if (!filt.from || !filt.to || filt.from > filt.to) { $('#pl').textContent = 'Período inválido.'; return; }
  if (C.daysBetween(filt.from, filt.to).length > 93) { $('#pl').textContent = 'Escolha um período de até 93 dias.'; return; }
  try {
    const all = await loadPunches(filt.from, filt.to);
    const data = dataFor(all);
    const emps = S.employees.filter(e => !filt.emp || e.id === filt.emp);
    const rows = [];
    for (const e of emps) {
      const r = C.computePeriod(e.id, filt.from, filt.to, data, S.settings, today);
      for (const d of r.days) {
        const raw = all.filter(p => p.employeeId === e.id && p.workDay === d.date && (filt.showDel || !p.deleted)).sort((a, b) => a.ts - b.ts);
        if (!raw.length && !d.incomplete) continue;
        rows.push({ e, d, raw });
      }
    }
    rows.sort((a, b) => b.d.date.localeCompare(a.d.date) || a.e.name.localeCompare(b.e.name, 'pt-BR'));
    $('#pl').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Dia</th><th>Funcionário</th><th>Marcações</th><th>Situação</th><th></th></tr></thead><tbody>${rows.map(({ e, d, raw }) => `
      <tr><td><b>${brShort(d.date)}</b> ${WD[d.weekday]}</td><td>${esc(e.name)}</td>
      <td>${raw.map(p => `<span class="chip ${p.deleted ? 'del' : ''}" data-id="${p.id}">${C.fmtClock(C.localParts(p.ts).minutes)} <small>${p.type === 'SAIDA' ? 'Saída' : 'Entrada'}</small>${p.manual ? '<b class="fm">M</b>' : ''}${p.edited ? '<b class="fe">E</b>' : ''}</span>`).join('') || '<span class="note">nenhuma</span>'}</td>
      <td>${statusTag(d)}</td><td><button class="btn ghost sm" data-add="${e.id}|${d.date}">+ marcação</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="note">Nenhuma marcação neste período.</p>';
    $('#pl').querySelectorAll('.chip').forEach(c => c.onclick = () => punchDialog(all.find(p => p.id === c.dataset.id)));
    $('#pl').querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const [id, date] = b.dataset.add.split('|'); punchDialog(null, { employeeId: id, date }); });
  } catch (e) { $('#pl').innerHTML = `<p class="err">Erro ao carregar: ${esc(e.message)}</p>`; }
}
function statusTag(d) {
  const av = (d.avisos || []).map(a => `<span class="tag warn">⚠ ${esc(a)}</span>`).join(' ');
  return statusTag0(d) + (av ? ' ' + av : '');
}
function statusTag0(d) {
  if (d.incomplete) return `<span class="tag bad">Incompleto: ${esc(d.reason)}</span>`;
  if (d.status === 'falta') return `<span class="tag pf">${d.faltaAuto ? 'Falta (automática)' : 'Falta'}</span>`;
  if (d.atestado && d.marks.length) return `<span class="tag pa">${esc(d.absenceLabel)}</span> <span class="tag ok">${C.fmtMin(d.worked)} · ${C.fmtMin(d.net, true)}</span>`;
  if (d.absence && d.marks.length) return `<span class="tag ${d.absence === 'falta' ? 'pf' : 'pa'}">${esc(d.pill)}</span> <span class="tag ok">${C.fmtMin(d.worked)} · ${C.fmtMin(d.net, true)}</span>`;
  if (d.absence) return `<span class="tag pa">${esc(d.pill)}</span>`;
  if (d.holiday) return `<span class="tag mut">${esc(d.holiday)}</span>`;
  if (d.status === 'emandamento') return '<span class="tag mut">Em andamento</span>';
  if (d.marks.length) return `<span class="tag ok">${C.fmtMin(d.worked)} · ${C.fmtMin(d.net, true)}</span>`;
  return '';
}

// Rótulo do histórico. Restaurar (Q-02) vai como EDITADA + restored, porque o relógio atual só conhece 3 ações.
const histLabel = (x, cap) => {
  const t = x.restored ? 'restaurada' : ({ CRIADA: 'incluída', EDITADA: 'editada', EXCLUIDA: 'excluída' }[x.action] || x.action);
  return cap ? t.charAt(0).toUpperCase() + t.slice(1) : t;
};
async function writeHistory(p, action, oldV, newV, extra = {}) {
  // Q-11: a nuvem confere que author é o nome do gestor logado e authorEmail é o e-mail do login
  const rec = { punchId: p.id, employeeName: p.employeeName, changedAt: new Date(), action, author: S.admin.name, authorEmail: S.fire.email, origin: 'painel', ...extra };
  if (oldV) { rec.oldTimestamp = new Date(oldV.ts); rec.oldType = oldV.type; }
  if (newV) { rec.newTimestamp = new Date(newV.ts); rec.newType = newV.type; }
  await S.fire.create('punchHistory', uuid(), rec);
}
const punchFields = p => ({
  employeeId: p.employeeId, employeeName: p.employeeName, timestamp: new Date(p.ts), workDay: p.workDay, type: p.type,
  suggestedType: p.suggestedType || p.type, source: p.manual ? 'manual' : 'relogio', edited: !!p.edited, deleted: !!p.deleted,
  revision: p.revision, updatedAt: new Date(), updatedBy: S.admin.name,
});

function punchDialog(p, pre = {}) {
  const isNew = !p;
  const ts = p ? p.ts : null;
  const lp = ts ? C.localParts(ts) : null;
  const date = lp ? lp.date : (pre.date || nowDate());
  const time = lp ? C.fmtClock(lp.minutes) : nowTime();
  const ro = !!(p && p.deleted); // Q-02: excluída só se vê; para voltar, "Restaurar marcação"
  const ov = modal(`<h3>${isNew ? 'Incluir marcação' : ro ? 'Marcação excluída' : 'Corrigir marcação'}</h3>
    <div class="fl">Funcionário<select id="pe" ${isNew ? '' : 'disabled'}>${empOptions(p ? p.employeeId : pre.employeeId)}</select></div>
    <div class="fl">Data<input type="date" id="pd" value="${date}" ${ro ? 'disabled' : ''}></div>
    <div class="fl">Horário<input type="time" id="pt" value="${time}" ${ro ? 'disabled' : ''}></div>
    <div class="fl">Tipo<select id="py" ${ro ? 'disabled' : ''}><option value="ENTRADA">Entrada</option><option value="SAIDA">Saída</option></select></div>
    ${p ? `<div class="note">Marcação ${p.manual ? 'manual' : 'do relógio'}${p.edited ? ', já editada' : ''}${p.deleted ? ', EXCLUÍDA' : ''}.</div><div class="hist" id="ph">Carregando histórico…</div>` : ''}
    ${ro ? '<p class="note">Marcação excluída não pode ser corrigida. Para ela voltar a contar, use “Restaurar marcação”.</p>' : ''}
    <div class="ac">${p && !p.deleted ? '<button class="btn red" id="pdel" style="margin-right:auto">Excluir</button>' : ''}${ro
      ? '<button class="btn ghost" id="pc">Fechar</button><button class="btn" id="prs">Restaurar marcação</button>'
      : '<button class="btn ghost" id="pc">Cancelar</button><button class="btn" id="ps">Salvar</button>'}</div>`);
  if (p) $('#py', ov).value = p.type;
  else {
    // Q-04/Q-16: igual ao relógio (oposto da última antes do horário; sem nenhuma, horários fixos).
    // Recalcula ao trocar funcionário, data ou horário, até o gestor escolher o tipo à mão.
    let manualType = false, seq = 0;
    $('#py', ov).onchange = () => { manualType = true; };
    const suggest = () => {
      if (manualType) return;
      const emp = $('#pe', ov).value, d = $('#pd', ov).value, t = $('#pt', ov).value;
      if (!d || !t) return;
      const ts = tsFrom(d, t), wd = C.todayKey(ts, S.settings.virada), my = ++seq;
      loadPunches(wd, wd).then(l => {
        if (my !== seq || manualType) return;
        $('#py', ov).value = C.sugestaoTipo(l.filter(x => x.employeeId === emp && x.workDay === wd), ts, S.settings.virada);
      }).catch(() => {});
    };
    $('#pe', ov).onchange = suggest; $('#pd', ov).onchange = suggest; $('#pt', ov).onchange = suggest; suggest();
  }
  if (p) S.fire.query('punchHistory', [['punchId', '==', p.id]]).then(h => {
    h.sort((a, b) => b.changedAt - a.changedAt);
    $('#ph', ov).innerHTML = h.length ? '<b>Histórico</b><br>' + h.map(x => `${brDateTime(x.changedAt)} — ${esc(histLabel(x))}${x.author ? ' por ' + esc(x.author) : ' no relógio'}${x.oldTimestamp ? ` (de ${C.fmtClock(C.localParts(x.oldTimestamp).minutes)}${x.newTimestamp ? ' para ' + C.fmtClock(C.localParts(x.newTimestamp).minutes) : ''})` : ''}`).join('<br>') : 'Sem alterações registradas.';
  }).catch(() => { $('#ph', ov).textContent = ''; });
  $('#pc', ov).onclick = ov.close;
  const busy = on => ov.querySelectorAll('button').forEach(b => b.disabled = on);
  const restore = $('#prs', ov);
  if (restore) restore.onclick = async () => {
    busy(true);
    try {
      const cur = await S.fire.get('punches/' + p.id);
      if (!cur.deleted) { toast('Esta marcação já estava valendo.'); ov.close(); go(S.tab); return; }
      const base = { id: p.id, employeeId: cur.employeeId, employeeName: cur.employeeName, ts: cur.timestamp, workDay: cur.workDay, type: cur.type, suggestedType: cur.suggestedType, manual: cur.source === 'manual', edited: !!cur.edited, revision: cur.revision || 0 };
      const np = { ...base, deleted: false, revision: base.revision + 1 };
      await S.fire.set('punches/' + p.id, punchFields(np));
      await writeHistory(np, 'EDITADA', base, np, { restored: true });
      toast('Marcação restaurada.'); ov.close(); go(S.tab);
    } catch (e) { busy(false); toast('Erro ao restaurar: ' + e.message, true); }
  };
  if (ro) return;
  $('#ps', ov).onclick = async () => {
    const d = $('#pd', ov).value, t = $('#pt', ov).value, type = $('#py', ov).value, emp = $('#pe', ov).value;
    if (!d || !t || !emp) return toast('Preencha funcionário, data e horário.', true);
    const newTs = tsFrom(d, t);
    if (C.ehFuturo(newTs)) return toast('A data e o horário não podem estar no futuro.', true); // Q-01
    busy(true);
    try {
      if (isNew) {
        const e = S.employees.find(x => x.id === emp);
        const np = { id: uuid(), employeeId: emp, employeeName: e.name, ts: newTs, workDay: C.todayKey(newTs, S.settings.virada), type, manual: true, edited: false, deleted: false, revision: 1 };
        await S.fire.set('punches/' + np.id, punchFields(np));
        await writeHistory(np, 'CRIADA', null, np);
        toast('Marcação incluída.');
      } else {
        const cur = await S.fire.get('punches/' + p.id);
        const base = { id: p.id, employeeId: cur.employeeId, employeeName: cur.employeeName, ts: cur.timestamp, type: cur.type, suggestedType: cur.suggestedType, manual: cur.source === 'manual', revision: cur.revision || 0, deleted: !!cur.deleted };
        if (base.deleted) { busy(false); return toast('Esta marcação foi excluída enquanto você editava. Use “Restaurar marcação”.', true); }
        if (base.ts === newTs && base.type === type) { ov.close(); return; }
        const np = { ...base, ts: newTs, type, workDay: C.todayKey(newTs, S.settings.virada), edited: true, revision: base.revision + 1, deleted: false };
        await S.fire.set('punches/' + p.id, punchFields(np));
        await writeHistory(np, 'EDITADA', base, np);
        toast('Marcação corrigida.');
      }
      ov.close(); go(S.tab);
    } catch (e) { busy(false); toast('Erro ao salvar: ' + e.message, true); }
  };
  const del = $('#pdel', ov);
  if (del) del.onclick = async () => {
    if (!confirm('Excluir esta marcação? Ela fica no histórico, mas deixa de contar.')) return;
    busy(true);
    try {
      const cur = await S.fire.get('punches/' + p.id);
      const base = { id: p.id, employeeId: cur.employeeId, employeeName: cur.employeeName, ts: cur.timestamp, workDay: cur.workDay, type: cur.type, suggestedType: cur.suggestedType, manual: cur.source === 'manual', edited: !!cur.edited, revision: cur.revision || 0 };
      const np = { ...base, deleted: true, revision: base.revision + 1 };
      await S.fire.set('punches/' + p.id, punchFields(np));
      await writeHistory(np, 'EXCLUIDA', base, null);
      toast('Marcação excluída.'); ov.close(); go(S.tab);
    } catch (e) { busy(false); toast('Erro ao excluir: ' + e.message, true); }
  };
}

/* ----------------------------------------------------- ausências/feriados */
const calState = { emp: '', ym: '' };
function viewAbsences() {
  if (!calState.ym) calState.ym = nowDate().slice(0, 7);
  if (!calState.emp) calState.emp = S.employees.find(e => e.active)?.id || S.employees[0]?.id || '';
  const [y, m] = calState.ym.split('-').map(Number);
  const [from, to] = C.monthRange(calState.ym);
  const hmap = C.holidayMap([y], S.holidays);
  const abs = Object.fromEntries(S.absences.filter(a => a.employeeId === calState.emp).map(a => [a.date, a]));
  const lead = C.weekday(from);
  let cells = WD.map(d => `<div class="h">${d}</div>`).join('') + '<div class="c pad"></div>'.repeat(lead);
  for (const d of C.daysBetween(from, to)) {
    const wd = C.weekday(d), a = abs[d], h = hmap[d];
    const off = !(S.settings.jornada[wd] || []).length;
    cells += `<div class="c ${off || h ? 'off' : ''}" data-d="${d}"><span class="n">${Number(d.slice(8))}</span>
      ${h ? `<div>${esc(h)}</div>` : ''}${a ? `<div><span class="tag ${a.type === 'falta' ? 'pf' : 'pa'}">${esc(C.atestadoHoras(a) ? `Atestado ${a.from}–${a.to}` : C.ABSENCE_TYPES[a.type]?.label || a.type)}</span></div>` : ''}</div>`;
  }
  const localH = [...S.holidays].sort((a, b) => a.date.localeCompare(b.date));
  $('#main').innerHTML = `<div class="two"><div class="card"><h2>Ausências por funcionário</h2><p class="sub">Clique num dia para registrar férias, atestado, folga, falta abonada ou falta.</p>
    <div class="bar"><label>Funcionário<select id="ce">${empOptions(calState.emp)}</select></label>
    <button class="btn ghost sm" id="cp">‹</button><b style="min-width:130px;text-align:center">${MONTHS[m - 1]} de ${y}</b><button class="btn ghost sm" id="cn">›</button></div>
    <div class="cal">${cells}</div></div>
    <div class="card"><h2>Feriados locais</h2><p class="sub">Os feriados nacionais já vêm cadastrados. Inclua aqui os municipais/estaduais ou dias de recesso.</p>
    <div class="bar"><label>Data<input type="date" id="hd"></label><label class="grow">Nome<input id="hn" placeholder="Ex.: Aniversário da cidade"></label><button class="btn" id="ha">Adicionar</button></div>
    ${localH.length ? `<table class="t"><tbody>${localH.map(h => `<tr><td>${brDate(h.date)}</td><td>${esc(h.name)}</td><td style="text-align:right"><button class="btn ghost sm" data-rm="${h.id}">Remover</button></td></tr>`).join('')}</tbody></table>` : '<p class="note">Nenhum feriado local cadastrado.</p>'}
    <p class="note" style="margin-top:12px"><b>Feriados pré-carregados de ${y} (nacionais, RS e Nova Petrópolis):</b><br>${Object.entries(C.holidayMap([y])).sort().map(([d, n]) => `${brShort(d)} ${esc(n)}`).join(' · ')}</p></div></div>`;
  $('#ce').onchange = () => { calState.emp = $('#ce').value; viewAbsences(); };
  $('#cp').onclick = () => { calState.ym = C.addDays(from, -1).slice(0, 7); viewAbsences(); };
  $('#cn').onclick = () => { calState.ym = C.addDays(to, 1).slice(0, 7); viewAbsences(); };
  document.querySelectorAll('.cal .c[data-d]').forEach(c => c.onclick = () => absenceDialog(c.dataset.d, abs[c.dataset.d]));
  $('#ha').onclick = async () => {
    const d = $('#hd').value, n = $('#hn').value.trim();
    if (!d || !n) return toast('Informe data e nome.', true);
    try { await S.fire.set('holidays/' + d, { date: d, name: n, by: S.admin.name, updatedAt: new Date() }); await reloadBase(); toast('Feriado salvo.'); viewAbsences(); }
    catch (e) { toast('Erro: ' + e.message, true); }
  };
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    if (!confirm('Remover este feriado?')) return;
    try { await S.fire.remove('holidays/' + b.dataset.rm); await reloadBase(); viewAbsences(); } catch (e) { toast('Erro: ' + e.message, true); }
  });
}
function absenceDialog(date, cur) {
  const horas = C.atestadoHoras(cur);
  const ov = modal(`<h3>${esc(empName(calState.emp))}</h3><p class="note">${WDLONG[C.weekday(date)]}, ${brDate(date)}</p>
    <div class="fl">Situação<select id="at">${Object.entries(C.ABSENCE_TYPES).map(([k, v]) => `<option value="${k}" ${cur?.type === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>
    <div id="amw" class="fl">Atestado de<span><label><input type="radio" name="am" value="dias" ${horas ? '' : 'checked'}> Dias inteiros</label> <label><input type="radio" name="am" value="horas" ${horas ? 'checked' : ''}> Horas</label></span></div>
    <div id="ahw"><div class="bar"><label>Das<input type="time" id="af" value="${esc(cur?.from || '')}"></label><label>Até as<input type="time" id="ato" value="${esc(cur?.to || '')}"></label></div>
      <label class="fl"><span><input type="checkbox" id="aab" ${cur?.abona ? 'checked' : ''}> Abonar as horas (quando a lei obriga)</span></label>
      <label class="fl"><span><input type="checkbox" id="ads" ${cur?.dsr && !cur?.abona ? 'checked' : ''}> Descontar também o DSR</span></label>
      <p class="note">Sem marcar nada, as horas fora são descontadas (atestado de comparecimento). O DSR vale a jornada da semana ÷ 6. Com a opção marcada, ele é descontado no domingo da semana seguinte se a semana fechar devendo.</p></div>
    <div class="fl" id="auw">Até (para vários dias seguidos, ex.: férias)<input type="date" id="au" value="${date}" min="${date}"></div>
    <div class="fl">Observação (opcional)<input id="an" value="${esc(cur?.note || '')}"></div>
    <p class="note">Em vários dias, fins de semana e feriados são pulados. “Falta” desconta a jornada inteira do dia; as demais não descontam. Se a semana fechar devendo horas, o DSR da semana seguinte também é descontado. Se o dia tiver batidas, as batidas valem e aparece um aviso.</p>
    <div class="ac">${cur ? '<button class="btn red" id="ar" style="margin-right:auto">Remover</button>' : ''}<button class="btn ghost" id="ac">Cancelar</button><button class="btn" id="as">Salvar</button></div>`);
  $('#ac', ov).onclick = ov.close;
  const modoHoras = () => $('#at', ov).value === 'atestado' && $('input[name=am]:checked', ov)?.value === 'horas';
  const sync = () => {
    const at = $('#at', ov).value === 'atestado', h = modoHoras();
    $('#amw', ov).style.display = at ? '' : 'none';
    $('#ahw', ov).style.display = h ? '' : 'none';
    $('#auw', ov).style.display = h ? 'none' : '';
    $('#ads', ov).disabled = $('#aab', ov).checked;
    if ($('#aab', ov).checked) $('#ads', ov).checked = false;
  };
  $('#at', ov).onchange = sync; $('#aab', ov).onchange = sync;
  ov.querySelectorAll('input[name=am]').forEach(r => r.onchange = sync);
  sync();
  $('#as', ov).onclick = async () => {
    if (modoHoras()) {
      const from = $('#af', ov).value, to = $('#ato', ov).value;
      if (!from || !to) return toast('Informe a hora inicial e a final.', true);
      if (to <= from) return toast('A hora final é antes da inicial.', true);
      const abona = $('#aab', ov).checked, dsr = !abona && $('#ads', ov).checked;
      try {
        await S.fire.set(`absences/${calState.emp}_${date}`, { employeeId: calState.emp, date, type: 'atestado', mode: 'horas', from, to, abona, dsr, note: $('#an', ov).value.trim(), by: S.admin.name, updatedAt: new Date() });
        await reloadBase(); ov.close(); toast('Atestado por horas registrado.'); viewAbsences();
      } catch (e) { toast('Erro: ' + e.message, true); }
      return;
    }
    const until = $('#au', ov).value || date;
    if (until < date) return toast('A data final é anterior à inicial.', true);
    if (C.daysBetween(date, until).length > 120) return toast('Período muito longo.', true);
    const hm = C.holidayMap(new Set(C.daysBetween(date, until).map(d => Number(d.slice(0, 4)))), S.holidays);
    const days = C.daysBetween(date, until).filter(d => d === date || ((S.settings.jornada[C.weekday(d)] || []).length && !hm[d]));
    try {
      for (const d of days) await S.fire.set(`absences/${calState.emp}_${d}`, { employeeId: calState.emp, date: d, type: $('#at', ov).value, note: $('#an', ov).value.trim(), by: S.admin.name, updatedAt: new Date() });
      await reloadBase(); ov.close(); toast(`${days.length} dia(s) registrado(s).`); viewAbsences();
    } catch (e) { toast('Erro: ' + e.message, true); }
  };
  const r = $('#ar', ov);
  const removeAll = async list => {
    try {
      for (const a of list) await S.fire.remove(`absences/${a.id}`);
      await reloadBase(); ov.close(); toast(list.length > 1 ? `${list.length} dias removidos.` : 'Removido.'); viewAbsences();
    } catch (e) { await reloadBase().catch(() => {}); toast('Erro: ' + e.message, true); viewAbsences(); }
  };
  if (r) r.onclick = () => {
    // Q-15: perguntar "só este dia" ou "o período todo"
    const per = C.periodoAusencia(S.absences, calState.emp, date, S.settings, S.holidays);
    if (per.length <= 1) return removeAll([cur]);
    const first = per[0].date, last = per[per.length - 1].date;
    const q = modal(`<h3>Remover ${esc(C.ABSENCE_TYPES[cur.type]?.label || cur.type)}</h3><p class="note">${esc(empName(calState.emp))}</p>
      <p>Este lançamento faz parte de um período de <b>${per.length} dias</b>, de ${brDate(first)} a ${brDate(last)}.</p>
      <div class="ac"><button class="btn ghost" id="qx" style="margin-right:auto">Cancelar</button><button class="btn ghost" id="q1">Só este dia (${brShort(date)})</button><button class="btn red" id="qa">O período todo (${per.length} dias)</button></div>`);
    $('#qx', q).onclick = q.close;
    $('#q1', q).onclick = () => { q.close(); removeAll([cur]); };
    $('#qa', q).onclick = () => { q.close(); removeAll(per); };
  };
}

/* ------------------------------------------------------------ relatórios */
const rep = { from: '', to: '', ym: '', sel: null };
function viewReports() {
  const today = nowDate();
  if (!rep.from) { rep.from = today.slice(0, 8) + '01'; rep.to = today; rep.ym = today.slice(0, 7); }
  if (!rep.sel) rep.sel = new Set(S.employees.filter(e => e.active).map(e => e.id));
  $('#main').innerHTML = `<div class="two"><div class="card"><h2>Relatório simples</h2><p class="sub">Escolha o período e os funcionários.</p>
    <div class="bar"><label>De<input type="date" id="rf" value="${rep.from}"></label><label>Até<input type="date" id="rt" value="${rep.to}"></label></div>
    <div class="fl note">Funcionários <span><button class="btn ghost sm" id="rall">todos</button> <button class="btn ghost sm" id="rnone">nenhum</button></span></div>
    <div id="rl" style="display:grid;gap:4px;margin-bottom:12px">${S.employees.map(e => `<label><input type="checkbox" data-e="${e.id}" ${rep.sel.has(e.id) ? 'checked' : ''}> ${esc(e.name)}${e.active ? '' : ' (inativo)'}</label>`).join('')}</div>
    <button class="btn" id="rgo">Gerar relatório</button></div>
    <div class="card"><h2>Espelho de ponto mensal</h2><p class="sub">Do dia 1 ao último dia do mês, todos os funcionários em um arquivo, uma página para cada, com um resumo em R$ no início. As semanas contam no mês em que terminam. Pode ser emitido antes do mês acabar: vai até hoje e sai marcado como parcial.</p>
    <div class="bar"><label>Mês<input type="month" id="rm" value="${rep.ym}"></label></div>
    <button class="btn red" id="rem">Gerar espelho do mês</button></div></div>`;
  const sync = () => { rep.from = $('#rf').value; rep.to = $('#rt').value; rep.sel = new Set([...document.querySelectorAll('[data-e]')].filter(c => c.checked).map(c => c.dataset.e)); rep.ym = $('#rm').value; };
  $('#rall').onclick = () => { document.querySelectorAll('[data-e]').forEach(c => c.checked = true); };
  $('#rnone').onclick = () => { document.querySelectorAll('[data-e]').forEach(c => c.checked = false); };
  $('#rgo').onclick = () => {
    sync();
    if (!rep.from || !rep.to || rep.from > rep.to) return toast('Período inválido.', true);
    if (!rep.sel.size) return toast('Escolha ao menos um funcionário.', true);
    if (C.daysBetween(rep.from, rep.to).length > 400) return toast('Período muito longo (máx. 400 dias).', true);
    showReport({ title: 'Relatório de ponto', from: rep.from, to: rep.to, emps: S.employees.filter(e => rep.sel.has(e.id)), partial: false });
  };
  $('#rem').onclick = () => { sync(); if (!rep.ym) return toast('Escolha o mês.', true); mirror(rep.ym); };
}

async function mirror(ym) {
  const today = nowDate();
  const [first, last] = C.monthRange(ym);
  if (first > today) return toast('Este mês ainda não começou.', true);
  const to = last < today ? last : today;
  const partial = to < last;
  try {
    toast('Verificando os dias…');
    const punches = await loadPunches(C.inicioDados(first), to);
    // Q-06: inclui o desligado que teve marcação no mês ou cujo desligamento caiu no mês
    const emps = C.noPeriodo(S.employees, punches, S.settings, first, to);
    if (!emps.length) return toast('Nenhum funcionário para este mês.', true);
    const inc = C.incompleteList(emps, first, to, dataFor(punches), S.settings, today);
    const fa = C.faltaAutoList(emps, first, to, dataFor(punches), S.settings, today);
    const go = () => showReport({ title: 'Espelho de ponto', from: first, to, emps, partial, preloaded: punches, comValores: true });
    if (!inc.length && !fa.length) return go();
    const ov = modal(`<h3>Conferência antes do espelho</h3>
      ${inc.length ? `<h4>Pontos incompletos</h4><p class="note">Estes dias não serão contados nos totais. Ajuste agora ou siga mesmo assim (ficam destacados em vermelho).</p>
      <ul>${inc.map(i => `<li><b>${esc(i.name)}</b> está com ponto incompleto dia ${brShort(i.date)} <span class="note">(${esc(i.reason)})</span> <button class="btn ghost sm" data-aj="${i.employeeId}|${i.date}">Ajustar</button></li>`).join('')}</ul>` : ''}
      ${fa.length ? `<h4>Faltas automáticas</h4><p class="note">Dias úteis sem nenhuma batida: entram como falta (descontam a jornada e, se a semana fechar devendo, o DSR). Se houver justificativa, lance a ausência.</p>
      <ul>${fa.map(i => `<li><b>${esc(i.name)}</b> sem batidas dia ${brShort(i.date)} <button class="btn ghost sm" data-la="${i.employeeId}|${i.date}">Lançar ausência</button></li>`).join('')}</ul>` : ''}
      <div class="ac"><button class="btn ghost" id="ix">Cancelar</button><button class="btn red" id="ig">Prosseguir com o espelho</button></div>`);
    $('#ix', ov).onclick = ov.close;
    $('#ig', ov).onclick = () => { ov.close(); go(); };
    ov.querySelectorAll('[data-la]').forEach(b => b.onclick = () => {
      const [id, d] = b.dataset.la.split('|'); ov.close();
      calState.emp = id; calState.ym = d.slice(0, 7); go2('ausencias');
      absenceDialog(d, S.absences.find(a => a.employeeId === id && a.date === d));
    });
    ov.querySelectorAll('[data-aj]').forEach(b => b.onclick = () => {
      const [id, d] = b.dataset.aj.split('|'); ov.close();
      filt.emp = id; filt.from = d; filt.to = d; filt.showDel = false; go2('marcacoes');
    });
  } catch (e) { toast('Erro: ' + e.message, true); }
}
const go2 = tab => go(tab);

async function showReport({ title, from, to, emps, partial, preloaded, comValores = false }) {
  const rv = $('#reportView'); rv.classList.remove('hidden');
  rv.innerHTML = '<div class="tb"><b>Gerando…</b></div>'; rv.scrollTop = 0;
  try {
    const punches = preloaded || await loadPunches(C.inicioDados(from), to);
    const data = dataFor(punches), today = nowDate(), issuedAt = Date.now();
    const items = emps.map(emp => ({ emp, ...C.computePeriod(emp.id, from, to, data, S.settings, today) }));
    // F016 (RN-21): R$ só no espelho mensal. Se os valores não puderem ser lidos, o espelho não sai (DT-12)
    const logo = 'img/logo.png';
    if (comValores) { const lista = await lerValores(); for (const it of items) it.valores = V.dinheiro(it, lista[it.emp.id]); }
    const pages = (comValores ? V.paginaResumo({ items, from, to, issuedAt, partial, logo, title }) : '')
      + items.map(it => employeePage({ ...it, from, to, settings: S.settings, title, issuedAt, partial, logo, quadro: comValores ? V.quadroValores(it.valores) : '' })).join('');
    rv.innerHTML = `<div class="tb"><button class="btn ghost sm" id="rb" style="background:#fff">← Voltar</button><span class="sp"></span>
      <span class="note" style="color:#fff">Para salvar em PDF, escolha “Salvar como PDF” na janela de impressão.</span>
      <button class="btn sm" id="rc" style="background:#fff;color:#011235">Baixar CSV</button><button class="btn red sm" id="rp">Imprimir / PDF</button></div>${pages}`;
    $('#rb').onclick = () => { rv.classList.add('hidden'); rv.innerHTML = ''; };
    $('#rp').onclick = () => window.print();
    $('#rc').onclick = () => {
      const blob = new Blob([csvReport(items, S.settings)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `ponto_${from}_a_${to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  } catch (e) { rv.classList.add('hidden'); toast('Erro ao gerar: ' + e.message, true); }
}

/* ------------------------------------------------------------ parâmetros */
/* --------------------------------------------- valor por hora (F016, 3.2.2) */
/** Lê settings/valores: { id do funcionário: [lançamentos] }. Ainda sem documento = {}; outro erro é repassado. */
async function lerValores() {
  try { return JSON.parse((await S.fire.get('settings/valores')).json || '{}'); }
  catch (e) { if (e.status === 404) return {}; throw new Error('não foi possível ler os valores por hora (' + e.message + ')'); }
}
// F018: chave liga/desliga (settings/alerts) e sinais de vida (status/*). Sem documento = desligado.
async function cardAlertas() {
  const box = $('#al'); if (!box) return;
  const ler = async caminho => { try { return await S.fire.get(caminho); } catch (e) { if (e.status === 404) return null; throw e; } };
  try {
    const [chave, alertas, relogio] = await Promise.all(['settings/alerts', 'status/alertas', 'status/relogio'].map(ler));
    if (!box.isConnected) return;
    const ativo = chave?.ativo === true;
    box.innerHTML = `<label style="display:block;margin-bottom:10px"><input type="checkbox" id="alc" ${ativo ? 'checked' : ''}> Alertas ligados</label>
      <table class="t"><tbody>${situacaoAlertas({ ativo, alertas, relogio, now: Date.now(), settings: S.settings, holidays: S.holidays }).map(l => `<tr><td>${l.nome}</td><td>${l.vermelho ? `<b class="err">${esc(l.texto)}</b>` : esc(l.texto)}</td></tr>`).join('')}</tbody></table>
      ${alertas?.code ? `<p class="note">Versão do programa dos alertas: ${esc(alertas.code)}</p>` : ''}`;
    $('#alc').onchange = async ev => {
      const c = ev.target, novo = c.checked; c.disabled = true;
      try {
        await S.fire.set('settings/alerts', { ativo: novo, by: S.admin.name, updatedAt: new Date() });
        toast(novo ? 'Alertas ligados.' : 'Alertas desligados.');
        cardAlertas();
      } catch (e) { c.checked = !novo; c.disabled = false; toast('Erro ao salvar: ' + e.message, true); }
    };
  } catch (e) { box.innerHTML = `<p class="err">${e.status === 403 ? 'As regras novas do Firebase ainda não foram publicadas.' : 'Erro: ' + esc(e.message)}</p>`; }
}
async function cardValores() {
  const box = $('#vh'); if (!box) return;
  try {
    const todos = await lerValores(), hoje = nowDate();
    if (!box.isConnected) return;
    box.innerHTML = `<table class="t"><tbody>${S.employees.map(e => {
      const agora = V.valorEm(todos[e.id], hoje), prox = V.validos(todos[e.id]).find(v => v.desde > hoje);
      return `<tr><td>${esc(e.name)}${e.active ? '' : ' <span class="note">(desligado)</span>'}</td><td>${agora ? `<b>${V.fmtBRL(agora)}</b>` : '<span class="err">sem valor/hora</span>'}${prox ? ` <span class="note">· ${V.fmtBRL(prox.centavos)} a partir de ${brDate(prox.desde)}</span>` : ''}</td>
        <td><button class="btn ghost sm" data-vh="${e.id}">Valores</button></td></tr>`;
    }).join('')}</tbody></table>`;
    box.querySelectorAll('[data-vh]').forEach(b => b.onclick = () => valoresDialog(S.employees.find(e => e.id === b.dataset.vh), todos[b.dataset.vh] || []));
  } catch (e) { box.innerHTML = `<p class="err">Erro: ${esc(e.message)}</p>`; }
}
function valoresDialog(emp, lista, editar = null) {
  const ativos = V.validos(lista).reverse(), fora = (lista || []).filter(v => v.retiradoEm);
  const cur = editar && ativos.find(v => v.id === editar);
  const ov = modal(`<h3>Valor por hora: ${esc(emp.name)}</h3>
    ${ativos.length ? `<table class="t"><thead><tr><th>A partir de</th><th>Valor</th><th>Lançado por</th><th></th></tr></thead><tbody>${ativos.map(v => `<tr><td>${brDate(v.desde)}</td><td style="white-space:nowrap"><b>${V.fmtBRL(v.centavos)}</b></td><td class="note">${esc(v.por)}, ${brDateTime(v.em)}</td>
      <td><button class="btn ghost sm" data-ed="${esc(v.id)}">Corrigir</button> <button class="btn ghost sm" data-rt="${esc(v.id)}">Retirar</button></td></tr>`).join('')}</tbody></table>` : '<p class="note">Nenhum valor lançado.</p>'}
    <h4>${cur ? 'Corrigir o valor de ' + brDate(cur.desde) : 'Incluir valor'}</h4>
    <div class="fg"><label>A partir de<input type="date" id="vd" value="${cur ? cur.desde : ''}"></label>
    <label>Valor por hora (R$)<input id="vv" inputmode="decimal" placeholder="0,00" value="${cur ? (cur.centavos / 100).toFixed(2).replace('.', ',') : ''}"></label></div>
    <p class="note">${cur ? 'O valor antigo deixa de valer, mas continua guardado.' : 'Para um reajuste, inclua o valor novo com a data em que ele começa. Os dias anteriores continuam com o valor antigo.'}</p>
    <p id="va"></p>
    <p class="err" id="ve"></p>
    ${fora.length ? `<details class="note"><summary>Corrigidos ou retirados (${fora.length})</summary><ul>${fora.map(v => `<li>${V.fmtBRL(v.centavos)} a partir de ${brDate(v.desde)}: retirado por ${esc(v.retiradoPor)}, ${brDateTime(v.retiradoEm)}</li>`).join('')}</ul></details>` : ''}
    <div class="ac"><button class="btn ghost" id="vx">Fechar</button><button class="btn" id="vs">${cur ? 'Salvar correção' : 'Incluir'}</button></div>`);
  $('#vx', ov).onclick = ov.close;
  // E001: avisa, sem impedir, quando a data de início deixa dias do mês sem valor
  const avisa = () => {
    const desde = $('#vd', ov).value, outros = ativos.filter(v => v !== cur);
    const txt = V.avisoInicio(desde ? [...outros, { desde }] : ativos);
    $('#va', ov).innerHTML = txt ? `<b class="warn">${esc(txt)}</b>` : '';
  };
  $('#vd', ov).oninput = avisa; avisa();
  // Relê antes de gravar e aplica só esta alteração, para não apagar o que outro gestor acabou de lançar (DT-08)
  const grava = async muda => {
    const bt = ov.querySelectorAll('button'); bt.forEach(b => { b.disabled = true; });
    try {
      const todos = await lerValores();
      const nova = muda(todos[emp.id] || []);
      todos[emp.id] = nova;
      await S.fire.set('settings/valores', { json: JSON.stringify(todos), by: S.admin.name, updatedAt: new Date() });
      ov.close(); toast('Valor por hora salvo.'); cardValores(); valoresDialog(emp, nova);
    } catch (e) { $('#ve', ov).textContent = e.message; bt.forEach(b => { b.disabled = false; }); }
  };
  const quem = () => ({ por: S.admin.name, em: Date.now() });
  $('#vs', ov).onclick = () => {
    let novo;
    try { novo = { id: uuid(), desde: $('#vd', ov).value, centavos: V.lerValor($('#vv', ov).value), ...quem() }; }
    catch (e) { $('#ve', ov).textContent = e.message; return; }
    grava(l => cur ? V.corrigirValor(l, cur.id, novo) : V.incluirValor(l, novo));
  };
  ov.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { ov.close(); valoresDialog(emp, lista, b.dataset.ed); });
  ov.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => {
    if (b.dataset.ok) return grava(l => V.retirarValor(l, b.dataset.rt, quem()));
    b.dataset.ok = '1'; b.textContent = 'Confirmar retirada'; b.classList.replace('ghost', 'red');
  });
}

function viewParams() {
  const s = S.settings;
  const jr = [1, 2, 3, 4, 5, 6, 0].map(wd => {
    const b = s.jornada[wd] || [];
    const v = (i, k) => b[i]?.[k] || '';
    return `<div class="jr" data-wd="${wd}"><span class="d"><label><input type="checkbox" class="jw" ${b.length ? 'checked' : ''}> ${WDLONG[wd]}</label></span>
      <input type="time" class="j" data-i="0" data-k="0" value="${v(0, 0)}"><input type="time" class="j" data-i="0" data-k="1" value="${v(0, 1)}">
      <input type="time" class="j" data-i="1" data-k="0" value="${v(1, 0)}"><input type="time" class="j" data-i="1" data-k="1" value="${v(1, 1)}"></div>`;
  }).join('');
  $('#main').innerHTML = `<div class="card"><h2>Jornada (igual para todos)</h2><p class="sub">Marque os dias de trabalho. Dias desmarcados (fim de semana) contam tudo como hora extra. Segundo período em branco = jornada contínua.</p>
    <div class="jr note"><span></span><span>Entrada</span><span>Saída</span><span>Entrada</span><span>Saída</span></div>${jr}</div>
    <div class="card"><h2>Tolerâncias e arredondamento</h2><p class="sub">As tolerâncias valem por dia. Depois, as horas são acertadas por semana, de segunda a domingo: só o que sobra vira extra ou desconto. Nada passa de uma semana para outra.</p><div class="fg">
    <label>Tolerância de atraso por marcação (min)<input type="number" min="0" id="pa" value="${s.tolAtrasoMarca}"></label>
    <label>Tolerância de atraso por dia (min): abaixo disso não desconta<input type="number" min="0" id="pd" value="${s.tolAtrasoDia}"></label>
    <label>Tolerância para começar a contar hora extra (min)<input type="number" min="0" id="pe" value="${s.tolExtraDia}"></label>
    <label>Arredondar extras/descontos do dia<select id="rp"><option value="0">Não arredondar</option>${[5, 10, 15, 30].map(n => `<option value="${n}" ${s.arredondamento.passo === n ? 'selected' : ''}>A cada ${n} min</option>`).join('')}</select></label>
    <label>Modo do arredondamento<select id="rm">${[['nearest', 'Para o mais próximo'], ['down', 'Para baixo'], ['up', 'Para cima']].map(([k, n]) => `<option value="${k}" ${s.arredondamento.modo === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div></div>
    <div class="card"><h2>Adicional legal de hora extra</h2><p class="sub">Desativado por padrão. Quando ativo, o relatório mostra também as extras equivalentes com adicional.</p>
    <label style="display:block;margin-bottom:10px"><input type="checkbox" id="ad" ${s.adicional.ativo ? 'checked' : ''}> Ativar adicional</label><div class="fg">
    <label>Dia útil (%)<input type="number" min="0" id="a1" value="${s.adicional.diaUtil}"></label>
    <label>Sábado (%)<input type="number" min="0" id="a2" value="${s.adicional.sabado}"></label>
    <label>Domingo e feriado (%)<input type="number" min="0" id="a3" value="${s.adicional.domingoFeriado}"></label></div></div>
    <div class="card"><h2>Falta automática</h2><p class="sub">Dia útil que já passou, sem nenhuma batida e sem ausência lançada, vira “Falta (automática)”: desconta a jornada e, se a semana fechar devendo, o DSR. Para desfazer, lance atestado, folga ou abono em “Ausências”. Em branco = desligada.</p>
    <div class="fg"><label>Falta automática a partir de<input type="date" id="fa" value="${esc(s.faltaAutoDesde || '')}"></label></div>
    <p class="note">Data de admissão (opcional): antes dela, o funcionário não ganha falta automática. Fica guardada só no painel.</p>
    <div class="fg">${S.employees.filter(e => e.active).map(e => `<label>${esc(e.name)}<input type="date" class="adm" data-e="${e.id}" value="${esc(s.admissao?.[e.id] || '')}"></label>`).join('')}</div>
    <p class="note">Reativado no relógio: os dias sem batida entre o desligamento e a reativação ficam em branco no espelho.</p>
    ${S.employees.some(e => !e.active) ? `<p class="note">Data do desligamento (último dia do vínculo) de quem foi desligado no relógio: até essa data vale a falta automática; depois dela os dias ficam em branco no espelho. Sem a data, todos os dias sem batida ficam em branco.</p>
    <div class="fg">${S.employees.filter(e => !e.active).map(e => `<label>${esc(e.name)} (desligado)<input type="date" class="dsl" data-e="${e.id}" value="${esc(s.desligamento?.[e.id] || '')}"></label>`).join('')}</div>` : ''}</div>
    <div class="card"><h2>Valor por hora</h2><p class="sub">Usado só no espelho mensal do painel, para mostrar os valores em R$. Só os gestores veem; o relógio não recebe estes valores. Cada alteração é salva na hora, sem precisar de “Salvar parâmetros”.</p><div id="vh">Carregando…</div></div>
    <div class="card"><h2>Termo LGPD</h2><p class="sub">Dia em que cada funcionário assinou o termo de consentimento. É registrado no relógio: no cadastro, na reativação ou em Funcionários → nome → “Data do termo LGPD”.</p>
    <table class="t"><tbody>${S.employees.map(e => `<tr><td>${esc(e.name)}${e.active ? '' : ' <span class="note">(desligado)</span>'}</td><td>${e.termoEm ? 'assinado em ' + brDate(e.termoEm) : '<span class="note">sem data</span>'}${e.reativadoEm ? ` <span class="note">· reativado em ${brDate(e.reativadoEm)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>Alertas no celular</h2><p class="sub">Avisos às 9h e às 14:30 nos dias de expediente, só quando houver algo, e quando o relógio ficar mais de 30 minutos sem contato. A chave é salva na hora, sem precisar de “Salvar parâmetros”.</p><div id="al">Carregando…</div></div>
    <div class="card"><h2>Modo de testes</h2><p class="sub">Enquanto ligado, aparece o botão “Reportar problema” no painel e na área do administrador do relógio (o relógio recebe em até 1 minuto). Desligue quando o sistema entrar em uso real.</p>
    <label style="display:block;margin-bottom:10px"><input type="checkbox" id="tm" ${S.testMode ? 'checked' : ''}> Modo de testes ligado</label><div class="fg">
    <label>WhatsApp para receber os problemas (com DDD)<input id="wz" inputmode="tel" placeholder="(54) 99999-9999" value="${esc(S.whatsapp)}"></label></div>
    <p class="note">O número fica guardado só na nuvem, visível apenas para os gestores.</p>
    ${L.textoRegistro(S.limpeza) ? `<p><b>${esc(L.textoRegistro(S.limpeza))}</b></p>` : ''}</div>
    <button class="btn" id="sv">Salvar parâmetros</button> <span class="note">Vale para todos os relatórios, inclusive de meses passados.</span>`;
  cardValores();
  cardAlertas();
  $('#sv').onclick = async () => {
    const jornada = {};
    document.querySelectorAll('.jr[data-wd]').forEach(row => {
      const blocks = [];
      if (row.querySelector('.jw').checked) for (const i of [0, 1]) {
        const a = row.querySelector(`.j[data-i="${i}"][data-k="0"]`).value, b = row.querySelector(`.j[data-i="${i}"][data-k="1"]`).value;
        if (a && b) blocks.push([a, b]);
      }
      jornada[row.dataset.wd] = blocks;
    });
    for (const bl of Object.values(jornada)) for (const [a, b] of bl) if (C.hm(b) <= C.hm(a)) return toast('Há horário de saída antes da entrada.', true);
    const num = id => Math.max(0, Number($('#' + id).value) || 0);
    const ns = {
      jornada, tolAtrasoMarca: num('pa'), tolAtrasoDia: num('pd'), tolExtraDia: num('pe'),
      arredondamento: { passo: Number($('#rp').value), modo: $('#rm').value },
      adicional: { ativo: $('#ad').checked, diaUtil: num('a1'), sabado: num('a2'), domingoFeriado: num('a3') }, virada: s.virada,
      faltaAutoDesde: $('#fa').value || '',
      // admissão: mantém a de quem não aparece na tela (desligado) e grava o que foi digitado
      admissao: { ...Object.fromEntries(Object.entries(s.admissao || {}).filter(([id]) => !document.querySelector(`.adm[data-e="${id}"]`))),
        ...Object.fromEntries([...document.querySelectorAll('.adm')].filter(i => i.value).map(i => [i.dataset.e, i.value])) },
      // desligamento: mantém o de quem não aparece na tela (ex.: reativado) e grava o que foi digitado
      desligamento: { ...Object.fromEntries(Object.entries(s.desligamento || {}).filter(([id]) => !document.querySelector(`.dsl[data-e="${id}"]`))),
        ...Object.fromEntries([...document.querySelectorAll('.dsl')].filter(i => i.value).map(i => [i.dataset.e, i.value])) },
    };
    const wz = $('#wz').value.trim(), whatsapp = numeroWhatsApp(wz), testMode = $('#tm').checked;
    if (wz && !whatsapp) return toast('WhatsApp inválido. Use DDD e número, ex.: (54) 99999-9999.', true);
    const salvar = async () => { try {
      await S.fire.set('settings/main', { json: JSON.stringify(ns), whatsapp, by: S.admin.name, updatedAt: new Date() });
      await S.fire.set('settings/clock', { testMode, by: S.admin.name, updatedAt: new Date() });
      await gravaCopiaCalc(ns);
      const changed = testMode !== S.testMode;
      S.settings = C.mergeSettings(ns); S.whatsapp = whatsapp; S.testMode = testMode; toast('Parâmetros salvos.');
      if (changed) shell();
    } catch (e) { toast('Erro ao salvar: ' + e.message, true); } };
    // F020 (RN-01): desligar o Modo de testes pergunta se é para apagar os dados de teste
    if (S.testMode && !testMode) return perguntaLimpeza({ ns, whatsapp, salvar });
    await salvar();
  };
}

/* ------------------------------------ apagar os dados de teste (F020) */
async function perguntaLimpeza({ ns, whatsapp, salvar }) {
  const bt = $('#sv'); bt.disabled = true;
  let motivo = '';
  try {
    S.limpeza = await L.lerOrdem(S.fire);
    if (!L.disponivel(S.limpeza, Date.now())) return await salvar();
  } catch (e) { motivo = e.status === 403 ? L.MENSAGENS.regras : 'Não foi possível conferir a limpeza agora: ' + e.message; } finally { bt.disabled = false; }
  const ov = modal(`<h3>Desligar o Modo de testes</h3>
    <p>O que fazer com os funcionários, as marcações e tudo o que foi cadastrado nos testes?</p>
    <div style="display:grid;gap:8px"><button class="btn red" id="la" ${motivo ? 'disabled' : ''}>Apagar os dados de teste e começar o uso real</button>
    ${motivo ? `<p class="err" style="margin:0">${esc(motivo)}</p>` : '<p class="note" style="margin:0">Você ainda vai conferir tudo antes de apagar. Só pode ser feito uma vez, até 03/01/2027.</p>'}
    <button class="btn" id="ls">Só desligar</button><button class="btn ghost" id="lc">Cancelar</button></div>`);
  $('#lc', ov).onclick = () => { ov.close(); $('#tm').checked = true; };
  $('#ls', ov).onclick = () => { ov.close(); salvar(); };
  $('#la', ov).onclick = () => { ov.close(); limpezaConferir({ ns, whatsapp }); };
}
/** Conferência antes de apagar: tablet, quantidades, data de início, cópia de segurança e a palavra APAGAR. */
function limpezaConferir({ ns, whatsapp }) {
  const ov = modal(`<h3>Apagar os dados de teste</h3>
    <p class="err" style="font-size:14px;margin:0 0 8px"><b>Não há como desfazer.</b> Os dados saem da nuvem e do tablet.</p>
    <h4>1. Tablet</h4><p id="lt">Conferindo…</p><button class="btn ghost sm" id="ltr">Conferir de novo</button>
    <p class="note">O aplicativo do ponto precisa estar desinstalado do celular Moto G04s. Feche também as outras janelas do painel.</p>
    <h4>2. O que vai sair</h4><div id="lq">Contando…</div>
    <p class="note">Ficam: jornada e demais Parâmetros, feriados locais, WhatsApp, alertas, acessos e “Problemas do relógio”.</p>
    <h4>3. Início do uso real</h4><div class="fl">“Falta automática a partir de” passa a ser esta data<input type="date" id="li" value="${L.INICIO_PADRAO}"></div>
    <h4>4. Cópia de segurança</h4><button class="btn sm" id="lb" disabled>Baixar cópia de segurança</button>
    <p class="note" id="lbn">Arquivo com tudo o que vai sair, menos os códigos do rosto. Só para consulta: não dá para trazer os dados de volta.</p>
    <label><input type="checkbox" id="lo" disabled> Abri o arquivo e ele está certo</label>
    <h4>5. Confirmação</h4><div class="fl">Digite ${L.PALAVRA} para liberar o botão<input id="lp" autocomplete="off" spellcheck="false"></div>
    <p class="err" id="le"></p>
    <div class="ac"><button class="btn ghost" id="lx">Cancelar</button><button class="btn red" id="lg" disabled>Apagar os dados de teste</button></div>`);
  let tablet = null, contagens = null, copia = false, ocupado = false;
  const erro = t => { $('#le', ov).textContent = t; };
  const libera = () => {
    $('#lb', ov).disabled = ocupado || !contagens;
    $('#lo', ov).disabled = ocupado || !copia;
    for (const id of ['#lx', '#ltr', '#li', '#lp']) $(id, ov).disabled = ocupado;
    $('#lg', ov).disabled = ocupado || !(tablet?.ok && copia && $('#lo', ov).checked && L.dataValida($('#li', ov).value) && L.palavraCerta($('#lp', ov).value));
  };
  const confereTablet = async () => {
    try { tablet = L.tabletPronto(await L.lerTablet(S.fire), Date.now()); } catch (e) { tablet = { ok: false, motivo: 'Não foi possível conferir o tablet: ' + e.message }; }
    $('#lt', ov).innerHTML = `<span class="tag ${tablet.ok ? 'ok' : 'bad'}">${tablet.ok ? 'pronto' : 'falta'}</span> ${esc(tablet.motivo)}`;
    libera(); return tablet.ok;
  };
  const conta = async () => {
    copia = false; contagens = null; $('#lo', ov).checked = false;
    try {
      contagens = await L.contar(S.fire);
      $('#lq', ov).innerHTML = `<table class="t"><tbody>${L.COLECOES.map(c => `<tr><td>${c.nome}</td><td><b>${contagens[c.chave]}</b></td></tr>`).join('')}<tr><td>Funcionários com valor por hora</td><td><b>${contagens.valores}</b></td></tr></tbody></table>`;
    } catch (e) { $('#lq', ov).innerHTML = `<p class="err">Não foi possível contar: ${esc(e.message)}. Feche e tente de novo.</p>`; }
    libera();
  };
  $('#lx', ov).onclick = () => { ov.close(); const c = $('#tm'); if (c) c.checked = true; };
  $('#ltr', ov).onclick = () => { $('#lt', ov).textContent = 'Conferindo…'; confereTablet(); };
  for (const id of ['#lo', '#li', '#lp']) $(id, ov).oninput = libera;
  $('#lb', ov).onclick = async () => {
    ocupado = true; copia = false; $('#lo', ov).checked = false; erro(''); libera();
    try {
      const c = await L.gerarCopia(S.fire, { por: S.admin.name, now: Date.now(), settings: S.settings, contagens });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c.html], { type: 'text/html;charset=utf-8' }));
      a.download = c.nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      copia = true; $('#lbn', ov).textContent = `Arquivo baixado: ${c.nome}. Abra e veja se as tabelas têm os seus testes.`;
    } catch (e) { erro('A cópia não foi gerada e nada foi apagado: ' + e.message); await conta(); }
    ocupado = false; libera();
  };
  $('#lg', ov).onclick = async () => {
    ocupado = true; erro(''); libera();
    try {
      if (!await confereTablet()) { erro('Nada foi apagado. ' + tablet.motivo); return; }
      if (!L.mesmasContagens(await L.contar(S.fire), contagens)) {
        await conta(); erro('Nada foi apagado. As quantidades mudaram depois da cópia: baixe a cópia de novo.'); return;
      }
      S.limpeza = await L.iniciar(S.fire, { id: uuid(), por: S.admin.name, inicio: $('#li', ov).value, settings: ns, whatsapp, contagens, now: Date.now() });
      ov.close(); limpezaAndamento();
    } catch (e) { erro(e.codigo ? e.message : 'Não foi possível começar: ' + e.message + '. Nada foi apagado.'); } finally { ocupado = false; libera(); }
  };
  libera(); confereTablet(); conta();
}
/** Andamento, do começo ou retomado de onde parou. Ao concluir, o painel recarrega vazio. */
async function limpezaAndamento() {
  const ov = modal('<h3>Apagando os dados de teste</h3><div id="lm"></div><div class="ac" id="lf"></div>');
  const feito = {}; let etapa = 'nuvem', fechado = false;
  const linha = (ok, atual, t) => `<li>${ok ? '✓' : atual ? '…' : '○'} ${t}</li>`;
  const mostra = () => {
    $('#lm', ov).innerHTML = `<ul style="list-style:none;padding:0">${linha(etapa !== 'nuvem', true, 'Apagar da nuvem' + (Object.keys(feito).length ? `: ${Object.entries(feito).map(([n, q]) => `${esc(n)} ${q}`).join(', ')}` : ''))}
      ${linha(etapa === 'conferencia', etapa === 'tablet', 'Apagar do tablet')}${linha(false, etapa === 'conferencia', 'Conferir e concluir')}</ul>
      ${etapa === 'tablet' ? '<p><b>Falta o tablet.</b> Ele costuma responder em até 2 minutos. Se demorar, confira o Wi-Fi dele e toque em ⚙ → Nuvem (sincronização) → Sincronizar agora.</p>' : ''}
      <p class="note">Não cadastre ninguém até terminar. Se esta janela fechar, abra o painel de novo e toque em “Continuar”.</p>`;
    $('#lf', ov).innerHTML = etapa === 'tablet' ? '<button class="btn ghost" id="lz">Fechar e continuar depois</button>' : '';
    if (etapa === 'tablet') $('#lz', ov).onclick = () => { fechado = true; ov.close(); recarrega(); };
  };
  const recarrega = () => location.reload();
  mostra();
  try {
    S.limpeza = await L.continuar(S.fire, { avisar: a => { etapa = a.etapa; if (a.nome) feito[a.nome] = a.apagados; mostra(); }, parar: () => fechado });
    if (fechado) return;
    $('.md', ov).innerHTML = `<h3>Limpeza concluída</h3><p>${esc(L.textoRegistro(S.limpeza))}</p>
      <p>O sistema está vazio e pronto para o uso real a partir de <b>${brDate(S.limpeza.inicioUsoReal)}</b>. Até lá, não cadastre ninguém nem bata ponto de teste.</p>
      <div class="ac"><button class="btn" id="lr">Abrir o painel</button></div>`;
    $('#lr', ov).onclick = recarrega;
  } catch (e) {
    if (fechado) return;
    $('.md', ov).innerHTML = `<h3>Limpeza não terminada</h3><p class="err" style="font-size:14px">A limpeza parou: ${esc(e instanceof TypeError ? 'a internet falhou.' : e.message)}</p>
      <p>Confira a internet e toque em “Continuar”: só o que falta será apagado. Até lá, não cadastre ninguém.</p>
      <div class="ac"><button class="btn ghost" id="lz">Fechar</button><button class="btn red" id="lk">Continuar</button></div>`;
    $('#lz', ov).onclick = recarrega;
    $('#lk', ov).onclick = () => { ov.close(); limpezaAndamento(); };
  }
}

/* ------------------------------------------------------------- histórico */
async function viewHistory() {
  $('#main').innerHTML = '<div class="card"><h2>Histórico de alterações</h2><p class="sub">Últimas 150 inclusões, correções, exclusões e restaurações de marcações (no painel e no relógio).</p><div id="hl">Carregando…</div></div>';
  try {
    const h = await S.fire.query('punchHistory', [], 'changedAt', { desc: true, limit: 150 });
    const t = ts => ts ? C.fmtClock(C.localParts(ts).minutes) : '';
    const dt = ts => ts ? brShort(C.localParts(ts).date) : '';
    $('#hl').innerHTML = h.length ? `<table class="t"><thead><tr><th>Quando</th><th>Quem</th><th>Funcionário</th><th>O que</th><th>Detalhe</th></tr></thead><tbody>${h.map(x => `<tr><td>${brDateTime(x.changedAt)}</td><td>${esc(x.author || 'Relógio')}</td><td>${esc(x.employeeName)}</td>
      <td>${esc(histLabel(x, true))}</td>
      <td>${x.oldTimestamp ? `${dt(x.oldTimestamp)} ${t(x.oldTimestamp)}` : ''}${x.oldTimestamp && x.newTimestamp ? ' → ' : ''}${x.newTimestamp ? `${dt(x.newTimestamp)} ${t(x.newTimestamp)}` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Nada registrado ainda.</p>';
  } catch (e) { $('#hl').innerHTML = `<p class="err">Erro: ${esc(e.message)}</p>`; }
}

/* ----------------------------------------------------------------- início */
(async function init() {
  if (apiKey) {
    S.fire = new Fire(apiKey, cfg.projectId);
    if (await S.fire.resume()) return boot();
  }
  loginView();
})();
