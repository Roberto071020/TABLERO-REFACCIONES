// 16-dic-2026. Orlando (correo "CAMBIOS SC CONTROL") y Roberto: Lista para reparar (check de refacciones) -> cita de
// reparación en horario fijo, máximo 4 por día (+1 con motivo y quién autorizó), horario duplicado solo con motivo.
// También: Orlando cubre el área de proveedores de Dani hasta el 31-dic. Ver server/citasReparacion.js y periodoRemoto.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-citas-16dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
process.env.ORLANDO_PROVEEDORES_HASTA = hoy;

const app = require('../server/index');
const db = require('../server/db');
const C = require('../server/citasReparacion');
const A = require('../server/asistencia');

const PORT = 3992, BASE = 'http://localhost:' + PORT;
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
function crear(numero, extra = {}){
  const c = Object.assign({ numero, aseguradora:'GNP', vehiculo:'Aveo 2020', placas:'P-' + numero, cliente_nombre:'Cliente ' + numero,
    cliente_telefono:'2291234567', ingreso_tipo:'circulando', ubicacion:'Tránsito', requiere_refacciones:'si' }, extra);
  const k = Object.keys(c);
  return Number(db.prepare(`INSERT INTO siniestros (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map(x => c[x])).lastInsertRowid);
}
function piezas(id, total, recibidas){
  const p = Number(db.prepare(`INSERT INTO pedidos (numero, siniestro_id) VALUES (?, ?)`).run('PED-' + id, id).lastInsertRowid);
  for(let i = 0; i < total; i++) db.prepare(`INSERT INTO piezas (pedido_id, descripcion, estatus) VALUES (?,?,?)`).run(p, 'Pieza ' + i, i < recibidas ? 'Recibida físicamente' : 'Asignada');
}
// Próximo martes (hay 4 horarios fijos)
function proximoDia(dow){ let t = Date.parse(hoy) + 86400000; while(new Date(t).getUTCDay() !== dow) t += 86400000; return new Date(t).toISOString().slice(0, 10); }

test.before(async () => {
  await new Promise(r => { server = app.listen(PORT, r); });
  db.prepare(`UPDATE usuarios SET password_hash = ?`).run(require('bcryptjs').hashSync(PASS, 4));
  for(const u of db.prepare('SELECT id, nombre FROM usuarios').all()){
    db.prepare(`INSERT OR IGNORE INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local, retardo) VALUES (?,?,?,?,0)`).run(u.id, u.nombre, A.ahoraMX().fecha, '08:50');
  }
});
test.after(() => { server.close(); });

test('CR-1: al 90% de piezas se le recuerda a refacciones (no a Ale)', () => {
  const id = crear('CR-1'); piezas(id, 10, 9);
  require('../server/utils').verificarReingreso90Porciento(db);
  const t = db.prepare(`SELECT * FROM tareas WHERE siniestro_id=? AND estado='pendiente'`).all(id);
  assert.equal(t.length, 1); assert.equal(t[0].disparador, 'revisar_lista_reparar');
  assert.equal(t[0].responsable_id, db.prepare(`SELECT id FROM usuarios WHERE rol='operativo' ORDER BY id LIMIT 1`).get().id);
  require('../server/utils').verificarReingreso90Porciento(db);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM tareas WHERE siniestro_id=? AND estado='pendiente'`).get(id).n, 1, 'no se duplica');
});

test('CR-2: Dani marca "Lista para reparar" -> a Ale le sale "Agendar reingreso"; con faltantes la nota es obligatoria', async () => {
  const id = crear('CR-2'); piezas(id, 4, 3);
  const dani = await como('daniela@serviciocristian.mx');
  const pr = await dani('GET', '/api/citas-reparacion/por-revisar');
  assert.ok(pr.data.unidades.some(u => u.id === id && u.pct === 75));
  let r = await dani('POST', `/api/citas-reparacion/lista/${id}`, { tipo:'parcial' });
  assert.equal(r.status, 400);
  r = await dani('POST', `/api/citas-reparacion/lista/${id}`, { tipo:'parcial', nota:'Falta emblema, no detiene' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.tarea_ale);
  const ale = await como('alejandra@serviciocristian.mx');
  const ini = await ale('GET', '/api/inicio-alejandra');
  assert.ok(ini.data.tarjetas.some(t => t.id === id && t.tipo === 'reingreso'), 'a Ale le sale para agendar');
  const ag = await ale('GET', '/api/citas-reparacion');
  assert.ok(ag.data.por_agendar.some(u => u.id === id));
  // Ale no puede marcar lista (es de refacciones)
  assert.equal((await ale('POST', `/api/citas-reparacion/lista/${id}`, { tipo:'completas' })).status, 403);
});

test('CR-3: horarios fijos, 4 por día, la 5a con motivo y quién autorizó; horario duplicado con motivo', async () => {
  const martes = proximoDia(2);
  const ale = await como('alejandra@serviciocristian.mx');
  const hs = C.horariosDe(martes);
  assert.equal(hs.length, 4);
  const ids = [1,2,3,4,5,6].map(i => crear('CR-3-' + i));
  let r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[0], fecha: martes, hora: '08:15' });
  assert.equal(r.status, 400, 'fuera de horario fijo');
  for(let i = 0; i < 3; i++){
    r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[i], fecha: martes, hora: hs[i] });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[3], fecha: martes, hora: hs[0] });
  assert.equal(r.status, 400); assert.equal(r.data.codigo, 'REQUIERE_DUPLICAR');
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[3], fecha: martes, hora: hs[3] });
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT cita_fecha, cita_hora FROM siniestros WHERE id=?').get(ids[3]).cita_hora, hs[3]);
  // 5a cita: motivo + autorizó (y como duplica horario, el mismo motivo lo explica)
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[4], fecha: martes, hora: hs[1], motivo:'Cliente de Roberto Marín' });
  assert.equal(r.status, 400); assert.equal(r.data.codigo, 'REQUIERE_EXTRA');
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[4], fecha: martes, hora: hs[1], motivo:'Cliente de Roberto Marín', autorizo:'Roberto' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.extra, true); assert.equal(r.data.duplicada, true);
  // 6a: día lleno
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[5], fecha: martes, hora: hs[2], motivo:'x', autorizo:'y' });
  assert.equal(r.status, 400); assert.equal(r.data.codigo, 'DIA_LLENO');
  // Beto ve la agenda
  const beto = await como('beto@serviciocristian.mx');
  const ag = await beto('GET', '/api/citas-reparacion');
  const dia = ag.data.dias.find(d => d.fecha === martes);
  assert.equal(dia.total, 5);
  // Reprogramar cancela la anterior; cancelar pide motivo
  r = await ale('POST', '/api/citas-reparacion', { siniestro_id: ids[0], fecha: proximoDia(3), hora: '09:00' });
  assert.equal(r.status, 200); assert.equal(r.data.previas_canceladas, 1);
  const cita = db.prepare(`SELECT id FROM citas_reparacion WHERE siniestro_id=? AND estado='agendada'`).get(ids[0]);
  assert.equal((await ale('POST', `/api/citas-reparacion/${cita.id}/cancelar`, {})).status, 400);
  assert.equal((await ale('POST', `/api/citas-reparacion/${cita.id}/cancelar`, { motivo:'El cliente pidió cambiar' })).status, 200);
  assert.equal(db.prepare('SELECT cita_fecha FROM siniestros WHERE id=?').get(ids[0]).cita_fecha, null);
});

test('CR-4: domingo no hay citas', async () => {
  const ale = await como('alejandra@serviciocristian.mx');
  const id = crear('CR-4');
  const r = await ale('POST', '/api/citas-reparacion', { siniestro_id: id, fecha: proximoDia(0), hora: '09:00' });
  assert.equal(r.status, 400);
});

test('CR-5: Orlando cubre el área de proveedores de Dani (hasta la fecha), y marca Lista para reparar', async () => {
  const orl = await como('orlando@serviciocristian.mx');
  const me = await orl('GET', '/api/auth/me');
  assert.equal(me.data.user.cubre_proveedores, true);
  assert.equal((await orl('GET', '/api/inicio-daniela')).status, 200);
  assert.equal((await orl('GET', '/api/carga-masiva/lotes')).status, 200);
  const id = crear('CR-5'); piezas(id, 2, 2);
  const r = await orl('POST', `/api/citas-reparacion/lista/${id}`, { tipo:'completas' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  // Vanessa no
  const vane = await como('vanessa@serviciocristian.mx');
  assert.equal((await vane('GET', '/api/inicio-daniela')).status, 403);
  assert.equal(require('../server/periodoRemoto').cubreProveedores(usuario('orlando@serviciocristian.mx'), '2027-01-01'), false, 'después de la fecha ya no');
});
