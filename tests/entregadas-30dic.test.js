// 30-dic-2026: lo ya entregado sale de las listas de Beto aunque su etapa no esté en "Terminado".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-entregadas-30dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const app = require('../server/index');
const db = require('../server/db');
const PORT = 3977; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
let n = 0;
const unidad = x => { const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general, estado_autorizacion, estado_produccion) VALUES (?, 'GNP', 'Aveo', 'AAA111', 'Piso', 'Abierto', 'autorizada', 'pintura')`).run('ENT-' + (++n)).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id); return id; };
let enTaller, entregada, programada, regreso, mismoDia;
test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  assert.equal((await req('POST', '/api/auth/login', { email:'beto@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200);
  enTaller = unidad({});
  entregada = unidad({ fecha_entrega_real:'2026-12-07' });
  programada = unidad({ fecha_entrega_real:'2026-12-03', estado_produccion:'programado', fecha_entrega_prevista:'2026-12-01' });
  regreso = unidad({ fecha_entrega_real:'2026-12-07', reingreso_recibido_en:'2026-12-20 15:00:00' });
  mismoDia = unidad({ fecha_entrega_real:'2026-12-07', reingreso_recibido_en:'2026-12-01 15:00:00' });
});
test.after(async () => { await new Promise(r => server.close(r)); });
for(const ruta of ['panorama-beto', 'bandeja-produccion']) test('ENT: ' + ruta, async () => {
  const r = await req('GET', '/api/reportes/' + ruta); assert.equal(r.status, 200);
  const ids = r.data.map(x => x.id);
  assert.ok(ids.includes(enTaller), 'la que sigue en taller sí sale');
  assert.ok(ids.includes(regreso), 'la que regresó después de entregada vuelve a salir');
  for(const id of [entregada, programada, mismoDia]) assert.ok(!ids.includes(id), 'la entregada no sale');
});
