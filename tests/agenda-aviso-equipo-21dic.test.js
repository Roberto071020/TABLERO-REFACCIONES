// 21-dic-2026. Roberto: "Sería bueno que les llegara a todos el aviso de la cita".
// El aviso de cita nueva y de "llegó" ahora les llega también a Ale, Dani y Beto; a nadie le llega la que agendó él mismo.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-agenda-aviso-equipo-21dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const db = require('../server/db');
const A = require('../server/agendaRevisiones');

test('el aviso de la cita les llega a todos menos a quien la agendó', () => {
  A.asegurar(db);
  const hoy = A.hoyMx();
  const ins = db.prepare(`INSERT INTO agenda_revisiones (fecha, hora, duracion, tipo, vehiculo, cliente_nombre, creado_por_nombre, creado_por_rol, estado, creado_en)
    VALUES (?, '10:00', 30, 'transito', ?, 'Cliente', ?, ?, 'agendada', datetime('now'))`);
  ins.run(hoy, 'Sportage Roberto', 'Roberto', 'admin');
  ins.run(hoy, 'Aveo Ale', 'Alejandra', 'atencion_cliente');
  for(const rol of ['orlando', 'atencion_cliente', 'operativo', 'beto']){
    const l = A.pushOrlando(db, rol);
    assert.ok(l.some(x => x.cuerpo.includes('Sportage Roberto')), `a ${rol} le llega la de Roberto`);
    assert.equal(l.some(x => x.cuerpo.includes('Aveo Ale')), rol !== 'atencion_cliente', `la de Ale para ${rol}`);
  }
  assert.ok(A.pushOrlando(db).some(x => x.cuerpo.includes('Aveo Ale')), 'Orlando sigue igual por defecto');
});
