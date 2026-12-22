// 16-dic-2026. Roberto: "No quiero depender más de personas", "que la indicación sea para Vanessa pero también la puedan
// ver Ale y Dani", "y las demás correcciones que me sugeriste", "cuidar mucho a quién les llega la encuesta".
// Ver server/mensajesClientes.js, server/candadosEntrega.js y server/periodoRemoto.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-mensajes-16dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';
const hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
process.env.REMOTO_VANESSA_HASTA = hoy;

const app = require('../server/index');
const db = require('../server/db');
const MC = require('../server/mensajesClientes');
const A = require('../server/asistencia');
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
const usuario = email => db.prepare('SELECT * FROM usuarios WHERE email = ?').get(email);
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8]), Buffer.alloc(3000, 1)]).toString('base64');

function crear(numero, extra = {}){
  const c = Object.assign({ numero, aseguradora:'Mapfre', vehiculo:'Polo 2018', placas:'P-' + numero, cliente_nombre:'Cliente ' + numero,
    cliente_telefono:'2291234567', fecha_admision: hoy, ubicacion:'Piso' }, extra);
  const k = Object.keys(c);
  return Number(db.prepare(`INSERT INTO siniestros (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map(x => c[x])).lastInsertRowid);
}

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  const hash = require('bcryptjs').hashSync(PASS, 4);
  db.prepare(`UPDATE usuarios SET password_hash = ?`).run(hash);
  A.guardarTaller(db, { lat: 19.18, lng: -96.13, precision: 10 });
  for(const u of db.prepare('SELECT id, nombre FROM usuarios').all()){
    db.prepare(`INSERT OR IGNORE INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local, retardo) VALUES (?,?,?,?,0)`).run(u.id, u.nombre, A.ahoraMX().fecha, '08:50');
  }
});
test.after(() => { server.close(); });

test('MC-1: horas laborales: solo cuentan L-V 9-19 y sábado 9-14', () => {
  // Lunes 14-dic-2026 10:00 MX (16:00 UTC) a 13:00 MX -> 3 h
  assert.equal(MC.horasLaborales('2026-12-14T16:00:00Z', new Date('2026-12-14T19:00:00Z')), 3);
  // Lunes 18:00 MX a martes 10:00 MX -> 1 h (lunes) + 1 h (martes)
  assert.equal(MC.horasLaborales('2026-12-15T00:00:00Z', new Date('2026-12-15T16:00:00Z')), 2);
  // Domingo completo no cuenta
  assert.equal(MC.horasLaborales('2026-12-13T15:00:00Z', new Date('2026-12-13T23:00:00Z')), 0);
});

test('MC-2: Vanessa registra su entrada desde casa hasta el 27-dic; Ale no', async () => {
  db.prepare(`DELETE FROM asistencia WHERE usuario_id IN (SELECT id FROM usuarios WHERE rol IN ('vanessa','atencion_cliente'))`).run();
  const vane = await como('vanessa@serviciocristian.mx');
  const me = await vane('GET', '/api/auth/me');
  assert.equal(me.data.user.entrada_remota, true);
  assert.equal((await vane('GET', '/api/asistencia/estado')).data.remoto, true);
  const r = await vane('POST', '/api/asistencia/entrada', { foto: JPG });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const ale = await como('alejandra@serviciocristian.mx');
  assert.equal((await ale('POST', '/api/asistencia/entrada', { foto: JPG })).status, 400);
  for(const email of ['alejandra@serviciocristian.mx']){
    const u = usuario(email);
    db.prepare(`INSERT OR IGNORE INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local, retardo) VALUES (?,?,?,?,0)`).run(u.id, u.nombre, A.ahoraMX().fecha, '08:50');
  }
});

test('MC-3: Vanessa, Ale y Dani ven la misma lista; quien envía queda registrado y sale de la lista de todas', async () => {
  const id = crear('MC-3', { estado_autorizacion:'en_autorizacion', valuacion_fecha_envio: hoy });
  const vane = await como('vanessa@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx'), dani = await como('daniela@serviciocristian.mx');
  const lv = await vane('GET', '/api/mensajes-clientes');
  assert.equal(lv.status, 200, JSON.stringify(lv.data));
  const t = lv.data.tarjetas.find(x => x.id === id);
  assert.ok(t, 'a Vane le sale el mensaje'); assert.equal(t.tipo, 'aviso');
  assert.ok((await ale('GET', '/api/mensajes-clientes')).data.tarjetas.some(x => x.id === id), 'Ale también');
  assert.ok((await dani('GET', '/api/mensajes-clientes')).data.tarjetas.some(x => x.id === id), 'Dani también');
  const orl = await como('orlando@serviciocristian.mx');
  assert.equal((await orl('GET', '/api/mensajes-clientes')).status, 403);
  const env = await vane('POST', `/api/inicio-alejandra/${id}/aviso`, { codigo: t.codigo, tipo: t.tipo, modo:'whatsapp' });
  assert.equal(env.status, 201, JSON.stringify(env.data));
  const ev = db.prepare(`SELECT autor_id FROM eventos_cliente WHERE siniestro_id=? ORDER BY id DESC`).get(id);
  assert.equal(ev.autor_id, usuario('vanessa@serviciocristian.mx').id);
  assert.ok(!(await ale('GET', '/api/mensajes-clientes')).data.tarjetas.some(x => x.id === id && x.codigo === t.codigo), 'ya no le sale a Ale');
});

test('MC-4: 2 horas sin enviar -> aviso a Vane, Ale y Dani; 4 horas -> a Roberto', () => {
  const id = crear('MC-4', { estado_autorizacion:'en_autorizacion', valuacion_fecha_envio: hoy });
  // Martes 15-dic-2026 a las 10:00 MX apareció el mensaje.
  const aparecio = new Date('2026-12-15T16:00:00Z');
  MC.vigilar(db, aparecio);
  assert.ok(db.prepare('SELECT 1 FROM mensajes_vigilancia WHERE siniestro_id=?').get(id));
  const a1 = new Date('2026-12-15T17:30:00Z'); // 1.5 h
  assert.ok(!MC.pushEquipo(db, a1).some(p => p.clave.startsWith(`msg2-${id}|`)));
  const a2 = new Date('2026-12-15T18:05:00Z'); // ~2 h
  assert.ok(MC.pushEquipo(db, a2).some(p => p.clave.startsWith(`msg2-${id}|`)), 'a las 2 h les avisa a las tres');
  assert.ok(!MC.pushRoberto(db, a2).some(p => p.clave.startsWith(`msg4-${id}|`)));
  const a4 = new Date('2026-12-15T20:05:00Z'); // ~4 h
  assert.ok(MC.pushRoberto(db, a4).some(p => p.clave.startsWith(`msg4-${id}|`)), 'a las 4 h le avisa a Roberto');
  // las fuentes de push lo incluyen
  assert.ok(typeof push.FUENTES.vanessa === 'function');
});

// 21-dic-2026. Roberto: Vanessa primero, luego Dani y al final Ale; "cuando le llegue a Dani que también le vuelva a
// llegar a Vanessa y cuando a Ale igual a las otras dos ... No por pasarlo a la otra persona se deslinda la anterior".
test('MC-4b: escalamiento acumulativo: Vane al momento, + Dani a las 2 h, + Ale a las 4 h', () => {
  const id = crear('MC-4b', { estado_autorizacion:'en_autorizacion', valuacion_fecha_envio: hoy });
  MC.vigilar(db, new Date('2026-12-15T16:00:00Z'));
  const de = (rol, t) => MC.pushEquipo(db, new Date(t), rol).filter(p => p.clave.includes(`-${id}|`)).map(p => p.clave.split('-')[0]);
  const t0 = '2026-12-15T16:10:00Z', t2 = '2026-12-15T18:05:00Z', t4 = '2026-12-15T20:05:00Z';
  assert.deepEqual(de('vanessa', t0), ['msg0']);
  assert.deepEqual(de('operativo', t0), []);
  assert.deepEqual(de('atencion_cliente', t0), []);
  assert.deepEqual(de('vanessa', t2), ['msg2'], 'a las 2 h le vuelve a llegar a Vane');
  assert.deepEqual(de('operativo', t2), ['msg2'], 'y a Dani');
  assert.deepEqual(de('atencion_cliente', t2), []);
  for(const rol of ['vanessa', 'operativo', 'atencion_cliente']) assert.deepEqual(de(rol, t4), ['msg4e'], `a las 4 h a ${rol}`);
  assert.deepEqual(de('tecnico', t4), []);
});

test('MC-5: Roberto recibe una vez al día los pendientes con 2+ días vencidos, por persona', () => {
  const id = crear('MC-5');
  const ale = usuario('alejandra@serviciocristian.mx');
  const vieja = new Date(Date.parse(hoy) - 5 * 86400000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,responsable_id) VALUES (?,?,?,?,'pendiente',?)`).run(id, 'pendiente', 'Llamar al cliente', vieja, ale.id);
  const v = MC.vencidosRoberto(db);
  assert.equal(v.length, 1);
  assert.match(v[0].cuerpo, /Alejandra: \d+/);
  assert.equal(v[0].tag, 'vencidos-dia');
});

test('MC-6: candados de la entrega: fotos de la unidad limpia y sin fecha hacia atrás', async () => {
  const id = crear('MC-6', { estado_produccion:'terminado' });
  const ale = await como('alejandra@serviciocristian.mx');
  const aleU = usuario('alejandra@serviciocristian.mx'), beto = usuario('beto@serviciocristian.mx');
  // Ale libera la calidad ella misma
  db.prepare(`UPDATE siniestros SET estado_calidad='liberado' WHERE id=?`).run(id);
  db.prepare(`INSERT INTO auditoria (entidad_tipo, entidad_id, accion, campo, valor_nuevo, usuario_id, usuario_nombre) VALUES ('siniestro', ?, 'edicion', 'estado_calidad', 'liberado', ?, ?)`).run(id, aleU.id, aleU.nombre);
  let r = await ale('GET', `/api/siniestros/${id}/puede-entregar`);
  assert.equal(r.data.puede, false);
  assert.ok(r.data.faltan.some(f => f.codigo === 'FOTOS_TERMINADO'));
  assert.ok(!r.data.faltan.some(f => f.codigo === 'MISMA_PERSONA'), 'calidad y entrega pueden ser de la misma persona');
  r = await ale('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: hoy });
  assert.equal(r.status, 400);
  // Fotos de la unidad terminada y calidad liberada por Beto
  for(let i = 0; i < 4; i++) db.prepare(`INSERT INTO archivos (entidad_tipo, entidad_id, tipo, etapa, nombre_original, nombre_almacenado, eliminado) VALUES ('siniestro', ?, 'foto', 'terminado', ?, ?, 0)`).run(id, 'f' + i + '.jpg', 'mc6-' + i + '.jpg');
  db.prepare(`INSERT INTO auditoria (entidad_tipo, entidad_id, accion, campo, valor_nuevo, usuario_id, usuario_nombre) VALUES ('siniestro', ?, 'edicion', 'estado_calidad', 'liberado', ?, ?)`).run(id, beto.id, beto.nombre);
  // Hacia atrás no
  const ayer = new Date(Date.parse(hoy) - 86400000).toISOString().slice(0, 10);
  r = await ale('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: ayer });
  assert.equal(r.status, 400); assert.ok(r.data.faltan.some(f => f.codigo === 'FECHA_ANTERIOR'));
  r = await ale('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: hoy });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});

test('MC-7: Roberto (admin) no tiene candado', async () => {
  const id = crear('MC-7', { estado_calidad:'liberado' });
  const rob = await como(db.prepare(`SELECT email FROM usuarios WHERE rol='admin' ORDER BY id LIMIT 1`).get().email);
  const r = await rob('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: hoy });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});

test('MC-8: encuesta GNP: cliente en riesgo -> aviso a Roberto antes de entregar y advertencia en la entrega', async () => {
  const viejo = new Date(Date.parse(hoy) - 40 * 86400000).toISOString().slice(0, 10);
  const id = crear('MC-8', { aseguradora:'GNP', estado_calidad:'liberado', fecha_admision: viejo, fecha_entrega_prevista: viejo });
  const s = db.prepare('SELECT * FROM siniestros WHERE id=?').get(id);
  const r = MC.riesgoEncuesta(db, s);
  assert.ok(r.some(x => /días con nosotros/.test(x)));
  assert.ok(r.some(x => /prometió/.test(x)));
  assert.ok(MC.pushRiesgoRoberto(db).some(p => p.clave === `riesgo-${id}`));
  const otra = crear('MC-8b', { aseguradora:'Mapfre', estado_calidad:'liberado', fecha_admision: viejo });
  assert.equal(MC.riesgoEncuesta(db, db.prepare('SELECT * FROM siniestros WHERE id=?').get(otra)).length, 0, 'solo GNP');
  const ale = await como('alejandra@serviciocristian.mx');
  const pe = await ale('GET', `/api/siniestros/${id}/puede-entregar`);
  assert.ok(pe.data.riesgo_encuesta.length >= 2);
});
