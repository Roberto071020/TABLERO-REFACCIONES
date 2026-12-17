// 16-dic-2026. Roberto: "A las 9 y necesito la dejes agendada" -> Roberto (admin) puede agendar revisiones fuera de los
// horarios fijos; los demás no. La cita aparece en su renglón de la agenda. Ver server/agendaRevisiones.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-agenda-fuera-16dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const db = require('../server/db');
const A = require('../server/agendaRevisiones');

function proximo(dow){ let t = Date.now() + 86400000; while(new Date(t).getUTCDay() !== dow) t += 86400000; return new Date(t).toISOString().slice(0, 10); }
const jueves = proximo(4);
const admin = { id: 1, nombre:'Roberto', rol:'admin' }, ale = { id: 3, nombre:'Alejandra', rol:'atencion_cliente' };

test('AF-1: entre semana la agenda empieza a las 9:00; fuera de horario (8:30) solo Roberto', () => {
  assert.equal(A.horasDelDia(jueves)[0], '09:00');
  assert.throws(() => A.agendar(db, { tipo:'transito', vehiculo:'Beat', fecha: jueves, hora:'08:30', fuera_de_horario:true }, ale), /no está disponible/);
});
test('AF-2: a las 9:00 con 1 hora ya es horario normal; bloquea 9:00 y 9:30', () => {
  const c = A.agendar(db, { tipo:'transito', vehiculo:'Chevrolet Beat 2018', fecha: jueves, hora:'09:00', duracion:60 }, ale);
  assert.equal(c.hora, '09:00');
  const f = A.agendar(db, { tipo:'transito', vehiculo:'Temprano', fecha: jueves, hora:'08:30', fuera_de_horario:true }, admin);
  assert.match(f.notas, /Fuera de horario/);
  const v = A.vista(db, jueves, 1);
  const dia = v.dias.find(d => d.fecha === jueves);
  assert.ok(dia.horarios.some(h => h.hora === '09:00' && h.ocupado));
  assert.ok(dia.horarios.some(h => h.hora === '09:30' && h.ocupado));
  assert.equal(dia.horarios[0].hora, '08:30', 'la de fuera de horario sale primero, en orden');
  assert.throws(() => A.agendar(db, { tipo:'transito', vehiculo:'Otro', fecha: jueves, hora:'09:30', fuera_de_horario:true }, admin), /ocupado/);
  // Los horarios normales siguen igual
  assert.ok(A.agendar(db, { tipo:'transito', vehiculo:'Normal', fecha: jueves, hora:'10:00' }, ale));
});
