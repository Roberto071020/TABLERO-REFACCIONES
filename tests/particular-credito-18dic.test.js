// Particulares: pago "a crédito / con factura" (18-dic-2026, Roberto por el Virtus de Costco).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-particular-credito-18dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const db = require('../server/db');
const P = require('../server/particulares');
P.asegurarTabla(db);
const ale = { id: null, nombre: 'Alejandra', rol: 'atencion_cliente' };

function terminada(){
  const id = Number(db.prepare(`INSERT INTO particulares (cliente_nombre, vehiculo, trabajo, monto, decision, en_taller, recibido_en, terminado_en, aut_cliente_en)
    VALUES ('COSTCO', 'VW Virtus', 'Puerta', 2900, 'acepta', 1, datetime('now'), datetime('now'), datetime('now'))`).run().lastInsertRowid);
  return db.prepare('SELECT * FROM particulares WHERE id=?').get(id);
}

test('CRED-1: a crédito deja entregar y queda por confirmar, en rojo hasta los 30 días', () => {
  const p = terminada();
  const c = P.accion(db, p, 'pago', { monto: 3364, forma: 'credito' }, ale);
  assert.equal(c.pago_forma, 'credito');
  db.prepare(`UPDATE particulares SET pagado_monto=?, pagado_en=?, pago_forma=? WHERE id=?`).run(c.pagado_monto, c.pagado_en, c.pago_forma, p.id);
  const p2 = db.prepare('SELECT * FROM particulares WHERE id=?').get(p.id);
  assert.ok(P.accion(db, p2, 'entregar', {}, ale).entregado_en);
  const fila = P.pagosPorConfirmar(db).find(x => x.id === p.id);
  assert.ok(fila && fila.credito); assert.equal(fila.rojo, false);
  db.prepare(`UPDATE particulares SET pagado_en = datetime('now','-31 days') WHERE id=?`).run(p.id);
  assert.equal(P.pagosPorConfirmar(db).find(x => x.id === p.id).rojo, true);
});

test('CRED-2: el anticipo no acepta crédito', () => {
  const p = terminada();
  assert.throws(() => P.accion(db, p, 'anticipo', { monto: 500, forma: 'credito' }, ale));
});

test('CRED-3: Roberto autoriza sin captura; nadie más puede', () => {
  const id = Number(db.prepare(`INSERT INTO particulares (cliente_nombre, vehiculo, trabajo, monto, decision) VALUES ('COSTCO','T&C','Salpicadera',3000,'acepta')`).run().lastInsertRowid);
  const p = db.prepare('SELECT * FROM particulares WHERE id=?').get(id);
  assert.equal(P.puede('atencion_cliente', 'autoriza_roberto'), false);
  assert.equal(P.puede('admin', 'autoriza_roberto'), true);
  const c = P.accion(db, p, 'autoriza_roberto', { nota: 'Mario Guevara (Costco)' }, { nombre: 'Roberto' });
  assert.ok(c.aut_cliente_en); assert.equal(c.aut_marcado_por, 'Roberto (Mario Guevara (Costco))');
});
