// 10-dic-2026. Orlando: "¿si le pongo HECHO a esto, te afecta a ti también?". Roberto: "Necesito los comentarios y que
// el sistema lo revise solo".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-pendientes-cierre-10dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';

const app = require('../server/index');
const db = require('../server/db');
const TA = require('../server/tareasAuto');

const PORT = 3990, BASE = 'http://localhost:' + PORT;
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

const uid = e => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(e).id;
const nuevaUnidad = (n, extra = '') => db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, estado_autorizacion${extra ? ',' + extra.split('=')[0] : ''}) VALUES (?,?,?,?,?${extra ? ',?' : ''})`)
  .run(...[n, 'GNP', 'Unidad ' + n, n, 'en_autorizacion'].concat(extra ? [extra.split('=')[1]] : [])).lastInsertRowid;
const tarea = (sid, rid, d, creado = '2026-12-09 10:00:00') => db.prepare(`INSERT INTO tareas (siniestro_id, descripcion, responsable_id, creado_en) VALUES (?,?,?,?)`).run(sid, d, rid, creado).lastInsertRowid;
const audit = (sid, campo, v, fecha) => db.prepare(`INSERT INTO auditoria (entidad_tipo, entidad_id, accion, campo, valor_nuevo, usuario_nombre, fecha) VALUES ('siniestro',?,'edicion',?,?,'x',?)`).run(sid, campo, v, fecha);

test('Hecho pide comentario y Roberto lo ve en "Hechos hoy"', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const s = nuevaUnidad('H1');
  const t = tarea(s, uid('orlando@serviciocristian.mx'), 'URGE: mandar carta diagnóstico al valuador');
  assert.equal((await orl('POST', `/api/tareas/${t}/hecho`, {})).status, 400, 'sin comentario no');
  assert.equal((await orl('POST', `/api/tareas/${t}/hecho`, { comentario:'Mandé la carta a las 10:30' })).status, 200);
  const h = (await rob('GET', '/api/tareas/equipo/hechos')).data;
  assert.ok(h.some(x => x.id === Number(t) && x.comentario_cierre === 'Mandé la carta a las 10:30'));
});

test('los seguimientos no se cierran a mano: se actualizan y pasan al siguiente día hábil', async () => {
  const orl = await como('orlando@serviciocristian.mx');
  const s = nuevaUnidad('S1');
  const t = tarea(s, uid('orlando@serviciocristian.mx'), 'Seguimiento con GNP: complemento regresado, esperando respuesta.');
  const mias = (await orl('GET', '/api/tareas/mias')).data;
  assert.equal(mias.find(x => x.id === Number(t)).clase, 'seguimiento');
  assert.equal((await orl('POST', `/api/tareas/${t}/hecho`, { comentario:'ya hablé con GNP' })).status, 400);
  const r = await orl('POST', `/api/tareas/${t}/actualizar`, { texto:'Cristian dice que mañana lo autoriza' });
  assert.equal(r.status, 200);
  assert.match(r.data.fecha_limite, /^\d{4}-\d{2}-\d{2}$/);
  const fila = (await orl('GET', '/api/tareas/mias')).data.find(x => x.id === Number(t));
  assert.equal(fila.ultima_nota.texto, 'Cristian dice que mañana lo autoriza');
  assert.equal(fila.fecha_limite, r.data.fecha_limite);
});

test('cierre automático: autorizada, fecha puesta, entrega registrada, piezas recibidas; no si el cambio fue antes', () => {
  const orl = uid('orlando@serviciocristian.mx'), beto = uid('beto@serviciocristian.mx'), ale = uid('alejandra@serviciocristian.mx'), dani = uid('daniela@serviciocristian.mx');
  // seguimiento: autorizada después del pendiente
  const a = nuevaUnidad('A1'); const ta = tarea(a, orl, 'Seguimiento con GNP: por autorizar');
  db.prepare("UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?").run(a); audit(a, 'estado_autorizacion', 'autorizada', '2026-12-09 15:00:00');
  // seguimiento: ya estaba autorizada ANTES del pendiente (complemento) -> no se cierra
  const b = nuevaUnidad('B1'); const tb = tarea(b, orl, 'Seguimiento con Mapfre: complemento por aprobar');
  db.prepare("UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?").run(b); audit(b, 'estado_autorizacion', 'autorizada', '2026-12-01 15:00:00');
  // Beto: fecha de entrega
  const c = nuevaUnidad('C1'); const tc = tarea(c, beto, 'Poner fecha de entrega.');
  db.prepare("UPDATE siniestros SET fecha_entrega_prevista='2026-12-18' WHERE id=?").run(c); audit(c, 'fecha_entrega_prevista', '2026-12-18', '2026-12-09 16:00:00');
  // Alejandra: entrega
  const d = nuevaUnidad('D1'); const td = tarea(d, ale, 'Confirmar si ya se entregó. Si sí, registrar la entrega con su fecha.');
  db.prepare("UPDATE siniestros SET fecha_entrega_real='2026-12-09' WHERE id=?").run(d);
  // Daniela: piezas
  const e = nuevaUnidad('E1'); const te = tarea(e, dani, 'Recibir las piezas que ya llegaron.');
  const ped = db.prepare("INSERT INTO pedidos (siniestro_id, numero) VALUES (?, 'P1')").run(e).lastInsertRowid;
  db.prepare("INSERT INTO piezas (pedido_id, descripcion, estatus, fecha_recepcion) VALUES (?, 'Faro', 'Recibida físicamente', '2026-12-09')").run(ped);
  const pz2 = db.prepare("INSERT INTO piezas (pedido_id, descripcion, estatus) VALUES (?, 'Fascia', 'Entregada por proveedor')").run(ped).lastInsertRowid;
  // acción normal: no se toca
  const tf = tarea(nuevaUnidad('F1'), orl, 'URGE: carta diagnóstico');

  TA.revisarCierres(db);
  const est = id => db.prepare('SELECT estado, cierre_auto FROM tareas WHERE id=?').get(id);
  assert.equal(est(ta).estado, 'completada'); assert.match(est(ta).cierre_auto, /autorizó/);
  assert.equal(est(tb).estado, 'pendiente', 'ya estaba autorizada antes: no se cierra');
  assert.equal(est(tc).estado, 'completada'); assert.match(est(tc).cierre_auto, /18\/12\/2026/);
  assert.equal(est(td).estado, 'completada');
  assert.equal(est(te).estado, 'pendiente', 'todavía falta una pieza');
  assert.equal(est(tf).estado, 'pendiente');
  db.prepare("UPDATE piezas SET estatus='Recibida físicamente', fecha_recepcion='2026-12-10' WHERE id=?").run(pz2);
  TA.revisarCierres(db);
  assert.equal(est(te).estado, 'completada');
});

test('siguiente día hábil se salta el fin de semana', () => {
  assert.equal(TA.siguienteDiaHabil(new Date('2026-12-11T16:00:00Z')), '2026-12-14'); // viernes -> lunes
  assert.equal(TA.siguienteDiaHabil(new Date('2026-12-10T16:00:00Z')), '2026-12-11');
});

// 12-dic-2026. Alejandra: avisos de unidades ya entregadas o No reparar seguían en su tablero.
test('cualquier pendiente se cierra solo si la unidad se entregó o se archivó después; los posteriores siguen', () => {
  const ale = uid('alejandra@serviciocristian.mx');
  const g = nuevaUnidad('G1'); const tg = tarea(g, ale, 'Enviar mensaje inicial: explicar el proceso y confirmar datos de recepción con el cliente.', '2026-09-10 10:00:00');
  db.prepare("UPDATE siniestros SET fecha_entrega_real='2026-10-02' WHERE id=?").run(g);
  const gar = tarea(g, ale, 'Garantía: citar al cliente para el reingreso.', '2026-12-05 10:00:00'); // después de la entrega
  const h = nuevaUnidad('H2'); const th = tarea(h, ale, 'Enviar mensaje inicial: explicar el proceso.', '2026-11-20 10:00:00');
  db.prepare("UPDATE siniestros SET archivado=1, estatus_general='No reparar', no_reparar_en='2026-11-27 17:20:31' WHERE id=?").run(h);
  const pt = nuevaUnidad('P2'); db.prepare("UPDATE siniestros SET archivado=1, estatus_general='Pérdida total' WHERE id=?").run(pt);
  audit(pt, 'archivado', '1', '2026-12-09 19:00:00');
  const tpt = tarea(pt, ale, 'Pérdida total: coordinar el retiro de la unidad.', '2026-12-09 19:30:00');
  TA.revisarCierres(db);
  const est = id => db.prepare('SELECT estado, cierre_auto FROM tareas WHERE id=?').get(id);
  assert.equal(est(tg).estado, 'completada'); assert.match(est(tg).cierre_auto, /se entregó el 02\/10\/2026/);
  assert.equal(est(gar).estado, 'pendiente', 'la garantía es posterior a la entrega');
  assert.equal(est(th).estado, 'completada'); assert.match(est(th).cierre_auto, /No reparar/);
  assert.equal(est(tpt).estado, 'pendiente', 'el retiro de la PT es posterior');
});
