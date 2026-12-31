// 31-dic-2026. Roberto: "en SC no vamos a trabajar el sábado 2 y ya se les descontó ... empezamos a contabilizar a partir del próximo lunes".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-cierre-2ene.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
delete process.env.TALLER; delete process.env.CONTEO_ASISTENCIA_DESDE;
require('../server/index'); // crea los usuarios de ejemplo
const db = require('../server/db');
const A = require('../server/asistencia');
const DL = require('../server/diasLaborales');
const mx = (dia, h) => new Date(`${dia}T${h}:00-06:00`);
const uid = q => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(q + '@serviciocristian.mx').id;
const entrada = (q, f, h) => db.prepare('INSERT INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local) VALUES (?,?,?,?)').run(uid(q), q, f, h);

test('CIERRE-1: el sábado 2 está cerrado: sin entrada, sin avisos, sin reportes ni citas', () => {
  assert.equal(DL.esLaboral('2027-01-02'), false); assert.equal(DL.esLaboral('2027-01-04'), true); assert.equal(DL.esLaboral('2027-01-09'), true);
  assert.equal(A.debeRegistrarHoy({ rol:'orlando' }, '2027-01-02'), false); assert.equal(A.debeRegistrarHoy({ rol:'orlando' }, '2027-01-04'), true);
  assert.equal(DL.enHorario(mx('2027-01-02', '11:00')), false);
  assert.equal(DL.motivoSinReporte('arranque', mx('2027-01-02', '07:20')), 'Hoy el taller está cerrado.');
  assert.deepEqual(require('../server/citasReparacion').horariosDe('2027-01-02'), []);
  assert.throws(() => require('../server/agendaRevisiones').agendar(db, { fecha:'2027-01-02', hora:'10:00', cliente_nombre:'X' }, null, mx('2026-12-31', '10:00')), /el taller está cerrado/);
});
test('CIERRE-2: el conteo empieza el lunes 4 y el sábado 2 no corta la racha, aunque alguien registre', () => {
  assert.equal(A.CONTEO_DESDE, '2027-01-04');
  entrada('orlando', '2026-12-31', '08:50'); entrada('alejandra', '2026-12-31', '08:50');
  entrada('alejandra', '2027-01-02', '10:30');
  assert.equal(A.conteoMes(db, '2027-01', '2027-01-03').iniciado, false);
  entrada('orlando', '2027-01-04', '08:50'); entrada('orlando', '2027-01-05', '09:20'); entrada('alejandra', '2027-01-05', '08:50');
  assert.equal(A.racha(db, uid('orlando'), '2027-01-04'), 2);
  const c = A.conteoMes(db, '2027-01', '2027-01-06'), de = q => c.personas.find(p => p.usuario_id === uid(q));
  assert.equal(c.dias_laborales, 2);
  assert.equal(de('orlando').faltas, 0); assert.equal(de('orlando').retardos, 1);
  assert.deepEqual(de('alejandra').fechas_faltas, ['2027-01-04']); assert.equal(de('alejandra').retardos, 0);
});
test('CIERRE-3: en Pits Boca nada cambia', () => {
  const r = require('node:child_process').execFileSync(process.execPath, ['-e', `const D=require('./server/diasLaborales');process.stdout.write(JSON.stringify([D.esLaboral('2027-01-02'), require('./server/taller').conteoAsistenciaDesde || null]))`],
    { cwd: path.join(__dirname, '..'), env: { ...process.env, TALLER:'pits-boca' } }).toString();
  assert.deepEqual(JSON.parse(r), [true, null]);
});
