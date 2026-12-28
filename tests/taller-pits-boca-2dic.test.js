// 2-dic-2026 (Roberto): "A partir del 8 de diciembre lo de Mapfre se va a Pits Boca ... que ellos también utilicen
// SC CONTROL de manera independiente". Mismo código, servidor propio con TALLER=pits-boca.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-taller-pits-boca-2dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.TALLER = 'pits-boca';
const app = require('../server/index');
const db = require('../server/db');
const PORT = 3982;
const URL = 'http://localhost:' + PORT;
let server;
test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => { server.close(); delete process.env.TALLER; });

test('PB-1: solo se crea el equipo de Pits Boca (nada de Servicio Cristian)', () => {
  const u = db.prepare('SELECT email, rol FROM usuarios ORDER BY email').all();
  const emails = u.map(x => x.email);
  assert.ok(!emails.some(e => /serviciocristian/.test(e)), 'sin cuentas de Servicio Cristian');
  assert.ok(!emails.includes('jose.lopez'), 'sin personal de patio de Servicio Cristian');
  assert.deepEqual(emails, ['carolina.sanchez','cesar.caballero','juanjose.regueiro','melany.silva','noe.artiachi','roberto','tomas.ramirez']);
  assert.equal(u.find(x => x.email === 'carolina.sanchez').rol, 'jefe');
  assert.equal(u.find(x => x.email === 'roberto').rol, 'admin');
  assert.equal(u.find(x => x.email === 'juanjose.regueiro').rol, 'jefe', 'Juan José revisa calidad final (3-dic)');
  // 3-dic-2026: Noé revisa piezas como auxiliar de refacciones.
  assert.ok(require('../server/revisionPiezas').esAuxiliar(db, { id: db.prepare("SELECT id FROM usuarios WHERE email='noe.artiachi'").get().id, rol:'tecnico' }));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM proveedores').get().n, 0, 'sin proveedores de ejemplo');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM siniestros').get().n, 0, 'sin caso de prueba');
});

test('PB-2: pantallas con nombre, ícono y aseguradoras de Pits Boca', async () => {
  const html = await (await fetch(URL + '/')).text();
  assert.match(html, /Pits Boca/); assert.doesNotMatch(html, /Servicio Cristian/);
  const otra = await (await fetch(URL + '/siniestro/123')).text();
  assert.match(otra, /Pits Boca/, 'también en rutas de la pantalla');
  const man = await (await fetch(URL + '/manifest.webmanifest')).json();
  assert.equal(man.short_name, 'Pits Boca');
  const js = await (await fetch(URL + '/app.js')).text();
  assert.match(js, /const ASEGURADORAS = \["Mapfre","GNP"\];/);
  assert.match(js, /quien:'Carolina'/); assert.match(js, /alejandra:'Melany'/);
  assert.match(js, /function viewInicioBeto\(/, 'no cambia nombres de funciones');
  assert.match(js, /'\/api\/reportes\/panorama-beto'/, 'no cambia rutas');
  const logo = Buffer.from(await (await fetch(URL + '/img/logo.png')).arrayBuffer());
  assert.ok(logo.equals(fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'pitsboca', 'logo.png'))), 'logo del faro');
});

test('PB-4 (3-dic): copia GNP con pitsboca@hotmail.com y Carolina ve Carga masiva', async () => {
  assert.equal(require('../server/utils').CC_GNP || require('../server/taller').ccGnp, 'cristian.hernandezortiz@gnp.com.mx, luis.ramirezalvarez@gnp.com.mx, pitsboca@hotmail.com');
  const js = await (await fetch(URL + '/app.js')).text();
  assert.match(js, /\{k:'carga', label:'Carga masiva', roles:\['operativo','admin','jefe'\]\}/);
  assert.doesNotMatch(js, /roveytia/);
  assert.match(js, /pitsboca@hotmail\.com/);
});

test('PB-5 (3-dic): al reiniciar, el rol de la lista se corrige (Juan José de consulta a jefe)', () => {
  db.prepare("UPDATE usuarios SET rol='consulta' WHERE email='juanjose.regueiro'").run();
  require('../server/seed').seed ? require('../server/seed').seed() : null;
  assert.equal(db.prepare("SELECT rol FROM usuarios WHERE email='juanjose.regueiro'").get().rol, 'jefe');
});

test('PB-6 (4-dic): Melany arma el expediente y lo envía; Carolina tiene sus tres pantallas', async () => {
  const bcrypt = require('bcryptjs');
  db.prepare("UPDATE usuarios SET password_hash=? WHERE email='melany.silva'").run(bcrypt.hashSync('prueba-123', 4));
  const r = await fetch(URL + '/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ email:'melany.silva', password:'prueba-123' }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const h = { 'Content-Type':'application/json', cookie };
  assert.equal((await fetch(URL + '/api/inicio-orlando', { headers: h })).status, 200, 've "Armar expediente"');
  const id = db.prepare("INSERT INTO siniestros (numero, aseguradora, ubicacion) VALUES ('PB-EXP-1','GNP','Piso')").run().lastInsertRowid;
  const p = await fetch(URL + '/api/siniestros/' + id, { method:'PATCH', headers: h, body: JSON.stringify({ excel_capturado:1, fotos_completas:1 }) });
  assert.equal(p.status, 200, 'puede capturar');
  const js = await (await fetch(URL + '/app.js')).text();
  assert.match(js, /const PANTALLAS_JEFE = \{"carolina.sanchez":\["revision","patio","refacciones"\]\};/);
});

test('PB-7 (7-dic): en Pits Boca todos registran entrada menos Roberto', () => {
  const A = require('../server/asistencia');
  assert.equal(A.requiereRegistro('jefe'), true, 'Carolina y Juan José registran');
  assert.equal(A.requiereRegistro('atencion_cliente'), true);
  assert.equal(A.requiereRegistro('admin'), false, 'Roberto no');
});

test('PB-8 (14-dic): la pantalla ya no exenta a jefe por su cuenta; decide el servidor', async () => {
  const js = await (await fetch(URL + '/app.js')).text();
  assert.match(js, /if\(!currentUser \|\| \(currentUser\.rol === 'admin' && !currentUser\.supervisa\)\) return false;/);
});

test('PB-3: el corte de las 3 junta en Carolina lo de Beto, Daniela y Orlando', () => {
  const { calcularCorteTarde } = require('../server/corteTarde');
  const d = calcularCorteTarde(db);
  assert.deepEqual(d.personas.map(p => p.nombre), ['Carolina', 'Melany']);
  assert.match(d.texto, /Generado por Pits Boca/);
});

test('PB-9 (28-dic): mensajes a clientes y citas son de Melany; lo de refacciones, de Carolina; solo Roberto cierra a la fuerza', async () => {
  const MC = require('../server/mensajesClientes'), T = require('../server/taller');
  assert.deepEqual(MC.ESCALA_MENSAJES, { atencion_cliente:[0, 2, 4] });
  const id = e => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(e).id;
  for(const r of ['operativo', 'beto', 'orlando']) assert.equal(T.idResponsable(db, r), id('carolina.sanchez'));
  assert.equal(T.idResponsable(db, 'atencion_cliente'), id('melany.silva'));
  const js = await (await fetch(URL + '/app.js')).text();
  assert.match(js, /Melany es la responsable; si ves uno pendiente/);
  assert.match(js, /le llega un aviso a Melany; a las 4 horas/);
  assert.ok(!/(?<![\p{L}\p{N}_])(Vanessa|Dani|Ale|Beto|Orlando)(?![\p{L}\p{N}_])/u.test(js), 'sin nombres de Servicio Cristian');
  // Aviso al celular con nombres de Pits Boca y agenda sin marcar para Melany.
  const push = require('../server/push'); push.asegurarTablas(db);
  db.prepare("INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth) VALUES (?, 'https://push.example/m', 'k', 'a')").run(id('melany.silva'));
  let p; await push.enviarAUsuario(db, id('melany.silva'), { titulo:'Prueba', cuerpo:'Avísale a Beto' }, async (s, x) => { p = JSON.parse(x); });
  assert.equal(p.cuerpo, 'Avísale a Carolina');
  const AG = require('../server/agendaRevisiones'); AG.asegurar(db);
  db.prepare("INSERT INTO agenda_revisiones (fecha, hora, tipo, vehiculo, estado, no_llego_en) VALUES ('2026-12-28','10:00','transito','Versa','no_llego','2026-12-28 17:00:00')").run();
  assert.equal(AG.pushReprogramar(db, new Date('2026-12-28T11:05:00-06:00'), 'atencion_cliente').length, 1);
  // Carolina (jefe) no puede cerrar a la fuerza.
  const sid = Number(db.prepare("INSERT INTO siniestros (numero, aseguradora, vehiculo, ubicacion) VALUES ('PB9','GNP','Versa','Piso')").run().lastInsertRowid);
  const t = db.prepare(`SELECT t.*, 'jefe' responsable_rol FROM tareas t WHERE id = ?`).get(db.prepare("INSERT INTO tareas (siniestro_id, descripcion, estado, responsable_id) VALUES (?, 'Captura el teléfono del cliente', 'pendiente', ?)").run(sid, id('carolina.sanchez')).lastInsertRowid);
  assert.match(require('../server/tareasAuto').faltaParaCerrar(db, t), /teléfono/);
  assert.deepEqual(T.rolesExentosEntrada, ['admin']);
});
