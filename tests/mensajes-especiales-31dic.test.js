// 31-dic-2026: deducible, cita, pago de daños, "No mandar" y teléfono repetido (revisión de Orlando, aprobada por Roberto).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-especiales-31dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_ALEJANDRA = '2099-01-01';
const app = require('../server/index');
const db = require('../server/db');
const IA = require('../server/inicioAlejandra');
const MC = require('../server/mensajesClientes');
const ME = require('../server/mensajesEspeciales');
const PORT = 3977; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async q => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email: q + '@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200); };
const HOY = IA.hoyMX(), dia = d => new Date(Date.parse(HOY) + d * 86400000).toISOString().slice(0, 10);
let n = 0;
const unidad = (x = {}) => { n++; const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general, cliente_nombre, cliente_telefono, fecha_admision, ingreso_tipo)
  VALUES (?, 'Inbursa', 'Aveo', 'AAA111', 'Tránsito', 'Abierto', ?, ?, ?, 'circulando')`).run('ME31-' + n, 'Cliente Numero' + n, '22912340' + String(n).padStart(2, '0'), dia(-10)).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id); return id; };
const carta = id => IA.calcularInicioAlejandra(db).tarjetas.find(t => t.id === id);
const ev = (id, tipo, dias = 5) => db.prepare(`INSERT INTO eventos_cliente (siniestro_id,direccion,canal,tipo_evento,mensaje,resultado,creado_en) VALUES (?,'saliente','whatsapp',?,'x','enviado',datetime('now',?))`).run(id, tipo, `-${dias} days`);
const autorizada = { piezas_autorizadas_cambio:2, estado_autorizacion:'autorizada', requiere_refacciones:'si', valuacion_fecha_envio: dia(-9) };
test.before(async () => { ME.asegurar(db); await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { await new Promise(r => server.close(r)); });

test('ESP-1: autorizada con deducible sin confirmar pide el comprobante y luego se alterna', async () => {
  const a = unidad({ ...autorizada, deducible_aplica:1 }); ev(a, 'aviso:5.3');
  let t = carta(a); assert.equal(t.tipo, 'seguimiento'); assert.equal(t.codigo, '7.1'); assert.match(t.texto, /comprobante de pago de tu deducible/);
  await login('vanessa');
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'7.1', tipo:'seguimiento', modo:'whatsapp' })).status, 201);
  assert.equal(carta(a), undefined, 'recién escrito: no aparece');
  db.prepare("UPDATE eventos_cliente SET creado_en=datetime('now','-4 days') WHERE siniestro_id=?").run(a);
  assert.equal(carta(a).codigo, '6.2');
  const b = unidad({ ...autorizada, deducible_aplica:1, deducible_pagado_confirmado_en: HOY }); ev(b, 'aviso:5.3');
  assert.equal(carta(b).codigo, '6.2');
  const c = unidad({ ...autorizada, deducible_aplica:0 }); ev(c, 'aviso:5.3'); assert.equal(carta(c).codigo, '6.2');
});
test('ESP-2: confirmar la cita, una vez por fecha, sin pedirle agendar lo que ya tiene', async () => {
  const a = unidad({ ...autorizada, cita_fecha: dia(2) }); ev(a, 'aviso:5.3');
  require('../server/citasReparacion').asegurarEsquema(db);
  db.prepare("INSERT INTO citas_reparacion (siniestro_id, fecha, hora) VALUES (?,?, '09:30')").run(a, dia(2));
  let t = carta(a); assert.equal(t.codigo, '7.2'); assert.equal(t.tipo, 'aviso'); assert.match(t.texto, /a las 09:30 horas\. ¿Nos confirmas/);
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'7.2', tipo:'aviso', modo:'whatsapp' })).status, 201);
  assert.equal(carta(a), undefined);
  db.prepare('UPDATE siniestros SET cita_fecha=? WHERE id=?').run(dia(3), a); // cambió la cita: se confirma otra vez, sin la hora vieja
  t = carta(a); assert.equal(t.codigo, '7.2'); assert.doesNotMatch(t.texto, /a las/);
  const b = unidad({ estado_autorizacion:'autorizada', requiere_refacciones:'no', valuacion_fecha_envio: dia(-9), cita_fecha: dia(9) });
  assert.equal(carta(b), undefined, 'cita lejana: ni confirmar todavía ni "agenda tu regreso"');
  db.prepare("UPDATE siniestros SET cita_fecha='' WHERE id=?").run(b); assert.equal(carta(b).codigo, '5.7');
});
test('ESP-3: pago de daños solo si ya está autorizado y sin empezar; cada 7 días', async () => {
  const a = unidad({ ...autorizada, tipo_reparacion:'PDD' });
  assert.equal(carta(a).codigo, '7.3');
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'7.3', tipo:'seguimiento', modo:'whatsapp' })).status, 201);
  assert.equal(carta(a), undefined);
  db.prepare("UPDATE eventos_cliente SET creado_en=datetime('now','-8 days') WHERE siniestro_id=?").run(a); assert.equal(carta(a).codigo, '7.3');
  db.prepare("UPDATE siniestros SET estado_produccion='pintura', ubicacion='Piso' WHERE id=?").run(a); assert.equal(carta(a).codigo, '5.9');
  const b = unidad({ tipo_reparacion:'PDD', estado_autorizacion:'en_autorizacion', valuacion_fecha_envio: dia(-9) }); assert.notEqual(carta(b).codigo, '7.3');
});
test('ESP-4: "No mandar" pide motivo y fecha, regresa sola y no tapa retrasos ni "ya está lista"', async () => {
  const a = unidad({ ...autorizada }); ev(a, 'aviso:5.3'); assert.ok(carta(a));
  const p = d => req('POST', `/api/mensajes-clientes/${a}/pausa`, d);
  assert.equal((await p({ motivo:'', hasta: dia(5) })).status, 400);
  assert.equal((await p({ motivo:'Va a traer su unidad', hasta: HOY })).status, 400);
  assert.equal((await p({ motivo:'Va a traer su unidad', hasta: dia(31) })).status, 400);
  assert.equal((await p({ motivo:'Va a traer su unidad', hasta: dia(5) })).status, 200);
  assert.equal(carta(a), undefined);
  assert.equal((await req('GET', '/api/mensajes-clientes')).data.pausadas.find(x => x.id === a).motivo, 'Va a traer su unidad');
  db.prepare('UPDATE siniestros SET mensajes_pausa_hasta=? WHERE id=?').run(HOY, a); assert.ok(carta(a), 'el día indicado regresa');
  await p({ motivo:'Va a traer su unidad', hasta: dia(5) });
  db.prepare("UPDATE siniestros SET fecha_entrega_prevista=? WHERE id=?").run(dia(-1), a); assert.equal(carta(a).tipo, 'retraso');
  db.prepare("UPDATE siniestros SET estado_calidad='liberado' WHERE id=?").run(a); assert.equal(carta(a).codigo, '5.11');
  db.prepare("UPDATE siniestros SET fecha_entrega_prevista='', estado_calidad='' WHERE id=?").run(a);
  assert.equal((await req('POST', `/api/mensajes-clientes/${a}/reanudar`, {})).status, 200); assert.ok(carta(a));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM auditoria WHERE accion LIKE 'mensajes_pausa%' AND entidad_id=?").get(a).n, 3);
});
test('ESP-5: teléfono repetido con otro cliente', async () => {
  const a = unidad({ ...autorizada, cliente_nombre:'ESPERANZA CUETO', cliente_telefono:'229 173 1914' }), b = unidad({ ...autorizada, cliente_nombre:null, cliente_telefono:'522291731914' });
  assert.equal(carta(b).telefono_repetido[0].id, a);
  db.prepare("UPDATE siniestros SET cliente_nombre='Esperanza Cueto López' WHERE id=?").run(b);
  assert.equal(carta(b).telefono_repetido, undefined, 'misma clienta con dos unidades');
  const r = await req('POST', '/api/mensajes-clientes/telefono', { id:0, telefono:'(229) 173-1914', nombre:'Pedro Ruiz' });
  assert.equal(r.status, 200); assert.equal(r.data.repetido.length, 2);
  assert.equal((await req('POST', '/api/mensajes-clientes/telefono', { id:0, telefono:'123', nombre:'x' })).data.repetido.length, 0);
});
test('ESP-6: la vigilancia no anota como perdidos los mensajes 7.x', () => {
  const a = unidad({ ...autorizada, cita_fecha: dia(1) }); ev(a, 'aviso:5.3'); MC.vigilar(db);
  db.prepare("UPDATE siniestros SET cita_fecha='' WHERE id=?").run(a); MC.vigilar(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM eventos_cliente WHERE siniestro_id=? AND resultado='no_enviado'").get(a).n, 0);
});
test('ESP-7: el pago de daños sale siempre, aunque ya se llenó el máximo de seguimientos del día', async () => {
  for(let i = 0; i < 14; i++){ const x = unidad({ ...autorizada }); ev(x, 'aviso:5.3', 9); }
  const a = unidad({ ...autorizada, tipo_reparacion:'PDD' });
  const lista = IA.calcularInicioAlejandra(db).tarjetas.filter(t => t.tipo === 'seguimiento');
  assert.ok(lista.some(t => t.id === a));
  const normales = () => IA.calcularInicioAlejandra(db).tarjetas.filter(t => t.tipo === 'seguimiento' && t.codigo !== '7.3').length;
  const antes = normales(); assert.ok(antes <= 10);
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'7.3', tipo:'seguimiento', modo:'whatsapp' })).status, 201);
  assert.equal(normales(), antes, 'mandarlo no le quita lugar a los demás');
});
// Roberto (31-dic-2026): "Está bien que sepan que está autorizado pero parcialmente".
test('ESP-8: autorización parcial avisa que es parcial, una sola vez; al autorizar todo sale el aviso normal', async () => {
  const comp = (id, decision) => Number(db.prepare(`INSERT INTO complementos (siniestro_id, causa, fecha, pieza_operacion, decision) VALUES (?, 'No autorizado', ?, 'FARO', ?)`).run(id, HOY, decision).lastInsertRowid);
  const base = { estado_autorizacion:'parcial', valuacion_fecha_envio: dia(-9) };
  const a = unidad({ ...base, requiere_refacciones:'no' }); const ca = comp(a, 'pendiente');
  let t = carta(a); assert.equal(t.codigo, '7.4'); assert.equal(t.tipo, 'aviso'); assert.match(t.texto, /de forma parcial/); assert.ok(t.telefono);
  await login('vanessa');
  assert.equal((await req('POST', `/api/inicio-alejandra/${a}/aviso`, { codigo:'7.4', tipo:'aviso', modo:'whatsapp' })).status, 201);
  assert.equal(carta(a), undefined, 'ya se le dijo que es parcial: no se repite');
  db.prepare("UPDATE complementos SET decision='autorizado' WHERE id=?").run(ca);
  db.prepare("UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?").run(a);
  assert.equal(carta(a).codigo, '5.7', 'ya autorizaron todo: aviso normal');
  const b = unidad({ ...base, requiere_refacciones:'si', piezas_autorizadas_cambio:2 }); comp(b, 'pendiente'); assert.equal(carta(b).codigo, '7.4');
  const c = unidad({ ...base, requiere_refacciones:'no', ubicacion:'Piso', ingreso_tipo:'grua' }); assert.equal(carta(c).codigo, '7.4', 'parcial sin complemento registrado');
  const d = unidad({ ...base, requiere_refacciones:'no' }); comp(d, 'rechazado'); assert.equal(carta(d).codigo, '5.7', 'ya no hay nada por resolver');
  const e = unidad({ ...base, requiere_refacciones:'no' }); comp(e, 'pendiente'); ev(e, 'aviso:5.7', 1); assert.equal(carta(e), undefined, 'ya se le había avisado');
  const f = unidad({ ...base, requiere_refacciones:'no', estado_produccion:'pintura', ubicacion:'Piso' }); comp(f, 'pendiente'); assert.equal(carta(f).codigo, '5.9');
});
