// 3-dic-2026. Roberto: "agreguemos donde yo pueda confirmarte que recibí el pago de algún trabajo (por lo regular sería en
// los particulares) ... ya sea mediante transferencia o efectivo". "Solo yo confirmaría", "los deducibles no",
// "después de un día debería estar en rojo".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-pagos-confirmar.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';
process.env.LINEA_BASE_AUT_PARTICULAR = '9999-12-31'; // 9-dic-2026: la autorización por WhatsApp se prueba en particulares-autorizacion-9dic

const app = require('../server/index');
const db = require('../server/db');
const P = require('../server/particulares');
const push = require('../server/push');

const PORT = 3987, BASE = 'http://localhost:' + PORT;
let server;
function cliente(){
  let cookie = '';
  return async (method, url, body) => {
    const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
    const r = await fetch(BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
    const t = await r.text(); let d = t; try{ d = JSON.parse(t); }catch(e){}
    return { status: r.status, data: d };
  };
}
const PASS = 'ServicioCristian2026!';
async function como(email){ const c = cliente(); const r = await c('POST', '/api/auth/login', { email, password: PASS }); assert.equal(r.status, 200, email); return c; }

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  // el reset de emergencia cambia la contraseña de Daniela al arrancar: en la prueba se deja la conocida
  db.prepare(`UPDATE usuarios SET password_hash = ? WHERE email = 'daniela@serviciocristian.mx'`).run(require('bcryptjs').hashSync(PASS, 4));
});
test.after(() => { server.close(); });

async function terminada(beto, ale, monto = 5000){
  const r = await beto('POST', '/api/particulares', { cliente_nombre:'Cliente ' + monto, vehiculo:'Jetta 2019', trabajo:'Fascia', monto, decision:'acepta', en_taller:1 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  await ale('POST', `/api/particulares/${r.data.id}/accion`, { accion:'recibir' });
  await beto('POST', `/api/particulares/${r.data.id}/accion`, { accion:'terminado' });
  return r.data.id;
}

test('Ale cobra con forma de pago; queda por confirmar para Roberto hasta que él confirma', async () => {
  const beto = await como('beto@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const id = await terminada(beto, ale, 9600);
  let x = await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:9600, forma:'transferencia' });
  assert.equal(x.status, 200, JSON.stringify(x.data));
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'entregar' });

  const ini = await rob('GET', '/api/inicio-roberto');
  const p = ini.data.pagos_por_confirmar.find(q => q.id === id);
  assert.ok(p, 'sale en el inicio de Roberto aunque ya se entregó');
  assert.equal(p.pago_forma, 'transferencia'); assert.equal(p.pagado_monto, 9600); assert.equal(p.cobro, 'Alejandra'); assert.equal(p.rojo, false);
  assert.ok(push.FUENTES.admin(db).some(a => a.clave.startsWith(`pagoc-${id}-`)), 'aviso al celular de Roberto');
  assert.ok(!push.FUENTES.jefe(db).some(a => a.clave.startsWith('pagoc-')), 'al jefe no le llega');

  assert.equal((await ale('POST', `/api/particulares/${id}/accion`, { accion:'confirmar_pago' })).status, 403, 'solo Roberto confirma');
  x = await rob('POST', `/api/particulares/${id}/accion`, { accion:'confirmar_pago' });
  assert.equal(x.status, 200);
  assert.ok(x.data.pago_confirmado_en);
  assert.ok(!(await rob('GET', '/api/inicio-roberto')).data.pagos_por_confirmar.some(q => q.id === id));
  assert.equal((await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:1, forma:'efectivo' })).status, 400, 'ya confirmado no se vuelve a cobrar');
});

test('en rojo después de un día', async () => {
  const beto = await como('beto@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx');
  const id = await terminada(beto, ale, 3000);
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:3000, forma:'efectivo' });
  db.prepare(`UPDATE particulares SET pagado_en = datetime('now','-25 hours') WHERE id = ?`).run(id);
  const p = P.pagosPorConfirmar(db).find(q => q.id === id);
  assert.equal(p.rojo, true);
  assert.ok(P.pushRoberto(db).some(a => a.clave.endsWith('-rojo') && a.clave.startsWith(`pagoc-${id}-`)));
});

test('no cuadra: le llega a Alejandra, lo corrige y vuelve a Roberto', async () => {
  const beto = await como('beto@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const id = await terminada(beto, ale, 7000);
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:6500, forma:'efectivo' });
  assert.equal((await rob('POST', `/api/particulares/${id}/accion`, { accion:'pago_no_cuadra' })).status, 400, 'pide la nota');
  await rob('POST', `/api/particulares/${id}/accion`, { accion:'pago_no_cuadra', nota:'Faltan $500' });
  assert.ok(P.pendientesPush(db, 'alejandra').some(a => a.clave.startsWith(`pagonc-${id}-`)));
  const lista = await ale('GET', '/api/particulares');
  assert.ok(lista.data.pagos_no_cuadra.some(q => q.id === id));
  assert.equal(lista.data.pagos_por_confirmar, undefined, 'Ale no ve la lista de Roberto');
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:7000, forma:'efectivo' });
  const p = P.pagosPorConfirmar(db).find(q => q.id === id);
  assert.equal(p.no_cuadra, false); assert.equal(p.pagado_monto, 7000);
});

// 3-dic-2026. Roberto: "los anticipos en caso de que existan sí debo confirmarlo".
test('anticipo: también queda por confirmar, aparte del saldo', async () => {
  const beto = await como('beto@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const r = await beto('POST', '/api/particulares', { cliente_nombre:'Con piezas', vehiculo:'Sonic', trabajo:'Faro', monto:6000, lleva_piezas:1, piezas:'Faro', piezas_costo:2000, piezas_dias:2, decision:'acepta', en_taller:1 });
  const id = r.data.id;
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'recibir' });
  assert.equal((await ale('POST', `/api/particulares/${id}/accion`, { accion:'anticipo', monto:2000, forma:'efectivo' })).status, 200);
  let l = P.pagosPorConfirmar(db).filter(q => q.id === id);
  assert.equal(l.length, 1); assert.equal(l[0].concepto, 'anticipo'); assert.equal(l[0].pagado_monto, 2000); assert.equal(l[0].pago_forma, 'efectivo');
  assert.ok(P.pushRoberto(db).some(a => a.clave.startsWith(`pagoc-${id}-anticipo-`)));

  await rob('POST', `/api/particulares/${id}/accion`, { accion:'pago_no_cuadra', concepto:'anticipo', nota:'Me dieron 1,500' });
  assert.ok(P.pendientesPush(db, 'alejandra').some(a => a.clave.startsWith(`pagonc-${id}-anticipo-`)));
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'anticipo', monto:1500, forma:'efectivo' });
  let x = await rob('POST', `/api/particulares/${id}/accion`, { accion:'confirmar_pago', concepto:'anticipo' });
  assert.equal(x.status, 200); assert.ok(x.data.anticipo_confirmado_en);
  assert.equal((await ale('POST', `/api/particulares/${id}/accion`, { accion:'anticipo', monto:9, forma:'efectivo' })).status, 400, 'confirmado ya no se cambia');

  // Después el saldo se confirma por separado.
  const dani = await como('daniela@serviciocristian.mx');
  await dani('POST', `/api/particulares/${id}/accion`, { accion:'piezas_llegaron' });
  await beto('POST', `/api/particulares/${id}/accion`, { accion:'terminado' });
  await ale('POST', `/api/particulares/${id}/accion`, { accion:'pago', monto:4500, forma:'transferencia' });
  l = P.pagosPorConfirmar(db).filter(q => q.id === id);
  assert.deepEqual(l.map(q => q.concepto), ['pago']);
});
