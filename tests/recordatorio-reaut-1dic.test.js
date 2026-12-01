// 1-dic-2026 (Roberto): "Mas bien recordarle cada 3 horas" -> aviso a Orlando con todas sus reautorizaciones
// pendientes a las 9, 12, 3 y 6 (hora de Veracruz), mientras tenga alguna.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-recordatorio-reaut-1dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const { recordatorioReautorizaciones: R } = require('../server/push');
const mx = (hhmm) => Date.parse(`2026-12-01T${hhmm}:00-06:00`);
const lista = [
  { vehiculo:'Mazda 3 2021 Azul', horas_restantes:-9 },
  { vehiculo:'Peugeot 3008 2018 Gris', horas_restantes:-106 },
  { vehiculo:'Fiat 500 2015 Rojo', horas_restantes:12 },
];

test('REC-1: sin pendientes o antes de las 9 no hay aviso', () => {
  assert.equal(R([], mx('10:00')), null);
  assert.equal(R(lista, mx('08:59')), null);
});

test('REC-2: un aviso por turno (9, 12, 15, 18) con todas juntas', () => {
  const a = R(lista, mx('09:05')), b = R(lista, mx('11:59')), c = R(lista, mx('12:00')), d = R(lista, mx('18:30'));
  assert.equal(a.clave, b.clave, 'mismo turno, misma clave: no se repite');
  assert.notEqual(b.clave, c.clave, 'a las 12 toca otro');
  assert.match(a.clave, /2026-12-01-9$/); assert.match(d.clave, /-18$/);
  assert.equal(a.titulo, '🚨 Tienes 3 reautorizaciones pendientes');
  assert.equal(a.cuerpo, 'Mazda 3 2021 Azul (vencida hace 9 h), Peugeot 3008 2018 Gris (vencida hace 4 días), Fiat 500 2015 Rojo (te quedan 12 h)');
  assert.equal(R([lista[2]], mx('15:00')).titulo, '🚨 Tienes 1 reautorización pendiente');
});
