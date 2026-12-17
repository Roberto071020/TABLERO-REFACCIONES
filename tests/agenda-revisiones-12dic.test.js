// 12-dic-2026. Orlando: "me las traslapa una con otra ... a veces solo me avisa cuando ya está el carro aquí". Roberto:
// "En sábado solo de 9 a 12 y a veces caben dos ... a menos que sea un daño fuerte"; para tránsito no siempre hay todos los datos.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-agenda-revisiones-12dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';

const app = require('../server/index');
const db = require('../server/db');
const A = require('../server/agendaRevisiones');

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
test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => server.close());

// Próximo día con ese número de día de la semana (1 = lunes, 6 = sábado), al menos 7 días adelante.
function proximo(dow){ const d = new Date(); d.setUTCDate(d.getUTCDate() + 7); while(d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
const LUNES = proximo(1), SABADO = proximo(6), DOMINGO = proximo(0);
const cita = (extra = {}) => ({ tipo:'transito', cliente_nombre:'Juan Pérez', cliente_telefono:'229 123 4567', vehiculo:'Aveo 2018 plata', fecha:LUNES, hora:'10:00', ...extra });

test('horarios: entre semana 10-2 y 3-5 cada media hora; sábado 9 a 12; domingo nada', () => {
  assert.deepEqual(A.horasDelDia(SABADO), ['09:00','09:30','10:00','10:30','11:00','11:30']);
  assert.ok(A.horasDelDia(LUNES).includes('16:30') && !A.horasDelDia(LUNES).includes('14:00'));
  assert.deepEqual(A.horasDelDia(DOMINGO), []);
});

test('tránsito: basta nombre, teléfono y vehículo; sin traslapes; daño fuerte ocupa la hora', async () => {
  const ale = await como('alejandra@serviciocristian.mx');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ cliente_nombre:'', cliente_telefono:'', vehiculo:'' }))).status, 400, 'sin ningún dato no');
  const soloTel = await ale('POST', '/api/agenda-revisiones', cita({ cliente_nombre:'', vehiculo:'', hora:'16:30' }));
  assert.equal(soloTel.status, 201, 'con solo el teléfono sí (Roberto: no siempre tenemos los datos)');
  const r1 = await ale('POST', '/api/agenda-revisiones', cita());
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita())).status, 400, 'mismo horario no');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ hora:'10:30' }))).status, 201, 'caben dos por hora');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ hora:'11:00', duracion:60 }))).status, 201, 'daño fuerte');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ hora:'11:30' }))).status, 400, 'la media hora del daño fuerte está ocupada');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ hora:'13:30', duracion:60 }))).status, 400, 'daño fuerte a la 1:30 choca con la comida');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ fecha:SABADO, hora:'12:00' }))).status, 400, 'sábado después de 12 no');
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ fecha:DOMINGO }))).status, 400, 'domingo no');
  const v = (await ale('GET', `/api/agenda-revisiones?desde=${LUNES}&dias=1`)).data;
  const h = v.dias[0].horarios;
  assert.ok(h.find(x => x.hora === '11:30').ocupado && h.find(x => x.hora === '11:30').continua);
  assert.equal(v.dias[0].libres, 14 - 5); // 16-dic-2026: entre semana ya empieza a las 9:00 (14 horarios)
});

test('Orlando agenda unidades en piso; llegó y aviso al celular de Orlando', async () => {
  const orl = await como('orlando@serviciocristian.mx'), ale = await como('alejandra@serviciocristian.mx');
  const sid = db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_autorizacion) VALUES ('PISO1','GNP','March 2018','ABC123','Piso','en_autorizacion')`).run().lastInsertRowid;
  let v = (await orl('GET', `/api/agenda-revisiones?desde=${LUNES}&dias=1`)).data;
  assert.ok(v.piso_sin_agenda.some(u => u.id === Number(sid)));
  const r = await orl('POST', '/api/agenda-revisiones', { tipo:'piso', siniestro_id:sid, fecha:LUNES, hora:'15:00' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.vehiculo, 'March 2018');
  v = (await orl('GET', `/api/agenda-revisiones?desde=${LUNES}&dias=1`)).data;
  assert.ok(!v.piso_sin_agenda.some(u => u.id === Number(sid)), 'ya agendada no sale');
  // Avisos: las de Alejandra sí, la propia de Orlando no.
  let p = A.pushOrlando(db);
  assert.ok(p.some(x => x.titulo.includes('agendada') && x.cuerpo.includes('Aveo')));
  assert.ok(!p.some(x => x.cuerpo.includes('March 2018')));
  const c1 = (await ale('GET', `/api/agenda-revisiones?desde=${LUNES}&dias=1`)).data.dias[0].citas.find(c => c.hora === '10:00');
  assert.equal((await ale('POST', `/api/agenda-revisiones/${c1.id}/accion`, { accion:'llego' })).status, 200);
  p = A.pushOrlando(db);
  assert.ok(p.some(x => x.clave === `agenda-llego-${c1.id}`));
  // No llegó -> se puede mover; el horario viejo queda libre.
  const c2 = (await ale('GET', `/api/agenda-revisiones?desde=${LUNES}&dias=1`)).data.dias[0].citas.find(c => c.hora === '10:30');
  assert.equal((await ale('POST', `/api/agenda-revisiones/${c2.id}/accion`, { accion:'no_llego' })).status, 200);
  assert.equal((await ale('POST', `/api/agenda-revisiones/${c2.id}/accion`, { accion:'reprogramar', fecha:SABADO, hora:'09:00' })).status, 200);
  assert.equal((await ale('POST', '/api/agenda-revisiones', cita({ hora:'10:30', cliente_nombre:'Otro' }))).status, 201);
});

test('solo Orlando, Alejandra y Roberto ven la agenda', async () => {
  const beto = await como('beto@serviciocristian.mx');
  assert.equal((await beto('GET', '/api/agenda-revisiones')).status, 403);
  const rob = await como('admin@serviciocristian.mx');
  assert.equal((await rob('GET', '/api/agenda-revisiones')).status, 200);
});
