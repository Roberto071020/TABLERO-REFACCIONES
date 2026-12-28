// 28-dic-2026: festivos y horario del sábado, justificar faltas, archivar con motivo y no cerrar pendientes sin hacerlos.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-28dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.CLAUDE_TOKEN = 'prueba-28dic';
const app = require('../server/index');
const db = require('../server/db');
const DL = require('../server/diasLaborales');
const A = require('../server/asistencia');
const TA = require('../server/tareasAuto');
const push = require('../server/push');
const { aplicar, analizar } = require('../server/actualizacionUnidades');
const { enviarAvisoReportes } = require('../server/avisoReportes');
const PORT = 3974; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async q => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email: q + '@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200); };
const uid = q => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(q + '@serviciocristian.mx').id;
const mx = (dia, h) => new Date(`${dia}T${h}:00-06:00`);
let n = 0;
const unidad = (x = {}) => { const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general) VALUES (?, 'GNP', 'March', 'AAA111', 'Piso', 'Abierto')`).run('F28-' + (++n)).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id); return id; };
const tarea = (sid, quien, d) => Number(db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, responsable_id) VALUES (?, 'pendiente', ?, 'pendiente', ?)`).run(sid, d, uid(quien)).lastInsertRowid);
const estado = id => db.prepare('SELECT estado FROM tareas WHERE id = ?').get(id).estado;
const S = id => db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id);

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { await new Promise(r => server.close(r)); });

test('FEST-1: festivos oficiales calculados por año', () => {
  assert.deepEqual(Object.keys(DL.festivosDe(2027)).sort(), ['2027-01-01','2027-02-01','2027-03-15','2027-05-01','2027-09-16','2027-11-15','2027-12-25']);
  assert.equal(DL.festivo('2026-11-16'), 'Día de la Revolución');
  assert.equal(DL.festivo('2030-10-01'), 'Cambio de Gobierno Federal');
  assert.equal(DL.festivo('2026-12-24'), null);
});
test('FEST-2: no hay avisos en festivo, domingo ni el sábado después de las 2', () => {
  assert.equal(push.enHorarioLaboral(mx('2026-12-25', '11:00')), false);
  assert.equal(push.enHorarioLaboral(mx('2026-12-27', '11:00')), false);
  assert.equal(push.enHorarioLaboral(mx('2026-12-26', '13:59')), true);
  assert.equal(push.enHorarioLaboral(mx('2026-12-26', '14:00')), false);
  assert.equal(push.enHorarioLaboral(mx('2026-12-28', '18:59')), true);
  assert.equal(TA.siguienteDiaHabil(mx('2026-12-24', '12:00')), '2026-12-28'); // salta 25 (festivo), sábado y domingo
  assert.equal(require('../server/utils').sumarDiasHabiles('2026-12-31', 1), '2027-01-04');
  assert.equal(require('../server/mensajesClientes').horasLaborales(mx('2026-12-24', '18:00'), mx('2026-12-26', '10:00')), 2);
});
test('FEST-3: reportes: nada en festivo; sábado sale a las 12:55 y nunca a las 3', async () => {
  push.asegurarTablas(db);
  db.prepare(`INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth) VALUES (?, 'https://push.example/1', 'k', 'a')`).run(uid('admin'));
  const e = []; const enviar = async (s, p) => { e.push(JSON.parse(p).titulo); };
  for(const h of ['07:30', '14:56']) await enviarAvisoReportes(db, { ahora: mx('2026-12-25', h), enviar });
  await enviarAvisoReportes(db, { ahora: mx('2026-12-26', '14:56'), enviar });
  assert.deepEqual(e, []);
  await enviarAvisoReportes(db, { ahora: mx('2027-01-02', '12:56'), enviar });
  assert.deepEqual(e, ['⏱️ Corte del sábado listo']);
  await enviarAvisoReportes(db, { ahora: mx('2027-01-04', '12:56'), enviar });
  assert.equal(e.length, 1);
  await enviarAvisoReportes(db, { ahora: mx('2027-01-04', '14:56'), enviar });
  assert.equal(e[1], '⏱️ Corte de las 3 listo');
  assert.match(DL.motivoSinReporte('corte', mx('2026-12-26', '15:00')), /ya cerró/);
  assert.match(DL.motivoSinReporte('arranque', mx('2026-12-25', '07:20')), /Navidad/);
  assert.equal(DL.motivoSinReporte('arranque', mx('2026-12-26', '07:20')), null);
  assert.match(require('../server/corteTarde').calcularCorteTarde(db, mx('2027-01-02', '12:56')).texto, /CORTE DEL SÁBADO/);
});
test('FEST-4: en festivo no se agenda', () => {
  assert.throws(() => require('../server/agendaRevisiones').agendar(db, { fecha:'2027-05-01', hora:'10:00', cliente_nombre:'X' }, null, mx('2027-04-01', '10:00')), /festivo oficial/);
  assert.deepEqual(require('../server/citasReparacion').horariosDe('2027-02-01'), []);
});
const entrada = (q, f, h) => db.prepare(`INSERT INTO asistencia (usuario_id, fecha, hora_local) VALUES (?,?,?)`).run(uid(q), f, h);
test('JUST-1: festivo no cuenta y lo justificado sale del conteo sin cortar la racha', async () => {
  entrada('alejandra', '2027-01-01', '10:30'); // fue a trabajar en festivo
  for(const f of ['2027-01-04','2027-01-05','2027-01-06','2027-01-07']) entrada('alejandra', f, '08:50');
  entrada('orlando', '2027-01-04', '08:55'); entrada('orlando', '2027-01-06', '09:40'); entrada('orlando', '2027-01-07', '08:55');
  const de = () => A.conteoMes(db, '2027-01', '2027-01-08').personas.find(p => p.usuario_id === uid('orlando'));
  assert.equal(A.conteoMes(db, '2027-01', '2027-01-08').dias_laborales, 4);
  assert.deepEqual([de().faltas, de().retardos], [1, 1]);
  assert.equal(A.racha(db, uid('orlando'), '2027-01-07'), 1);
  await login('orlando');
  assert.equal((await req('POST', '/api/asistencia/justificar', { usuario_id: uid('orlando'), fecha:'2027-01-05', motivo:'Permiso' })).status, 403);
  await login('admin');
  assert.equal((await req('POST', '/api/asistencia/justificar', { usuario_id: uid('orlando'), fecha:'2027-01-05', motivo:'' })).status, 400);
  assert.equal((await req('POST', '/api/asistencia/justificar', { usuario_id: uid('orlando'), fecha:'2027-01-01', motivo:'Permiso' })).status, 400);
  const r = await req('POST', '/api/asistencia/justificar', { usuario_id: uid('orlando'), fecha:'2027-01-05', hasta:'2027-01-06', motivo:'Cita médica' });
  assert.equal(r.status, 200); assert.equal(r.data.dias.length, 2);
  assert.deepEqual([de().faltas, de().retardos, de().total_faltas, de().justificadas.length], [0, 0, 0, 2]);
  assert.equal(A.racha(db, uid('orlando'), '2027-01-07'), 2);
  assert.equal((await req('DELETE', '/api/asistencia/justificar/' + de().justificadas[0].id)).status, 200);
  assert.equal(de().faltas, 1);
  assert.deepEqual(A.semanaPerfecta(db, '2027-01-11').nombres, ['Alejandra']);
});
test('JUST-2: en festivo el tablero no pide registrar la entrada', () => {
  const u = { rol:'orlando' };
  assert.equal(A.debeRegistrarHoy(u, '2026-12-25'), false);
  assert.equal(A.debeRegistrarHoy(u, '2026-12-28'), true);
});
test('ARCH-1: el importador no archiva sin MOTIVO y lo guarda según el caso', () => {
  const T = (id, m) => `SINIESTRO\tARCHIVAR${m === undefined ? '' : '\tMOTIVO'}\n${S(id).numero}\tSI${m === undefined ? '' : '\t' + m}`;
  const a = unidad(), b = unidad(), c = unidad(), d = unidad({ fecha_entrega_real:'2026-12-01' });
  assert.match(analizar(db, T(a)).filas[0].errores.join(), /MOTIVO/);
  aplicar(db, T(a, 'No reparar: el cliente decidió no repararla'), null);
  assert.deepEqual([S(a).archivado, S(a).estatus_general, S(a).no_reparar_por], [1, 'No reparar', 'Roberto']);
  aplicar(db, T(b, 'Pérdida total'), null); assert.equal(S(b).estatus_general, 'Pérdida total');
  aplicar(db, T(c, 'Pago de daños, no se repara aquí'), null);
  assert.deepEqual([S(c).estatus_general, S(c).archivado_motivo], ['Archivada', 'Pago de daños, no se repara aquí']);
  aplicar(db, T(d), null); assert.equal(S(d).archivado, 1);
  aplicar(db, `SINIESTRO\tUBICACION\n${S(c).numero}\tPISO`, null);
  assert.deepEqual([S(c).archivado, S(c).estatus_general, S(c).archivado_motivo], [0, 'Abierto', null]);
});
test('ARCH-2: la archivada sin motivo (caso Tiida) ya se puede marcar, sin cerrarle sus pendientes', async () => {
  const a = unidad({ archivado:1, archivado_en:'2026-12-20 10:00:00' }), b = unidad({ archivado:1, archivado_en:'2026-12-20 10:00:00' }), c = unidad();
  const t = tarea(a, 'alejandra', 'Avisar al cliente que pase por su unidad');
  await login('alejandra');
  assert.equal((await req('POST', `/api/siniestros/${b}/archivar`, { tipo:'otro', motivo:'Cancelada' })).status, 403);
  assert.equal((await req('POST', `/api/siniestros/${a}/no-reparar`, { motivo:'La clienta no la repara' })).status, 200);
  assert.equal(S(a).estatus_general, 'No reparar'); TA.revisarCierres(db); assert.equal(estado(t), 'pendiente');
  await login('admin');
  assert.equal((await req('POST', `/api/siniestros/${b}/archivar`, { motivo:'Cancelada' })).status, 400);
  assert.equal((await req('POST', `/api/siniestros/${b}/archivar`, { tipo:'otro', motivo:'' })).status, 400);
  assert.equal((await req('POST', `/api/siniestros/${b}/archivar`, { tipo:'otro', motivo:'Pago de daños' })).status, 200);
  assert.equal((await req('POST', `/api/siniestros/${c}/archivar`, { tipo:'perdida_total', motivo:'Lo determinó GNP' })).status, 200);
  assert.deepEqual([S(c).archivado, S(c).estatus_general], [1, 'Pérdida total']);
  assert.equal((await req('PATCH', `/api/siniestros/${b}/desarchivar`, {})).status, 200);
  assert.deepEqual([S(b).estatus_general, S(b).archivado_motivo], ['Abierto', null]);
});
test('CIERRE-1: teléfono del March: no se cierra hasta que esté capturado', async () => {
  const u = unidad(), t = tarea(u, 'alejandra', 'March 2018 blanco: captura el teléfono de Laura Castillo en el tablero; sigue vacío');
  await login('alejandra');
  const r = await req('POST', `/api/tareas/${t}/hecho`, { comentario:'Ya quedó', forzar:true });
  assert.equal(r.status, 409); assert.match(r.data.error, /teléfono/); assert.equal(r.data.puede_forzar, false);
  assert.equal((await req('PATCH', `/api/tareas/${t}`, { estado:'completada', comentario:'Ya quedó' })).status, 409);
  assert.equal((await req('POST', `/api/tareas/${t}/actualizar`, { texto:'No contesta el ajustador' })).status, 200);
  assert.equal(estado(t), 'en_proceso');
  db.prepare("UPDATE siniestros SET cliente_telefono='229 123 4567' WHERE id=?").run(u);
  assert.equal((await req('POST', `/api/tareas/${t}/hecho`, { comentario:'Ya quedó' })).status, 200);
});
test('CIERRE-2: fecha de entrega (HR-V), piezas y entrega', () => {
  const f = (sid, quien, d) => TA.faltaParaCerrar(db, db.prepare('SELECT t.*, u.rol responsable_rol FROM tareas t JOIN usuarios u ON u.id=t.responsable_id WHERE t.id=?').get(tarea(sid, quien, d)), '2026-12-28');
  const u = unidad(), dF = 'HR-V: está en mecánica y sigue sin fecha de entrega. Ponla hoy en el tablero';
  assert.match(f(u, 'beto', dF), /sin fecha/);
  db.prepare("UPDATE siniestros SET fecha_entrega_prevista='2026-12-20' WHERE id=?").run(u); assert.match(f(u, 'beto', dF), /venció/);
  db.prepare("UPDATE siniestros SET fecha_entrega_prevista='2027-01-05' WHERE id=?").run(u); assert.equal(f(u, 'beto', dF), null);
  assert.equal(f(unidad({ ubicacion:'Tránsito' }), 'beto', dF), null);
  assert.match(f(u, 'alejandra', 'La unidad se entregó el sábado: registrar la entrega en el tablero'), /entrega sigue/);
  const p = Number(db.prepare(`INSERT INTO pedidos (siniestro_id, numero) VALUES (?, 'P28')`).run(u).lastInsertRowid);
  const z = Number(db.prepare(`INSERT INTO piezas (pedido_id, descripcion, estatus) VALUES (?, 'Sensor', 'Pendiente')`).run(p).lastInsertRowid);
  assert.match(f(u, 'daniela', 'Llegaron piezas: márcalas como recibidas en el tablero'), /ninguna pieza/);
  db.prepare("UPDATE piezas SET estatus='Recibida físicamente', fecha_recepcion='2099-01-01' WHERE id=?").run(z);
  assert.equal(f(u, 'daniela', 'Llegaron piezas: márcalas como recibidas en el tablero'), null);
  assert.equal(f(u, 'beto', 'Pide hoy en patio que desmonten las placas y entrégalas en oficina a Ale'), null);
  assert.equal(f(unidad(), 'vanessa', 'Avísale a Laura que GNP ya autorizó su reparación'), null);
  assert.match(f(unidad(), 'daniela', 'Falta cargar el pedido de Inpart en el tablero'), /sin pedido/);
});
test('CIERRE-3: Roberto ve qué falta y puede cerrarlo de todos modos', async () => {
  const t = tarea(unidad(), 'alejandra', 'Captura el teléfono del cliente');
  await login('admin');
  const r = await req('POST', `/api/tareas/${t}/hecho`, { comentario:'Ya no aplica' });
  assert.equal(r.status, 409); assert.equal(r.data.puede_forzar, true);
  assert.equal((await req('POST', `/api/tareas/${t}/hecho`, { comentario:'Ya no aplica', forzar:true })).status, 200);
});
