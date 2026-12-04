// 4-dic-2026. Orlando: "cuando se tiene que devolver un expediente, y no es forzosamente requerido evidencia en fotos,
// que se me habilite el sólo devolver expediente a Roberto y pueda estar fuera de mi tablero". Roberto: "así está
// bien pero en todos los demás casos que sí deba llevar foto necesito que existan".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-devolver-sin-fotos.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const app = require('../server/index');
const db = require('../server/db');
const push = require('../server/push');

const PORT = 3975, BASE = 'http://localhost:' + PORT;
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
function reaut(numero){
  const sid = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, estado_autorizacion) VALUES (?, 'Mapfre', 'Fiat 500', 'YND770B', 'parcial')`).run(numero).lastInsertRowid);
  const cid = Number(db.prepare(`INSERT INTO complementos (siniestro_id, causa, pieza_operacion, tipo, estado, decision, fecha_limite) VALUES (?, 'Piezas no autorizadas por la aseguradora', 'Caja de dirección', 'no_autorizado_inicial', 'documentando', 'pendiente', ?)`)
    .run(sid, new Date(Date.now() + 3600e3).toISOString()).lastInsertRowid);
  return { sid, cid };
}

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => { server.close(); });

test('sin fotos no se puede marcar "Ya se enviaron"', async () => {
  const orl = await como('orlando@serviciocristian.mx');
  const { cid } = reaut('M-1');
  const r = await orl('PATCH', '/api/complementos/' + cid, { estado:'enviado' });
  assert.equal(r.status, 400); assert.match(r.data.error, /Faltan las fotos editadas/);
});

test('devolver sin fotos: pide motivo y nota, sale de Orlando y le llega a Roberto', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const { cid } = reaut('M-2');
  assert.equal((await orl('POST', `/api/complementos/${cid}/devolver-sin-fotos`, { nota:'x' })).status, 400, 'sin motivo');
  assert.equal((await orl('POST', `/api/complementos/${cid}/devolver-sin-fotos`, { motivo:'Solo piden justificación por escrito' })).status, 400, 'sin nota');
  const r = await orl('POST', `/api/complementos/${cid}/devolver-sin-fotos`, { motivo:'Solo piden justificación por escrito', nota:'Respondí el correo explicando la fuga' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(!(await orl('GET', '/api/inicio-orlando')).data.reautorizar.some(c => c.id === cid), 'sale del tablero de Orlando');
  const ini = (await rob('GET', '/api/inicio-roberto')).data;
  assert.ok(ini.devueltos.some(c => c.complemento_id === cid && /fuga/.test(c.devuelto_nota)));
  assert.ok(push.FUENTES.admin(db).some(a => a.clave.startsWith(`devsf-${cid}-`)));
  assert.equal((await orl('POST', `/api/complementos/${cid}/regresado-aseguradora`, {})).status, 403, 'solo Roberto lo cierra');
  assert.equal((await rob('POST', `/api/complementos/${cid}/regresado-aseguradora`, {})).status, 200);
  assert.ok(!(await rob('GET', '/api/inicio-roberto')).data.devueltos.some(c => c.complemento_id === cid));
});

test('si sí llevaba fotos, Roberto lo reactiva y regresa a Orlando', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const { cid } = reaut('M-3');
  await orl('POST', `/api/complementos/${cid}/devolver-sin-fotos`, { motivo:'Otro', nota:'No lleva' });
  assert.equal((await rob('POST', `/api/complementos/${cid}/reincidencia`, { nota:'Sí lleva fotos: la fuga' })).status, 200);
  assert.ok((await orl('GET', '/api/inicio-orlando')).data.reautorizar.some(c => c.id === cid && c.reincidencia));
  assert.ok(!(await rob('GET', '/api/inicio-roberto')).data.devueltos.some(c => c.complemento_id === cid));
});
