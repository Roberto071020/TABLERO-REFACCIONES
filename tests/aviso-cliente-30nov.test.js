// 30-nov-2026 (Roberto): "Que sugieres para esos casos como lo de la batería" -> aviso al cliente por fallas ajenas al
// siniestro: Beto/Orlando registran, a Ale le sale con el mensaje armado, anota la respuesta y queda constancia.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-aviso-cliente-30nov.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const app = require('../server/index');
const db = require('../server/db');
const PORT = 3991;
let server, cookie = '';
async function req(method, url, body){
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  const t = await r.text(); let data = t; try{ data = JSON.parse(t); }catch(e){}
  return { status: r.status, data };
}
const login = async (email, password = 'ServicioCristian2026!') => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email, password })).status, 200, email); };
let kwid, entregada;

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  kwid = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, cliente_nombre, cliente_telefono)
    VALUES ('AVC-001','Mapfre','Renault Kwid 2022','ABC123','Piso','Juan Pérez','229 123 4567')`).run().lastInsertRowid);
  entregada = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, ubicacion, fecha_entrega_real) VALUES ('AVC-002','GNP','Aveo','Piso','2026-11-20')`).run().lastInsertRowid);
});
test.after(async () => { await new Promise(r => server.close(r)); });

test('AVC-1: Beto registra el aviso; la lista de unidades no trae las ya entregadas', async () => {
  await login('beto@serviciocristian.mx');
  const u = await req('GET', '/api/hallazgos-cliente/unidades');
  assert.equal(u.status, 200);
  assert.ok(u.data.unidades.some(x => x.id === kwid));
  assert.ok(!u.data.unidades.some(x => x.id === entregada));
  assert.equal((await req('POST', '/api/hallazgos-cliente', { siniestro_id: kwid, descripcion: '  ' })).status, 400, 'sin descripción no');
  const r = await req('POST', '/api/hallazgos-cliente', { siniestro_id: kwid, descripcion: 'La batería ya no retiene carga.' });
  assert.equal(r.status, 201);
  assert.equal(r.data.registrado_por, 'Beto');
  assert.ok(db.prepare(`SELECT 1 FROM auditoria WHERE entidad_id=? AND accion='aviso_cliente_registrado'`).get(kwid));
  assert.equal((await req('GET', '/api/hallazgos-cliente')).status, 403, 'Beto no atiende la lista de Ale');
  assert.ok(require('../server/fotos').ETAPAS_FOTO.includes('aviso_cliente'), 'acepta la foto del aviso');
});

test('AVC-2: Ale lo ve con el mensaje armado y el teléfono; lo marca avisado y anota la respuesta', async () => {
  await login('alejandra@serviciocristian.mx');
  const l = await req('GET', '/api/hallazgos-cliente');
  assert.equal(l.status, 200);
  const h = l.data.avisos.find(x => x.siniestro_id === kwid);
  assert.ok(h);
  assert.equal(h.estado, 'por_avisar');
  assert.equal(h.telefono, '2291234567');
  assert.match(h.mensaje, /^Hola Juan, .*Renault Kwid 2022.*no forma parte de la reparación del seguro: La batería ya no retiene carga\. /);
  assert.ok(!/carga\.\./.test(h.mensaje));

  assert.equal((await req('POST', `/api/hallazgos-cliente/${h.id}/avisado`, { medio:'whatsapp' })).status, 200);
  const l2 = await req('GET', '/api/hallazgos-cliente?siniestro_id=' + kwid);
  assert.equal(l2.data.avisos[0].estado, 'esperando_respuesta', 'sigue pendiente (le sale al entregar) hasta anotar la respuesta');

  assert.equal((await req('POST', `/api/hallazgos-cliente/${h.id}/respuesta`, { respuesta:'otra' })).status, 400);
  const r = await req('POST', `/api/hallazgos-cliente/${h.id}/respuesta`, { respuesta:'conseguimos', nota:'la paga al entregar' });
  assert.equal(r.status, 200);
  assert.ok(r.data.cerrado_en);
  assert.equal((await req('GET', '/api/hallazgos-cliente')).data.avisos.length, 0);
  const aud = db.prepare(`SELECT valor_nuevo FROM auditoria WHERE entidad_id=? AND accion='aviso_cliente_respuesta'`).get(kwid);
  assert.match(aud.valor_nuevo, /Se lo conseguimos \(la paga al entregar\)/);
  assert.equal((await req('POST', `/api/hallazgos-cliente/${h.id}/respuesta`, { respuesta:'trae' })).status, 400, 'ya cerrado');
});

test('AVC-3: el técnico de patio no puede registrar', async () => {
  const tec = db.prepare(`SELECT email FROM usuarios WHERE rol='tecnico' AND activo=1 LIMIT 1`).get();
  if(!tec) return;
  const H = require('../server/hallazgosCliente');
  assert.ok(!H.ROLES_REGISTRAR.includes('tecnico'));
});
