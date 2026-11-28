// 28-nov-2026 (correo de Orlando "CAMBIOS SC CONTROL" + Roberto): PT evidente desde la revisión.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-orlando-28nov.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const app = require('../server/index');
const db = require('../server/db');
const { calcularInicioOrlando } = require('../server/inicioOrlando');
const { calcularInicioRoberto } = require('../server/inicioRoberto');

const PORT = 3975;
let server; const ses = {};
async function req(q, method, url, body){
  const h = { 'Content-Type':'application/json' }; if(ses[q]) h.Cookie = ses[q];
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) ses[q] = sc.split(';')[0];
  const t = await r.text(); let data = t; try{ data = JSON.parse(t); }catch(e){}
  return { status: r.status, data };
}
const sin = (numero, aseguradora) => Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, fecha_hora_disponible_revision, estado_revision_tecnica)
  VALUES (?, ?, 'Fiesta 2015', ?, '2026-11-27 10:00:00', 'en_revision')`).run(numero, aseguradora, 'P' + numero).lastInsertRowid);

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  for(const [q, e, p] of [['orl','orlando@serviciocristian.mx','ServicioCristian2026!'], ['ale','alejandra@serviciocristian.mx','ServicioCristian2026!']])
    assert.equal((await req(q, 'POST', '/api/auth/login', { email:e, password:p })).status, 200, e);
});
test.after(() => server.close());

test('PT-1: no GNP -> se salta captura y le llega a Roberto para valuar', async () => {
  const id = sin('PT-MAP-1', 'Mapfre');
  assert.equal((await req('ale', 'POST', `/api/siniestros/${id}/pt-evidente`, {})).status, 403);
  const r = await req('orl', 'POST', `/api/siniestros/${id}/pt-evidente`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.ce, false);
  const o = calcularInicioOrlando(db);
  assert.ok(!o.revisar.some(x => x.siniestro_id === id), 'ya no está por revisar');
  assert.ok(!o.captura.some(x => x.siniestro_id === id), 'no pasa por captura');
  const rob = calcularInicioRoberto(db).por_valuar.find(x => x.id === id);
  assert.ok(rob && rob.pt_evidente === 1, 'le llega a Roberto como PT evidente');
});

test('PT-2: GNP -> esperando decreto por CE, no va a valuar', async () => {
  const id = sin('PT-GNP-1', 'GNP');
  const r = await req('orl', 'POST', `/api/siniestros/${id}/pt-evidente`, {});
  assert.equal(r.status, 200); assert.equal(r.data.ce, true); assert.equal(r.data.tipo_reparacion, 'CE');
  const rob = calcularInicioRoberto(db);
  assert.ok(!rob.por_valuar.some(x => x.id === id));
  assert.ok(rob.pt_ce.some(x => x.id === id));
  assert.ok(!calcularInicioOrlando(db).captura.some(x => x.siniestro_id === id));
});

test('CAP-1: al terminar los 3 pasos queda listo para valuación', async () => {
  const id = sin('CAP-1', 'Mapfre');
  await req('orl', 'PATCH', '/api/siniestros/' + id, { estado_revision_tecnica:'revision_terminada', tipo_reparacion:'TRADICIONAL' });
  for(const c of [{ excel_capturado:1 }, { fotos_completas:1 }, { enviado_propietario:1 }, { estado_expediente:'listo_para_valuacion' }])
    assert.equal((await req('orl', 'PATCH', '/api/siniestros/' + id, c)).status, 200, JSON.stringify(c));
  assert.ok(calcularInicioRoberto(db).por_valuar.some(x => x.id === id));
});
