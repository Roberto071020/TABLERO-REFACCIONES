// "Pieza resuelta": refacciones libera la detenida por pieza (18-dic-2026, Roberto por Daniela).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-detenida-resuelta-18dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const db = require('../server/db');
const { resolverPorRefacciones } = require('../server/detenidas');
const { registrarAuditoria } = require('../server/utils');

const beto = db.prepare(`SELECT id FROM usuarios WHERE rol='beto' AND activo=1 ORDER BY id LIMIT 1`).get();
const dani = { id: null, nombre: 'Daniela Sosa', rol: 'operativo' };
const detener = (numero, motivo, etapa) => {
  const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_produccion, detenido_motivo, detenido_nota)
    VALUES (?, 'GNP', 'Mazda CX-5', 'ZZ1', 'Piso', 'detenido', ?, 'Llegó mal una pieza')`).run(numero, motivo).lastInsertRowid);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:id, accion:'edicion', campo:'estado_produccion', valor_anterior:etapa, valor_nuevo:'detenido', usuario:{ id:null, nombre:'Jesús P.' } });
  return id;
};

test('DET-R1: pieza mal -> regresa a su etapa, limpia el motivo y le deja pendiente a Beto', () => {
  const id = detener('DR-001', 'pieza_mal', 'mecanica');
  const r = resolverPorRefacciones(db, id, dani, 'El proveedor cambió la pieza');
  assert.equal(r.ok, true); assert.equal(r.etapa, 'mecanica');
  const s = db.prepare('SELECT estado_produccion, detenido_motivo FROM siniestros WHERE id=?').get(id);
  assert.equal(s.estado_produccion, 'mecanica'); assert.equal(s.detenido_motivo, null);
  const t = db.prepare(`SELECT * FROM tareas WHERE siniestro_id=? AND disparador='detenida_resuelta'`).get(id);
  assert.ok(t && /Daniela resolvió/.test(t.descripcion));
  if(beto) assert.equal(t.responsable_id, beto.id);
});

test('DET-R2: no libera detenidas que no son por pieza', () => {
  const id = detener('DR-002', 'dano_oculto', 'en_laminado');
  const r = resolverPorRefacciones(db, id, dani, '');
  assert.ok(r.error);
  assert.equal(db.prepare('SELECT estado_produccion FROM siniestros WHERE id=?').get(id).estado_produccion, 'detenido');
});
