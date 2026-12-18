// Pendientes atrasados con días de retraso en los reportes (18-dic-2026, Roberto).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-atrasados-18dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const db = require('../server/db');
const { calcularPendientesAtrasados, textoPendientesAtrasados } = require('../server/pendientesAtrasados');
const { calcularReporteArranque } = require('../server/reporteArranque');
const { calcularCorteTarde } = require('../server/corteTarde');

const AHORA = new Date('2026-12-18T16:00:00Z'); // 10:00 en Veracruz
const usuario = (nombre) => Number(db.prepare(`INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, 'x', 'operativo')`).run(nombre, nombre.toLowerCase().replace(/\s/g, '') + '@t.mx').lastInsertRowid);
const sin = (numero) => Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas) VALUES (?, 'GNP', ?, 'XX1')`).run(numero, 'Chevrolet Aveo ' + numero).lastInsertRowid);
const tarea = (s, r, fecha, desc = 'Subir fotos editadas') => Number(db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, responsable_id, fecha_limite) VALUES (?, 'pendiente', ?, ?, ?)`).run(s, desc, r, fecha).lastInsertRowid);

const orl = usuario('Orlando Molina'), dani = usuario('Daniela Sosa');
const s1 = sin('AT-001'), s2 = sin('AT-002');

test('ATR-1: cuenta días desde la fecha límite, el más atrasado primero; quien está al día sale con 0', () => {
  tarea(s1, orl, '2026-12-14');
  tarea(s2, orl, '2026-12-17');
  tarea(s2, dani, '2026-12-20');
  db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, fecha_limite) VALUES (?, 'mensaje', 'Aviso sin dueño', '2026-12-01')`).run(s1);
  const r = calcularPendientesAtrasados(db, AHORA);
  assert.equal(r.total, 2);
  const o = r.personas.find(p => p.nombre === 'Orlando');
  assert.deepEqual(o.pendientes.map(p => p.dias), [4, 1]);
  assert.equal(r.personas.find(p => p.nombre === 'Daniela').pendientes.length, 0);
  const t = textoPendientesAtrasados(r);
  assert.match(t, /PENDIENTES ATRASADOS \(2\)/);
  assert.match(t, /Orlando 2 · Daniela 0/);
  assert.match(t, /AT-001: Subir fotos editadas – \*4 días\*/);
});

test('ATR-2: mover la fecha límite no borra el retraso; los "Seguimiento con" sí usan su fecha vigente', () => {
  const id = tarea(s1, dani, '2026-12-15', 'Pedir horquilla');
  db.prepare(`UPDATE tareas SET fecha_limite = '2026-12-30' WHERE id = ?`).run(id);
  let r = calcularPendientesAtrasados(db, AHORA);
  const p = r.personas.find(x => x.nombre === 'Daniela').pendientes.find(x => x.id === id);
  assert.equal(p.dias, 3);
  const seg = tarea(s2, dani, '2026-12-10', 'Seguimiento con GNP: esperando autorización');
  db.prepare(`UPDATE tareas SET fecha_limite = '2026-12-21' WHERE id = ?`).run(seg);
  r = calcularPendientesAtrasados(db, AHORA);
  assert.ok(!r.personas.find(x => x.nombre === 'Daniela').pendientes.some(x => x.id === seg));
});

test('ATR-3: sale en el arranque y en el corte de la tarde', () => {
  assert.match(calcularReporteArranque(db, AHORA).texto, /PENDIENTES ATRASADOS/);
  assert.match(calcularCorteTarde(db, AHORA).texto, /PENDIENTES ATRASADOS/);
});

test('ATR-4: el recordatorio de "Lista para reparar" no aplica si la unidad ya está en reparación en piso', () => {
  const { recordarRefacciones } = require('../server/citasReparacion');
  const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, requiere_refacciones, ubicacion, estado_produccion) VALUES ('AT-090','GNP','Jetta','ZZ9','si','Piso','en_laminado')`).run().lastInsertRowid);
  const ped = Number(db.prepare(`INSERT INTO pedidos (numero, siniestro_id) VALUES ('P-AT-090', ?)`).run(id).lastInsertRowid);
  db.prepare(`INSERT INTO piezas (pedido_id, descripcion, estatus) VALUES (?, 'Fascia', 'Recibida físicamente')`).run(ped);
  const t = Number(db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, origen, disparador, fecha_limite) VALUES (?, 'pendiente', 'Ya llegó el 100%', 'pendiente', 'automatica', 'revisar_lista_reparar', '2026-12-16')`).run(id).lastInsertRowid);
  recordarRefacciones(db);
  assert.equal(db.prepare('SELECT estado FROM tareas WHERE id=?').get(t).estado, 'completada');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM tareas WHERE siniestro_id=? AND disparador='revisar_lista_reparar' AND estado='pendiente'`).get(id).n, 0);
});
