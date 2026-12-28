// 9-dic-2026. Roberto: "todo lo pendiente se le debe recordar diario a la persona responsable mediante el tablero".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-mis-pendientes-9dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';
const llaves = require('web-push').generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = llaves.publicKey;
process.env.VAPID_PRIVATE_KEY = llaves.privateKey;

const app = require('../server/index');
const db = require('../server/db');
const push = require('../server/push');

const PORT = 3991, BASE = 'http://localhost:' + PORT;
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
  db.prepare(`UPDATE usuarios SET password_hash = ? WHERE email = 'daniela@serviciocristian.mx'`).run(require('bcryptjs').hashSync(PASS, 4));
});
test.after(() => server.close());

const uid = email => db.prepare('SELECT id, rol FROM usuarios WHERE email = ?').get(email);
const sin = db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas) VALUES ('PEND1','Mapfre','Lincoln Corsair','YSU885B')`).run().lastInsertRowid;

test('cada quien ve solo sus pendientes; Roberto ve los de todos', async () => {
  const ale = uid('alejandra@serviciocristian.mx'), beto = uid('beto@serviciocristian.mx');
  const rob = await como('admin@serviciocristian.mx');
  let r = await rob('POST', '/api/tareas', { siniestro_id: sin, descripcion:'Pedir copia de factura al asegurado', responsable_id: ale.id, fecha_limite:'2026-12-01' });
  assert.equal(r.status, 201);
  r = await rob('POST', '/api/tareas', { siniestro_id: sin, descripcion:'Poner fecha de entrega', responsable_id: beto.id });
  assert.equal(r.status, 201);

  const c = await como('alejandra@serviciocristian.mx');
  const mias = (await c('GET', '/api/tareas/mias')).data;
  assert.equal(mias.length, 1);
  assert.equal(mias[0].vehiculo, 'Lincoln Corsair');
  assert.equal(mias[0].vencida, 1);
  assert.equal((await c('GET', '/api/tareas/equipo')).status, 403);

  const todos = (await rob('GET', '/api/tareas/equipo')).data;
  assert.equal(todos.length, 2);
  assert.equal(todos[0].vencida, 1, 'las vencidas primero');

  assert.equal((await c('PATCH', '/api/tareas/' + mias[0].id, { estado:'completada', comentario:'Ya se hizo' })).status, 200);
  assert.equal((await c('GET', '/api/tareas/mias')).data.length, 0);
});

test('recordatorio diario: una clave por día, con el conteo y las vencidas', () => {
  const dani = uid('daniela@serviciocristian.mx');
  db.prepare(`INSERT INTO tareas (siniestro_id, descripcion, responsable_id, fecha_limite) VALUES (?,?,?,?)`).run(sin, 'Reclamar piezas Toyota', dani.id, '2026-12-07');
  db.prepare(`INSERT INTO tareas (siniestro_id, descripcion, responsable_id) VALUES (?,?,?)`).run(sin, 'Registrar piezas del Kwid', dani.id);
  const hoy = push.recordatorioTareas(db, dani, new Date('2026-12-09T15:05:00Z'));
  assert.equal(hoy.clave, 'tareas-dia-2026-12-09');
  assert.equal(hoy.titulo, '📌 Tienes 2 pendientes');
  assert.match(hoy.cuerpo, /1 vencida/);
  assert.equal(push.recordatorioTareas(db, dani, new Date('2026-12-10T15:05:00Z')).clave, 'tareas-dia-2026-12-10');
  const vacio = uid('vanessa@serviciocristian.mx');
  assert.equal(push.recordatorioTareas(db, vacio), null);
});

test('el barrido manda el recordatorio diario aparte y una sola vez al día', async () => {
  const dani = uid('daniela@serviciocristian.mx');
  db.prepare(`INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth) VALUES (?,?,?,?)`).run(dani.id, 'https://push.example/dani', 'k', 'a');
  const enviados = [];
  const enviar = async (sub, payload) => { enviados.push(JSON.parse(payload)); };
  const ahora = new Date('2026-12-09T16:00:00Z'); // miércoles 10:00 Veracruz
  await push.barrido(db, { enviar, ahora });
  assert.ok(enviados.some(a => a.tag === 'tareas-dia' && /2 pendientes/.test(a.titulo)));
  const n = enviados.filter(a => a.tag === 'tareas-dia').length;
  await push.barrido(db, { enviar, ahora: new Date('2026-12-09T18:00:00Z') });
  assert.equal(enviados.filter(a => a.tag === 'tareas-dia').length, n, 'no se repite el mismo día');
  await push.barrido(db, { enviar, ahora: new Date('2026-12-10T15:02:00Z') });
  assert.equal(enviados.filter(a => a.tag === 'tareas-dia').length, n + 1, 'al día siguiente vuelve a llegar');
});

test('Beto: resumen diario de unidades en piso sin fecha o con fecha vencida', () => {
  const beto = uid('beto@serviciocristian.mx');
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_autorizacion, requiere_refacciones) VALUES ('SF1','GNP','Jetta Prueba','SF1','Piso','autorizada','no')`).run();
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_autorizacion, requiere_refacciones, fecha_entrega_prevista) VALUES ('VF1','GNP','Kwid Prueba','VF1','Piso','autorizada','no','2026-11-17')`).run();
  const hoy = push.pendientesExtraBeto(db, beto, new Date('2026-12-09T16:00:00Z')).find(p => p.tag === 'fechas-dia');
  assert.equal(hoy.clave, 'fechas-dia-2026-12-09');
  assert.match(hoy.cuerpo, /Sin fecha \(\d+\): .*Jetta Prueba/);
  assert.match(hoy.cuerpo, /Vencidas \(\d+\): .*Kwid Prueba/);
  const manana = push.pendientesExtraBeto(db, beto, new Date('2026-12-10T16:00:00Z')).find(p => p.tag === 'fechas-dia');
  assert.equal(manana.clave, 'fechas-dia-2026-12-10', 'se repite cada día');
});
