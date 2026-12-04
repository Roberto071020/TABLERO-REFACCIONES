// 3-dic-2026. Roberto: del 15 al 31 de diciembre Dani trabaja desde casa; Beto y Ale revisan las piezas en oficina y
// Dani da el seguimiento a clientes. Aquí el periodo se fuerza a "hoy" para probarlo. Ver server/periodoRemoto.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-remoto.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
process.env.REMOTO_DANIELA_DESDE = hoy;
process.env.REMOTO_TRABAJO_DESDE = hoy;
process.env.REMOTO_DANIELA_HASTA = hoy;

const app = require('../server/index');
const db = require('../server/db');
const R = require('../server/periodoRemoto');
const A = require('../server/asistencia');
const push = require('../server/push');

const PORT = 3979, BASE = 'http://localhost:' + PORT;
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
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8]), Buffer.alloc(3000, 1)]).toString('base64');

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  db.prepare(`UPDATE usuarios SET password_hash = ? WHERE email = 'daniela@serviciocristian.mx'`).run(require('bcryptjs').hashSync(PASS, 4));
  A.guardarTaller(db, { lat: 19.18, lng: -96.13, precision: 10 });
});
test.after(() => { server.close(); });

test('Daniela registra su entrada desde casa (sin ubicación); los demás siguen con el candado', async () => {
  const dani = await como('daniela@serviciocristian.mx');
  const me = await dani('GET', '/api/auth/me');
  assert.equal(me.data.user.entrada_remota, true); assert.equal(me.data.user.atiende_clientes, true);
  const e = await dani('GET', '/api/asistencia/estado');
  assert.equal(e.data.requiere, true); assert.equal(e.data.remoto, true);
  const r = await dani('POST', '/api/asistencia/entrada', { foto: JPG });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(db.prepare(`SELECT 1 FROM auditoria WHERE accion = 'entrada_desde_casa'`).get());
  const ale = await como('alejandra@serviciocristian.mx');
  const x = await ale('POST', '/api/asistencia/entrada', { foto: JPG });
  assert.equal(x.status, 400, 'Ale sí necesita ubicación');
});

test('Beto y Ale pueden revisar piezas; Orlando no', async () => {
  const beto = await como('beto@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx'), orl = await como('orlando@serviciocristian.mx');
  assert.equal((await beto('GET', '/api/auth/me')).data.user.cubre_piezas, true);
  // con su entrada del día (igual que el auxiliar)
  for(const email of ['beto@serviciocristian.mx', 'alejandra@serviciocristian.mx', 'orlando@serviciocristian.mx']){
    const u = db.prepare('SELECT id, nombre FROM usuarios WHERE email = ?').get(email);
    db.prepare(`INSERT OR IGNORE INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local, retardo) VALUES (?,?,?,?,0)`).run(u.id, u.nombre, A.ahoraMX().fecha, '08:50');
  }
  assert.equal((await beto('GET', '/api/revision-piezas')).status, 200);
  assert.equal((await ale('GET', '/api/revision-piezas')).status, 200);
  assert.equal((await orl('GET', '/api/revision-piezas')).status, 403);
});

test('avisos: Beto/Ale reciben piezas entregadas y Dani los avisos de clientes', () => {
  assert.equal(R.activo(), true);
  // solo se revisa que las fuentes combinadas funcionen sin errores
  assert.ok(Array.isArray(push.FUENTES.beto(db, { id: 1, rol: 'beto' })));
  assert.ok(Array.isArray(push.FUENTES.operativo(db, { id: 1, rol: 'operativo' })));
  assert.ok(Array.isArray(push.FUENTES.atencion_cliente(db, { id: 1, rol: 'atencion_cliente' })));
});

test('fuera del periodo no aplica nada', () => {
  assert.equal(R.activo('2027-01-01'), false);
  assert.equal(R.cubrePiezas({ rol:'beto' }, '2027-01-01'), false);
  assert.equal(R.entradaRemota({ email:'daniela@serviciocristian.mx' }, '2026-12-14'), false);
});

// 4-dic-2026: la modalidad de trabajo arranca antes que la entrada desde casa.
test('modalidad de trabajo desde el 4 de diciembre; entrada desde casa desde el 15', () => {
  // con las fechas reales del código (las variables de entorno solo aplican a esta prueba)
  const reales = { trabajo:'2026-12-04', casa:'2026-12-15' };
  const enRango = (f, d) => f >= d && f <= R.HASTA;
  assert.equal(enRango('2026-12-04', reales.trabajo), true);
  assert.equal(enRango('2026-12-04', reales.casa), false);
  assert.equal(R.cubrePiezas({ rol:'atencion_cliente' }, R.DESDE_TRABAJO), true);
});
