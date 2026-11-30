// 30-nov-2026 (Roberto): "las entregadas con pendiente y que el pendiente es ninguno, ahi lo marca porque no se ha
// actualizado su cita de ingreso?". VALE = "ninguno" no abre vale, los que ya se abrieron se cierran solos y la cita de
// ingreso (anterior a la entrega) ya no cuenta como cita para instalar lo pendiente.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-vale-ninguno-30nov.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

require('../server/index'); // monta las tablas de fotos (archivos.etapa)
const db = require('../server/db');
const V = require('../server/valesPendientes');
const A = require('../server/actualizacionUnidades');

function unidad(numero, extra = {}){
  const c = Object.assign({ numero, aseguradora:'Mapfre', vehiculo:'Versa', placas:'P' + numero.slice(-3), ubicacion:'Piso',
    estado_autorizacion:'autorizada', estado_produccion:'terminado', fecha_admision:'2026-11-01' }, extra);
  const k = Object.keys(c);
  return Number(db.prepare(`INSERT INTO siniestros (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map(x => c[x])).lastInsertRowid);
}
const vale = (id, texto, entrega) => Number(db.prepare(`INSERT INTO vales_pendientes (siniestro_id, pieza_pendiente, fecha_entrega_vehiculo, estado, notas) VALUES (?,?,?,'pendiente','')`)
  .run(id, texto, entrega).lastInsertRowid);

test('NINGUNO-1: reconoce "ninguno", "no", "n/a", "-" y no confunde un pendiente real', () => {
  for(const t of ['NINGUNO', 'ninguno ', 'Ninguna', 'NO', 'N/A', 'na', '-', 'Sin pendiente', 'nada', '']) assert.ok(V.esSinPendiente(t), t);
  for(const t of ['Moldura', 'No trae emblema', 'Instalar faro']) assert.ok(!V.esSinPendiente(t), t);
});

test('NINGUNO-2: VALE = NINGUNO en la LIBRETA no abre vale; un pendiente real sí', () => {
  const id = unidad('NING-001');
  const r = A.aplicar(db, 'SINIESTRO\tFECHA ENTREGADA\tVALE\nNING-001\t20/11/2026\tNINGUNO', null);
  assert.equal(r.aplicadas, 1, 'la fecha de entrega sí se guarda');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM vales_pendientes WHERE siniestro_id=?`).get(id).n, 0);
  A.aplicar(db, 'SINIESTRO\tVALE\nNING-001\tMoldura', null);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM vales_pendientes WHERE siniestro_id=? AND estado='pendiente'`).get(id).n, 1);
});

test('NINGUNO-3: los vales "ninguno" ya abiertos se cierran solos, con auditoría; los reales siguen', () => {
  const id = unidad('NING-002', { fecha_entrega_real:'2026-11-20' });
  const malo = vale(id, 'NINGUNO', '2026-11-20');
  const bueno = vale(id, 'Instalar faro', '2026-11-20');
  assert.equal(V.cerrarValesSinPendiente(db), 1);
  assert.equal(db.prepare(`SELECT estado FROM vales_pendientes WHERE id=?`).get(malo).estado, 'cancelado');
  assert.equal(db.prepare(`SELECT estado FROM vales_pendientes WHERE id=?`).get(bueno).estado, 'pendiente');
  assert.ok(db.prepare(`SELECT 1 FROM auditoria WHERE entidad_tipo='vale_pendiente' AND entidad_id=? AND accion='vale_cancelado_sin_pendiente'`).get(malo));
  assert.equal(V.cerrarValesSinPendiente(db), 0, 'idempotente');
});

test('NINGUNO-4: la cita de ingreso (antes o el día de la entrega) no cuenta; la agendada después sí', () => {
  const hoy = V.hoyMX();
  const id = unidad('NING-003', { fecha_entrega_real:'2026-11-20', cita_fecha:'2026-11-05' });
  vale(id, 'Moldura', '2026-11-20');
  const fila = () => V.listarEntregadasConPendiente(db, hoy).find(v => v.siniestro_id === id);
  assert.equal(fila().cita.estado, 'sin_cita', 'antes decía "No llegó a su cita del 2026-11-05"');
  const ale = () => require('../server/inicioAlejandra').calcularInicioAlejandra(db).tarjetas.find(x => x.id === id);
  assert.ok(!ale() || ale().tipo !== 'cita' && ale().tipo !== 'cita_vieja', 'Ale no debe ver la cita de ingreso como pendiente');

  db.prepare(`UPDATE siniestros SET cita_fecha=? WHERE id=?`).run(hoy, id);
  assert.equal(fila().cita.estado, 'hoy');
  const t = ale();
  assert.ok(t && t.tipo === 'cita', 'con cita nueva sí le sale a Ale');
});
