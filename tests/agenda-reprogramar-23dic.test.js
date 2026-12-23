// 23-dic-2026. Roberto: "supongo el sistema también debe avisar que se debe reprogramar por inasistencia".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-agenda-reprogramar-23dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const db = require('../server/db');
const A = require('../server/agendaRevisiones');
A.asegurar(db);
const mx = (f, h) => new Date(`${f}T${h}:00-06:00`);
const DIA = '2026-12-23'; // miércoles
const cita = (o = {}) => Number(db.prepare(`INSERT INTO agenda_revisiones (fecha,hora,tipo,vehiculo,numero_siniestro,cliente_nombre,cliente_telefono,estado,no_llego_en,siniestro_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
  .run(o.fecha || DIA, o.hora || '09:30', o.tipo || 'transito', o.vehiculo || 'AVANZA 2023', o.numero ?? '0192222503A', 'Oscar', '7821070004', o.estado || 'agendada', o.no_llego_en || null, o.sid || null).lastInsertRowid);
const limpiar = () => { db.exec('DELETE FROM agenda_revisiones'); };
const ids = ahora => A.porReprogramar(db, ahora).map(a => a.id);
const avisa = (ahora, rol) => A.pushReprogramar(db, ahora, rol);

test('sin marcar: a los 30 minutos entra a la lista y solo le avisa a Ale', () => {
  limpiar(); const id = cita();
  assert.deepEqual(ids(mx(DIA, '09:59')), []);
  assert.deepEqual(ids(mx(DIA, '10:00')), [id]);
  assert.equal(avisa(mx(DIA, '10:00'), 'atencion_cliente').length, 1);
  assert.match(avisa(mx(DIA, '10:00'), 'atencion_cliente')[0].titulo, /Llegó/);
  for(const r of ['vanessa', 'operativo', 'orlando', 'beto']) assert.equal(avisa(mx(DIA, '10:00'), r).length, 0, r);
});
test('no llegó (sin expediente): Vanessa al momento, Dani a las 2 h, Ale a las 4 h', () => {
  limpiar(); cita({ estado:'no_llego', no_llego_en:'2026-12-23 16:00:00' }); // 10:00 Veracruz
  const n = h => ['vanessa', 'operativo', 'atencion_cliente'].map(r => avisa(mx(DIA, h), r).length);
  assert.deepEqual(n('10:05'), [1, 0, 0]);
  assert.deepEqual(n('12:05'), [1, 1, 0]);
  assert.deepEqual(n('14:05'), [1, 1, 1]);
  assert.match(avisa(mx(DIA, '10:05'), 'vanessa')[0].cuerpo, /7821070004/);
  assert.notEqual(avisa(mx(DIA, '10:05'), 'vanessa')[0].clave, avisa(mx(DIA, '12:05'), 'vanessa')[0].clave, 'vuelve a avisar a Vanessa al subir de nivel');
});
test('las horas solo corren en horario laboral', () => {
  limpiar(); cita({ hora:'16:30', estado:'no_llego', no_llego_en:'2026-12-24 00:00:00' }); // 18:00 Veracruz
  assert.equal(avisa(mx('2026-12-24', '09:30'), 'operativo').length, 0);
  assert.equal(avisa(mx('2026-12-24', '10:05'), 'operativo').length, 1);
});
test('marcar, reprogramar y cancelar', () => {
  limpiar(); const id = cita(); const u = { id:1, rol:'vanessa' };
  assert.ok(A.cambiar(db, id, { accion:'no_llego' }, u, mx(DIA, '10:10')).no_llego_en);
  assert.equal(ids(mx(DIA, '10:10')).length, 1);
  const r = A.cambiar(db, id, { accion:'reprogramar', fecha:'2026-12-24', hora:'10:00' }, u, mx(DIA, '10:20'));
  assert.equal(r.estado, 'agendada'); assert.equal(r.no_llego_en, null);
  assert.deepEqual(ids(mx(DIA, '18:00')), []);
  assert.deepEqual(ids(mx('2026-12-24', '10:30')), [id], 'si vuelve a faltar, vuelve a salir');
  A.cambiar(db, id, { accion:'cancelar' }, u, mx('2026-12-24', '11:00'));
  assert.deepEqual(ids(mx('2026-12-24', '12:00')), []);
});
test('sale sola si ya tiene otra cita posterior o la unidad ya se revisó; piso no cuenta', () => {
  limpiar(); cita({ estado:'no_llego', no_llego_en:'2026-12-23 16:00:00' });
  cita({ fecha:'2026-12-26', hora:'10:00' });
  assert.deepEqual(ids(mx(DIA, '12:00')), []);
  limpiar(); cita({ tipo:'piso' });
  assert.deepEqual(ids(mx(DIA, '12:00')), []);
  limpiar(); cita({ numero:'REV-1', estado:'no_llego', no_llego_en:'2026-12-23 16:00:00' });
  assert.equal(ids(mx(DIA, '12:00')).length, 1);
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, estado_revision_tecnica) VALUES ('REV-1','GNP','Avanza','revision_terminada')`).run();
  assert.deepEqual(ids(mx(DIA, '12:00')), []);
  limpiar(); cita({ numero:'', estado:'no_llego', no_llego_en:'2026-12-23 16:00:00' }); cita({ numero:'', fecha:'2026-12-26', hora:'10:00' });
  assert.equal(ids(mx(DIA, '12:00')).length, 1, 'sin número no se confunde con otra cita sin número');
});
test('los avisos salen por las fuentes de cada rol y Vanessa y Dani entran a la agenda', () => {
  limpiar(); const ayer = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  cita({ fecha: ayer, estado:'no_llego', no_llego_en: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 19).replace('T', ' ') });
  const { FUENTES } = require('../server/push');
  for(const r of ['vanessa', 'operativo', 'atencion_cliente']) assert.ok(FUENTES[r](db, { id:1, rol:r }).some(x => x.clave.startsWith('agenda-reprog4-') ), r);
  assert.ok(A.ROLES.includes('vanessa') && A.ROLES.includes('operativo'));
  assert.equal(A.vista(db, null, 1).por_reprogramar.length, 1);
});
