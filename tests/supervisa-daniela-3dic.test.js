// 3-dic-2026. Roberto: "necesito que Dani tenga acceso al panorama general del CDR igual que yo" y "ella sí debería
// poder modificar o resolver conflictos que encuentre aunque dependan de otra persona". Ver server/supervisa.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-supervisa.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';

const app = require('../server/index');
const db = require('../server/db');

const PORT = 3981, BASE = 'http://localhost:' + PORT;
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
let sid;

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  db.prepare(`UPDATE usuarios SET password_hash = ? WHERE email = 'daniela@serviciocristian.mx'`).run(require('bcryptjs').hashSync(PASS, 4));
  sid = db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_autorizacion) VALUES ('SUP-1','GNP','Aveo','AAA111','Piso','autorizada')`).run().lastInsertRowid;
});
test.after(() => { server.close(); });

test('Daniela queda marcada como supervisora; en la base sigue siendo operativo', () => {
  const u = db.prepare(`SELECT rol, supervisa FROM usuarios WHERE email = 'daniela@serviciocristian.mx'`).get();
  assert.equal(u.rol, 'operativo'); assert.equal(u.supervisa, 1);
});

test('en la sesión cuenta como jefe y puede resolver lo de otros (producción de Beto, avisos de Ale)', async () => {
  const dani = await como('daniela@serviciocristian.mx');
  const me = await dani('GET', '/api/auth/me');
  assert.equal(me.data.user.rol, 'jefe'); assert.equal(me.data.user.supervisa, 1);
  const r = await dani('PATCH', '/api/siniestros/' + sid, { estado_produccion: 'en_laminado' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await dani('GET', '/api/inicio-alejandra')).status, 200);
  assert.equal((await dani('GET', '/api/reportes/resumen')).status, 200);
  assert.equal((await dani('GET', '/api/inicio-daniela')).status, 200, 'conserva su inicio');
});

test('lo que sigue siendo solo de Roberto', async () => {
  const dani = await como('daniela@serviciocristian.mx');
  assert.equal((await dani('PATCH', '/api/siniestros/' + sid, { estado_autorizacion: 'rechazada' })).status, 403, 'autorizaciones');
  assert.equal((await dani('GET', '/api/inicio-roberto')).status, 403, 'su inicio (pagos por confirmar)');
  assert.equal((await dani('POST', '/api/actualizacion-unidades/validar', { texto:'SINIESTRO\nX' })).status, 403, 'carga de unidades');
  assert.equal((await dani('GET', '/api/auth/usuarios')).status, 403, 'usuarios');
  assert.equal((await dani('PATCH', `/api/siniestros/${sid}/enviar-expediente-completo`, {})).status, 403, 'arranque');
  const rob = await como('admin@serviciocristian.mx');
  assert.equal((await rob('GET', '/api/inicio-roberto')).status, 200);
});

test('sigue registrando su entrada', async () => {
  const A = require('../server/asistencia');
  assert.equal(A.requiereRegistro({ rol:'jefe', supervisa:1 }), true);
  assert.equal(A.requiereRegistro({ rol:'admin' }), false);
  assert.equal(A.requiereRegistro('operativo'), true);
});
