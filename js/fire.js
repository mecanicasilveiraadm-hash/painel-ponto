// Acesso ao Firebase (Authentication + Firestore) pela API REST, direto do navegador.
const LS = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};
export { LS };

export function toFs(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  return { mapValue: { fields: fieldsToFs(v) } };
}
export function fieldsToFs(o) {
  const f = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) f[k] = toFs(v);
  return f;
}
export function fromFs(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  if ('mapValue' in v) return fieldsFromFs(v.mapValue.fields || {});
  return null;
}
export function fieldsFromFs(f) {
  const o = {};
  for (const [k, v] of Object.entries(f)) o[k] = fromFs(v);
  return o;
}
const docOut = d => ({ id: d.name.split('/').pop(), ...fieldsFromFs(d.fields || {}) });

export class Fire {
  constructor(apiKey, projectId) {
    this.apiKey = apiKey; this.projectId = projectId;
    this.idToken = ''; this.expiresAt = 0; this.refreshToken = LS.get('ponto.refresh') || '';
    this.uid = ''; this.email = '';
  }
  get base() { return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents`; }

  async signIn(email, password) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(this.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!r.ok) {
      const m = j.error?.message || '';
      if (m.includes('INVALID_LOGIN') || m.includes('INVALID_PASSWORD') || m.includes('EMAIL_NOT_FOUND')) throw new Error('E-mail ou senha incorretos.');
      if (m.includes('TOO_MANY')) throw new Error('Muitas tentativas. Aguarde alguns minutos.');
      if (m.includes('API key')) throw new Error('Chave de API inválida.');
      throw new Error('Não foi possível entrar: ' + (m || r.status));
    }
    this.#store(j.idToken, j.refreshToken, j.expiresIn, j.localId, j.email);
  }
  #store(idToken, refresh, expiresIn, uid, email) {
    this.idToken = idToken; this.refreshToken = refresh;
    this.expiresAt = Date.now() + Number(expiresIn) * 1000;
    if (uid) this.uid = uid; if (email) this.email = email;
    LS.set('ponto.refresh', refresh);
  }
  async resume() {
    if (!this.refreshToken) return false;
    try { await this.token(true); return true; } catch { return false; }
  }
  async token(force = false) {
    if (!force && this.idToken && Date.now() < this.expiresAt - 60000) return this.idToken;
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(this.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(this.refreshToken)}`,
    });
    const j = await r.json();
    if (!r.ok) throw new Error('Sessão expirada');
    this.#store(j.id_token, j.refresh_token, j.expires_in, j.user_id, null);
    if (!this.email) await this.lookup();
    return this.idToken;
  }
  async lookup() {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(this.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: this.idToken }),
    });
    const j = await r.json();
    this.email = j.users?.[0]?.email || ''; this.uid = j.users?.[0]?.localId || this.uid;
  }
  signOut() { LS.del('ponto.refresh'); this.idToken = ''; this.refreshToken = ''; }

  async #req(method, url, body) {
    const t = await this.token();
    const r = await fetch(url, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let j = {}; try { j = text ? JSON.parse(text) : {}; } catch {}
    if (!r.ok) { const e = new Error(j.error?.message || `Erro ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  async get(path) { return docOut(await this.#req('GET', `${this.base}/${path}`)); }
  /** campos: traz só esses (os demais nem saem da nuvem). Sem campos = documento inteiro. */
  async list(collection, campos = []) {
    const out = [], mask = campos.map(c => '&mask.fieldPaths=' + encodeURIComponent(c)).join(''); let page = '';
    do {
      const j = await this.#req('GET', `${this.base}/${collection}?pageSize=300${mask}${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
      (j.documents || []).forEach(d => out.push(docOut(d)));
      page = j.nextPageToken || '';
    } while (page);
    return out;
  }
  /** where: lista de [campo, operador, valor]. Operadores: >=, <=, ==, > */
  async query(collection, where = [], orderBy = null, opts = {}) {
    const ops = { '>=': 'GREATER_THAN_OR_EQUAL', '<=': 'LESS_THAN_OR_EQUAL', '==': 'EQUAL', '>': 'GREATER_THAN' };
    const filters = where.map(([f, op, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: ops[op], value: toFs(v) } }));
    const sq = { from: [{ collectionId: collection }] };
    if (filters.length) sq.where = filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } };
    if (orderBy) sq.orderBy = [{ field: { fieldPath: orderBy }, direction: opts.desc ? 'DESCENDING' : 'ASCENDING' }];
    if (opts.limit) sq.limit = opts.limit;
    const j = await this.#req('POST', `${this.base}:runQuery`, { structuredQuery: sq });
    return j.filter(x => x.document).map(x => docOut(x.document));
  }
  async create(collection, id, data) {
    return this.#req('POST', `${this.base}/${collection}?documentId=${encodeURIComponent(id)}`, { fields: fieldsToFs(data) });
  }
  /** Grava (cria ou substitui) o documento inteiro. */
  async set(path, data) { return this.#req('PATCH', `${this.base}/${path}`, { fields: fieldsToFs(data) }); }
  /** Altera só os campos informados (updateMask), sem tocar nos demais. */
  async patch(path, data) {
    const mask = Object.keys(data).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
    return this.#req('PATCH', `${this.base}/${path}?${mask}`, { fields: fieldsToFs(data) });
  }
  /** Só os identificadores de até `limit` documentos, sem baixar o conteúdo (F020). */
  async ids(collection, limit) {
    const j = await this.#req('POST', `${this.base}:runQuery`, { structuredQuery: { from: [{ collectionId: collection }], select: { fields: [{ fieldPath: '__name__' }] }, limit } });
    return j.filter(x => x.document).map(x => x.document.name.split('/').pop());
  }
  /**
   * Gravação única: ou tudo vale, ou nada muda (F020).
   * escritas: { set: caminho, data, novo } (novo = só se ainda não existir) ou { del: caminho }.
   */
  async commit(escritas) {
    const raiz = this.base.slice(this.base.indexOf('/v1/') + 4);
    return this.#req('POST', `${this.base}:commit`, { writes: escritas.map(w => w.del
      ? { delete: `${raiz}/${w.del}` }
      : { update: { name: `${raiz}/${w.set}`, fields: fieldsToFs(w.data) }, ...(w.novo && { currentDocument: { exists: false } }) }) });
  }
  async remove(path) { return this.#req('DELETE', `${this.base}/${path}`); }
}
