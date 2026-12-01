const BD_SUBRAYADOS = 'mylaiberry-subrayados-1';
const BD_APARTADOS = 'mylaiberry-subrayados-apartados-1';
const ALMACEN = 'obras';
const PREFIJO_APARTADO = 'mylaiberry:migracion:apartado:';
const TOPE_ABRIR_MS = 15000;

const CON_TOPE = `(nombre, ok0, mal0) => {
  let hecho = false;
  const t = setTimeout(() => fin(mal0, new Error('Tiempo agotado abriendo ' + nombre)), ${TOPE_ABRIR_MS});
  const fin = (f, v) => { if (hecho) return false; hecho = true; clearTimeout(t); f(v); return true; };
  return { ok: (db) => { if (!fin(ok0, db) && db) db.close(); }, mal: (e) => fin(mal0, e) };
}`;

const ABRIR_SI_EXISTE = `(nombre) => new Promise((ok0, mal0) => {
  const { ok, mal } = (${CON_TOPE})(nombre, ok0, mal0);
  const r = indexedDB.open(nombre);
  let noExistia = false;
  r.onblocked = () => mal(new Error('Base bloqueada por otra conexión: ' + nombre));
  r.onupgradeneeded = () => { noExistia = true; r.transaction.abort(); };
  r.onsuccess = () => ok(r.result);
  r.onerror = (ev) => { if (noExistia) { ev.preventDefault?.(); ok(null); } else mal(r.error); };
})`;

const ABRIR_CREANDO = `(nombre) => new Promise((ok0, mal0) => {
  const { ok, mal } = (${CON_TOPE})(nombre, ok0, mal0);
  const r = indexedDB.open(nombre, 1);
  r.onblocked = () => mal(new Error('Base bloqueada por otra conexión: ' + nombre));
  r.onupgradeneeded = () => {
    if (!r.result.objectStoreNames.contains(${JSON.stringify(ALMACEN)})) r.result.createObjectStore(${JSON.stringify(ALMACEN)});
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => mal(r.error);
})`;

const TRANSACCION = `(db, modo, fn) => new Promise((ok, mal) => {
  const tx = db.transaction(${JSON.stringify(ALMACEN)}, modo);
  fn(tx.objectStore(${JSON.stringify(ALMACEN)}));
  tx.oncomplete = ok;
  tx.onerror = () => mal(tx.error);
  tx.onabort = () => mal(tx.error);
})`;

const MEZCLAR = `(viejo, nuevo) => {
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const clave = (x) => !x || typeof x !== 'object' ? JSON.stringify(x)
    : x.operacionId != null ? String(x.aparatoId ?? '') + '|' + String(x.operacionId)
    : String(x.sessionId ?? x.id ?? JSON.stringify(x));
  const revision = (x) => Number(x && x.revision) || 0;
  const unir = (a, b) => {
    const porClave = new Map((a || []).map((x) => [clave(x), x]));
    const extra = [];
    let distinto = false;
    for (const x of b || []) {
      const k = clave(x);
      if (!porClave.has(k)) { porClave.set(k, x); extra.push(x); } else if (!igual(porClave.get(k), x)) distinto = true;
    }
    return { lista: [...(a || []), ...extra], distinto };
  };
  if (Array.isArray(viejo) && Array.isArray(nuevo)) {
    const u = unir(viejo, nuevo);
    return { valor: u.lista, apartar: u.distinto };
  }
  const objeto = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
  const subrayados = (x) => objeto(x) && Array.isArray(x.pendientes) && objeto(x.items);
  if (subrayados(viejo) && subrayados(nuevo)) {
    const conPendiente = (x) => new Set(x.pendientes.map((p) => p && p.anotacionId));
    const pv = conPendiente(viejo), pn = conPendiente(nuevo);
    const items = new Map(Object.entries(viejo.items));
    for (const [id, b] of Object.entries(nuevo.items)) {
      const a = items.get(id);
      if (a === undefined || (!pv.has(id) && (pn.has(id) || revision(b) > revision(a)))) items.set(id, b);
    }
    const conflictos = new Map(Object.entries(objeto(nuevo.conflictos) ? nuevo.conflictos : {}));
    for (const [id, c] of Object.entries(objeto(viejo.conflictos) ? viejo.conflictos : {})) {
      const n = conflictos.get(id);
      if (!objeto(n) || !objeto(c)) { conflictos.set(id, c); continue; }
      const ya = new Set([c.op, ...(c.cadena || [])].filter(Boolean).map(clave));
      const detras = [n.op, ...(n.cadena || [])].filter((o) => o && !ya.has(clave(o)))
        .map((o) => (o.accion === 'crear' ? { ...o, accion: 'editar' } : o));
      conflictos.set(id, { ...c, actual: revision(n.actual) > revision(c.actual) ? n.actual : c.actual,
        cadena: [...(c.cadena || []), ...detras] });
    }
    const cursor = Math.min(Number(viejo.cursor) || 0, Number(nuevo.cursor) || 0);
    return { valor: { ...nuevo, ...viejo, items: Object.fromEntries(items), cursor,
      pendientes: unir(viejo.pendientes, nuevo.pendientes).lista,
      conflictos: Object.fromEntries(conflictos) }, apartar: true };
  }
  return { valor: viejo, apartar: true };
}`;

const GUION_LEER = `(async () => {
  if (!globalThis.indexedDB) throw new Error('Sin IndexedDB en el origen local: no se puede saber si hay subrayados.');
  const abrirSiExiste = ${ABRIR_SI_EXISTE};
  const transaccion = ${TRANSACCION};
  const ls = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k !== null) ls[k] = localStorage.getItem(k);
  }
  let lista = null;
  if (typeof indexedDB.databases === 'function') {
    try { lista = await indexedDB.databases(); } catch { lista = null; }
  }
  const subrayados = [];
  const db = lista && !lista.some(d => d.name === ${JSON.stringify(BD_SUBRAYADOS)}) ? null : await abrirSiExiste(${JSON.stringify(BD_SUBRAYADOS)});
  if (db) {
    try {
      if (db.objectStoreNames.contains(${JSON.stringify(ALMACEN)})) {
        await transaccion(db, 'readonly', (almacen) => {
          const cur = almacen.openCursor();
          cur.onsuccess = () => { const c = cur.result; if (c) { subrayados.push([c.key, c.value]); c.continue(); } };
        });
      }
    } finally { db.close(); }
  }
  return { ls, subrayados, comoSeSupo: lista ? 'databases' : 'abriendo' };
})()`;

const ESCRIBIR_LS = `(ls, viejoGana, fecha, mezclar) => {
  let copiadas = 0, apartadas = 0;
  const leer = (t) => { try { return { ok: true, v: JSON.parse(t) }; } catch { return { ok: false }; } };
  for (const [k, v] of Object.entries(ls || {})) {
    const actual = localStorage.getItem(k);
    if (actual === v) continue;
    if (actual === null) { localStorage.setItem(k, v); copiadas++; continue; }
    if (!viejoGana) continue;
    const a = leer(v), b = leer(actual);
    const m = a.ok && b.ok ? mezclar(a.v, b.v) : { valor: a.v, apartar: true };
    const texto = m.valor === a.v ? v : JSON.stringify(m.valor);
    if (texto === actual) continue; // Echo R8 P2-2: ya reconciliado (un intento anterior): ni se reescribe ni se aparta otra vez
    if (m.apartar) { localStorage.setItem(${JSON.stringify(PREFIJO_APARTADO)} + fecha + ':' + k, actual); apartadas++; }
    localStorage.setItem(k, texto); copiadas++;
  }
  return { copiadas, apartadas };
}`;

function guionEscribir(datos, { viejoGana = false, fecha = new Date().toISOString() } = {}) {
  return `(async (datos, viejoGana, fecha) => {
    const abrirCreando = ${ABRIR_CREANDO};
    const transaccion = ${TRANSACCION};
    const mezclar = ${MEZCLAR};
    const ls = (${ESCRIBIR_LS})(datos.ls, viejoGana, fecha, mezclar);
    let registrosSubrayados = 0, apartados = ls.apartadas;
    const lista = Array.isArray(datos.subrayados) ? datos.subrayados : [];
    if (lista.length > 0) {
      const db = await abrirCreando(${JSON.stringify(BD_SUBRAYADOS)});
      try {
        const actuales = new Map();
        await transaccion(db, 'readonly', (almacen) => {
          for (const [clave] of lista) { const r = almacen.get(clave); r.onsuccess = () => actuales.set(clave, r.result); }
        });
        const escribir = [], apartar = [];
        for (const [clave, valor] of lista) {
          const actual = actuales.get(clave);
          if (actual === undefined) { escribir.push([clave, valor]); continue; }
          if (!viejoGana || JSON.stringify(actual) === JSON.stringify(valor)) continue;
          const m = mezclar(valor, actual);
          if (JSON.stringify(m.valor) === JSON.stringify(actual)) continue; // Echo R8 P2-2: ya reconciliado
          if (m.apartar) apartar.push([fecha + '|' + clave, actual]);
          escribir.push([clave, m.valor]);
        }
        if (apartar.length) {
          const dbA = await abrirCreando(${JSON.stringify(BD_APARTADOS)});
          try { await transaccion(dbA, 'readwrite', (a) => { for (const [k, v] of apartar) a.put(v, k); }); }
          finally { dbA.close(); }
        }
        await transaccion(db, 'readwrite', (almacen) => { for (const [clave, valor] of escribir) almacen.put(valor, clave); });
        registrosSubrayados = escribir.length;
        apartados += apartar.length;
      } finally { db.close(); }
    }
    return { clavesLocalStorage: ls.copiadas, registrosSubrayados, apartados };
  })(${JSON.stringify(datos)}, ${viejoGana ? 'true' : 'false'}, ${JSON.stringify(fecha)})`;
}

module.exports = { GUION_LEER, guionEscribir, MEZCLAR, BD_SUBRAYADOS, BD_APARTADOS, PREFIJO_APARTADO };
