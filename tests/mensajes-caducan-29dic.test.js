// 29-dic-2026: la bienvenida está en un solo lugar, caduca, y los mensajes fuera de lugar se quitan con motivo.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-caducan-29dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_ALEJANDRA = '2099-01-01';
const app = require('../server/index');
const db = require('../server/db');
const IA = require('../server/inicioAlejandra');
const MC = require('../server/mensajesClientes');
const TA = require('../server/tareasAuto');
const PORT = 3976; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async q => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email: q + '@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200); };
const uid = q => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(q + '@serviciocristian.mx').id;
const HOY = IA.hoyMX(), menos = d => new Date(Date.parse(HOY) - d * 86400000).toISOString().slice(0, 10);
let n = 0;
const unidad = (x = {}) => { const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general, cliente_nombre, cliente_telefono, fecha_admision) VALUES (?, 'GNP', 'Aveo', 'AAA111', 'Piso', 'Abierto', 'Ana', '2291234567', ?)`).run('MC29-' + (++n), HOY).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id); return id; };
const bienvenida = (sid, quien = 'alejandra') => Number(db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, responsable_id, disparador) VALUES (?, 'mensaje', 'Enviar mensaje inicial: explicar el proceso', 'pendiente', ?, 'alta_expediente')`).run(sid, uid(quien)).lastInsertRowid);
const T = id => db.prepare('SELECT * FROM tareas WHERE id = ?').get(id);
const enLista = id => MC.listar(db).tarjetas.some(t => t.id === id && t.codigo === '5.1');
test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { await new Promise(r => server.close(r)); });

test('MSG-1: cuándo caduca la bienvenida', () => {
  const b = { creado_en: HOY + ' 18:00:00', fecha_admision: HOY };
  assert.equal(IA.bienvenidaCaducada(b, HOY), false);
  assert.equal(IA.bienvenidaCaducada({ ...b, estado_revision_tecnica:'revision_terminada' }, HOY), false); // el mismo día todavía sí
  assert.equal(IA.bienvenidaCaducada({ ...b, fecha_admision: menos(1), estado_revision_tecnica:'revision_terminada' }, HOY), true);
  assert.equal(IA.bienvenidaCaducada({ ...b, fecha_admision: menos(3) }, HOY), false);
  assert.equal(IA.bienvenidaCaducada({ ...b, fecha_admision: menos(4) }, HOY), true);
  assert.equal(IA.bienvenidaCaducada({ ...b, estado_produccion:'pintura' }, HOY), true);
  assert.equal(IA.bienvenidaCaducada({ ...b, valuacion_fecha_envio: HOY }, HOY), true);
});
test('MSG-2: atenderla en Mensajes cierra el pendiente, y al revés', async () => {
  const a = unidad(), b = unidad(), ta = bienvenida(a), tb = bienvenida(b);
  assert.ok(enLista(a)); await login('alejandra');
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'5.1', tipo:'aviso', modo:'ya_avisado' })).status, 201);
  assert.equal(T(ta).estado, 'completada'); assert.equal(enLista(a), false);
  assert.equal((await req('GET', '/api/tareas/mias')).data.find(x => x.id === tb).admite_no_aplica, true);
  assert.equal((await req('POST', `/api/tareas/${tb}/hecho`, { comentario:'Ya le escribí' })).status, 200);
  assert.equal(enLista(b), false);
});
test('MSG-3: la que ya avanzó sale sola de los dos lados y queda anotada', () => {
  const a = unidad(), t = bienvenida(a, 'vanessa');
  MC.vigilar(db); assert.equal(TA.revisarCierres(db), 0);
  db.prepare("UPDATE siniestros SET estado_produccion='pintura', estado_autorizacion='autorizada' WHERE id=?").run(a);
  TA.revisarCierres(db); MC.vigilar(db); MC.vigilar(db);
  assert.equal(T(t).estado, 'completada'); assert.match(T(t).cierre_auto, /no se envió a tiempo/);
  assert.equal(enLista(a), false);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM eventos_cliente WHERE siniestro_id=? AND tipo_evento='no_enviado:5.1'").get(a).n, 1);
  assert.ok(MC.listar(db).tarjetas.some(x => x.id === a && x.tipo === 'aviso' && x.codigo !== '5.1'), 'pide el mensaje de la etapa actual');
  assert.equal(MC.perdidosDelMes(db).no_enviados, 1);
});
test('MSG-4: si nunca se le avisó, el cliente sigue apareciendo en seguimiento', () => {
  const a = unidad({ fecha_admision: menos(10), estado_revision_tecnica:'revision_terminada' });
  const t = MC.listar(db).tarjetas.find(x => x.id === a);
  assert.equal(t && t.tipo, 'seguimiento');
});
test('MSG-5: "Ya no aplica" pide motivo; quejas, retrasos y otros pendientes no se pueden quitar', async () => {
  const a = unidad(), t = bienvenida(a, 'vanessa');
  const queja = Number(db.prepare("INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, responsable_id) VALUES (?, 'pendiente', '⭐ QUEJA llamar al cliente', 'pendiente', ?)").run(a, uid('vanessa')).lastInsertRowid);
  const otro = Number(db.prepare("INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, responsable_id) VALUES (?, 'pendiente', 'Captura el teléfono', 'pendiente', ?)").run(a, uid('alejandra')).lastInsertRowid);
  await login('vanessa');
  const mias = (await req('GET', '/api/tareas/mias')).data, lista = Array.isArray(mias) ? mias : mias.tareas || mias.pendientes;
  assert.equal(lista.find(x => x.id === t).admite_no_aplica, true); assert.equal(lista.find(x => x.id === queja).admite_no_aplica, false);
  assert.equal((await req('POST', `/api/tareas/${t}/no-aplica`, { motivo:'' })).status, 400);
  assert.equal((await req('POST', `/api/tareas/${queja}/no-aplica`, { motivo:'Ya pasó mucho' })).status, 400);
  assert.equal((await req('POST', `/api/tareas/${otro}/no-aplica`, { motivo:'Ya pasó mucho' })).status, 403);
  assert.equal((await req('POST', `/api/tareas/${t}/no-aplica`, { motivo:'Ya está en taller' })).status, 200);
  assert.match(T(t).comentario_cierre, /Ya no aplica: Ya está en taller/); assert.equal(enLista(a), false);
  const b = unidad();
  assert.equal((await req('POST', `/api/inicio-alejandra/${b}/aviso`, { codigo:'5.1', tipo:'aviso', modo:'no_aplica' })).status, 400);
  assert.equal((await req('POST', `/api/inicio-alejandra/${b}/aviso`, { codigo:'retraso', modo:'no_aplica', motivo:'porque sí' })).status, 400);
  assert.equal((await req('POST', `/api/inicio-alejandra/${b}/aviso`, { codigo:'5.1', tipo:'aviso', modo:'no_aplica', motivo:'Se le explicó en persona' })).status, 201);
  assert.equal(enLista(b), false);
  await login('admin'); const m = (await req('GET', '/api/mensajes-clientes')).data; assert.equal(m.perdidos.no_aplica, 2);
});
