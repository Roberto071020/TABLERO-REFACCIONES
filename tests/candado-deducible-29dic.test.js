// 29-dic-2026: sin deducible confirmado no se registra la entrega, por ningún camino (server/deducibleEntrega.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-deducible-29dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const app = require('../server/index');
const db = require('../server/db');
const { aplicar, analizar } = require('../server/actualizacionUnidades');
const PORT = 3975; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async q => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email: q + '@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200); };
const HOY = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const S = id => db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id);
let n = 0;
const unidad = (x = {}) => { const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general, estado_produccion, estado_calidad, deducible_aplica) VALUES (?, 'GNP', 'Tsuru', 'AAA111', 'Piso', 'Abierto', 'terminado', 'liberado', 1)`).run('D29-' + (++n)).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id);
  for(let i = 0; i < 4; i++) db.prepare(`INSERT INTO archivos (entidad_tipo, entidad_id, nombre_original, nombre_almacenado, tipo, etapa, eliminado) VALUES ('siniestro', ?, 'f.jpg', ?, 'foto', 'terminado', 0)`).run(id, 'f' + id + '-' + i + '.jpg');
  return id; };
const entrega = id => req('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: HOY });
test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { await new Promise(r => server.close(r)); });

test('DED-1: ni Alejandra ni Roberto registran la entrega sin el pago confirmado; al confirmarlo, sí', async () => {
  const id = unidad();
  for(const q of ['admin', 'alejandra']){
    await login(q);
    const r = await entrega(id);
    assert.equal(r.status, 400); assert.match(r.data.error, /deducible/);
  }
  assert.ok((await req('GET', `/api/siniestros/${id}/puede-entregar`)).data.faltan.some(f => f.codigo === 'DEDUCIBLE'));
  assert.equal((await req('PATCH', `/api/siniestros/${id}`, { deducible_pagado_confirmado_en: HOY })).status, 200);
  const ok = await entrega(id); assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(S(id).fecha_entrega_real, HOY);
});
test('DED-2: tampoco por la edición general ni por el importador', async () => {
  const id = unidad(); await login('admin');
  const r = await req('PATCH', `/api/siniestros/${id}`, { fecha_entrega_real: HOY });
  assert.equal(r.status, 400); assert.equal(S(id).fecha_entrega_real, null);
  const t = `SINIESTRO\tFECHA ENTREGADA\n${S(id).numero}\t${HOY}`;
  assert.match(analizar(db, t).filas[0].errores.join(), /deducible/);
  db.prepare("UPDATE siniestros SET deducible_pagado_confirmado_en=? WHERE id=?").run(HOY, id);
  aplicar(db, t, null); assert.equal(S(id).fecha_entrega_real, HOY);
});
test('DED-3: excepción solo de Roberto, con motivo', async () => {
  const id = unidad(); await login('alejandra');
  assert.equal((await req('POST', `/api/siniestros/${id}/deducible-excepcion`, { motivo:'Paga el viernes' })).status, 403);
  await login('admin');
  assert.equal((await req('POST', `/api/siniestros/${id}/deducible-excepcion`, { motivo:'' })).status, 400);
  assert.equal((await req('POST', `/api/siniestros/${id}/deducible-excepcion`, { motivo:'Paga el viernes' })).status, 200);
  assert.equal(S(id).deducible_excepcion_motivo, 'Paga el viernes');
  await login('alejandra'); assert.equal((await entrega(id)).status, 200);
});
test('DED-4: sin deducible, sin definir, o ya entregada de antes: no estorba', async () => {
  await login('admin');
  for(const v of [0, null]) assert.equal((await entrega(unidad({ deducible_aplica: v }))).status, 200);
  const vieja = unidad({ fecha_entrega_real:'2026-12-10' });
  assert.equal((await entrega(vieja)).status, 200);
  assert.equal((await req('PATCH', `/api/siniestros/${vieja}`, { notas:'x' })).status, 200);
});
test('DED-5: a Alejandra le sale el aviso en su inicio antes de la entrega', async () => {
  const id = unidad(), otra = unidad({ deducible_aplica: 0 });
  const r = require('../server/inicioAlejandra').calcularInicioAlejandra(db);
  const txt = JSON.stringify(r), de = x => new RegExp('\\{"id":' + x + ',[^{}]*(\\{[^{}]*\\}[^{}]*)*"falta_deducible":true').test(txt);
  assert.equal(de(id), true); assert.equal(de(otra), false);
});
