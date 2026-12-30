// 30-dic-2026: solicitud del equipo -- cargas de admisión, permisos de Vanessa, ubicación y Excel de pendientes.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-solicitud-30dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_ALEJANDRA = '2099-01-01';
const app = require('../server/index');
const db = require('../server/db');
const M = require('../server/misPendientes');
const { partes } = require('../server/vehiculoPartes');
const PORT = 3978; let server, cookie = '';
const req = async (method, url, body) => {
  const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
  const r = await fetch('http://localhost:' + PORT + url, { method, headers:h, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
  const buf = Buffer.from(await r.arrayBuffer()); let data = null; try{ data = JSON.parse(buf); }catch(e){}
  return { status: r.status, data, buf, headers: r.headers };
};
const login = async q => { cookie = ''; assert.equal((await req('POST', '/api/auth/login', { email: q + '@serviciocristian.mx', password:'ServicioCristian2026!' })).status, 200); };
const usuario = q => db.prepare('SELECT * FROM usuarios WHERE email = ?').get(q + '@serviciocristian.mx');
let n = 0;
const unidad = (x = {}) => { const id = Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estatus_general, cliente_nombre) VALUES (?, 'GNP', 'SONIC ROJO 2015 ', 'L82ACU', 'Piso', 'Abierto', 'Ana')`).run('426410662800076' + (++n)).lastInsertRowid);
  for(const [k, v] of Object.entries(x)) db.prepare(`UPDATE siniestros SET ${k} = ? WHERE id = ?`).run(v, id); return id; };
const paraRevisar = { fecha_hora_disponible_revision:'2026-12-28 17:00:00' };
db.prepare(`UPDATE usuarios SET password_hash = (SELECT password_hash FROM usuarios WHERE email='beto@serviciocristian.mx') WHERE email='daniela@serviciocristian.mx'`).run();
test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { await new Promise(r => server.close(r)); });

test('SOL-1: orden de admisión e inventario solo si faltan; a la que circula no se le pide inventario', async () => {
  const piso = unidad(paraRevisar), circula = unidad({ ...paraRevisar, ubicacion:'Tránsito', ingreso_tipo:'circulando' }), lista = unidad(paraRevisar);
  for(const t of ['orden_admision', 'inventario_fisico']) db.prepare(`INSERT INTO archivos (entidad_tipo, entidad_id, tipo, nombre_original, nombre_almacenado, subido_por) VALUES ('siniestro', ?, ?, 'x.pdf', 'x.pdf', 1)`).run(lista, t);
  for(const q of ['orlando', 'vanessa']){
    await login(q);
    const r = (await req('GET', '/api/inicio-orlando')).data.revisar, de = id => r.find(x => x.siniestro_id === id);
    assert.deepEqual([de(piso).falta_orden, de(piso).falta_inventario], [q === 'orlando', true]); // la de piso ya la subió Orlando cuando entra Vanessa
    assert.deepEqual([de(circula).falta_orden, de(circula).falta_inventario], [true, false]);
    assert.deepEqual([de(lista).falta_orden, de(lista).falta_inventario], [false, false]);
    const fd = new FormData(), id = q === 'orlando' ? piso : circula;
    fd.append('entidad_tipo', 'siniestro'); fd.append('entidad_id', String(id)); fd.append('tipo', 'orden_admision');
    fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n%%EOF')], { type:'application/pdf' }), 'orden.pdf');
    const s = await fetch(`http://localhost:${PORT}/api/archivos`, { method:'POST', headers:{ Cookie: cookie }, body: fd });
    assert.ok(s.ok, q + ' puede subir la orden de admisión');
    assert.equal((await req('GET', '/api/inicio-orlando')).data.revisar.find(x => x.siniestro_id === id).falta_orden, false);
  }
});
test('SOL-2: Vanessa puede lo de Orlando, menos valuar', async () => {
  const id = unidad(paraRevisar);
  await login('vanessa');
  assert.equal((await req('PATCH', '/api/siniestros/' + id, { estado_revision_tecnica:'en_revision' })).status, 200);
  assert.equal((await req('PATCH', '/api/siniestros/' + id, { fecha_entrega_prevista:'2027-01-10' })).status, 200);
  assert.ok((await req('POST', '/api/complementos', { siniestro_id: id, causa:'Daño oculto', pieza_operacion:'Marco radiador' })).status < 300);
  for(const c of [{ estado_autorizacion:'autorizada' }, { valuacion_fecha_envio:'2026-12-30' }, { estado_valuacion:'enviada' }])
    assert.equal((await req('PATCH', '/api/siniestros/' + id, c)).status, 403, JSON.stringify(c));
  const ana = unidad({ aseguradora:'ANA', sistema_valuacion:'BDEO', estado_autorizacion:'autorizada' });
  assert.equal((await req('PATCH', `/api/siniestros/${ana}/enviar-expediente-completo`, {})).status, 403);
  assert.equal((await req('PATCH', '/api/siniestros/' + id, { cita_fecha:'2027-01-05' })).status, 200, 'conserva lo suyo');
});
test('SOL-3: ubicación de cada unidad', async () => {
  const a = unidad(), b = unidad({ ubicacion:'Tránsito' }), c = unidad({ archivado:1 });
  await login('beto');
  const u = (await req('GET', '/api/siniestros/ubicaciones')).data;
  assert.equal(u[a], 'En piso'); assert.equal(u[b], 'Circulando'); assert.equal(u[c], undefined);
});
test('SOL-4: marca, tipo, modelo y color', () => {
  const p = (v, a) => { const x = partes(v, a); return [x.marca, x.tipo, x.modelo, x.color]; };
  assert.deepEqual(p('SONIC ROJO 2015 ', ''), ['Chevrolet', 'SONIC', '2015', 'ROJO']);
  assert.deepEqual(p('Nissan X-Trail Hybrid 2020 Naranja', '2020'), ['Nissan', 'X-Trail Hybrid', '2020', 'Naranja']);
  assert.deepEqual(p('Volkswagen Gol 2018 Blanco/Rojo Taxi', null), ['Volkswagen', 'Gol (taxi)', '2018', 'Blanco/Rojo']);
  assert.deepEqual(p('Nissan Versa 2020 Blanco', 'YJX745B'), ['Nissan', 'Versa', '2020', 'Blanco']);
  assert.deepEqual(p('Dodge RAM 700 2019', ''), ['Dodge', 'RAM 700', '2019', '']);
  assert.deepEqual(p('Toyota Avanza XLE 2023 Plata', '2023.0'), ['Toyota', 'Avanza XLE', '2023', 'Plata']);
  assert.deepEqual(p('Volkswagen Jetta Rojo', '2016'), ['Volkswagen', 'Jetta', '2016', 'Rojo']);
  assert.deepEqual(p('GRAND I10 BLANCO 2016 ', '2016'), ['Hyundai', 'GRAND I10', '2016', 'BLANCO']);
});
test('SOL-5: el Excel trae solo lo de cada quien, una fila por unidad', async () => {
  const de = q => M.pendientesDe(db, usuario(q));
  const mia = unidad(), ajena = unidad();
  const tarea = (sid, q, d) => db.prepare(`INSERT INTO tareas (siniestro_id, tipo, descripcion, estado, responsable_id, fecha_limite) VALUES (?, 'pendiente', ?, 'pendiente', ?, '2026-12-30')`).run(sid, d, usuario(q).id);
  tarea(mia, 'vanessa', 'Llamar al cliente'); tarea(mia, 'vanessa', 'Agendar cita'); tarea(ajena, 'daniela', 'Pedir pieza');
  assert.equal(de('vanessa').get(mia).length >= 2, true); assert.ok(!(de('vanessa').get(ajena) || []).some(t => /Pedir pieza/.test(t)));
  assert.ok(de('daniela').get(ajena).some(t => t === 'Pedir pieza (para el 30/12/2026)'));
  const zur = unidad({ aseguradora:'Zurich', estado_autorizacion:'en_autorizacion', valuacion_fecha_envio:'2026-12-20' });
  assert.ok(de('orlando').get(zur).includes('Esperando respuesta de la aseguradora')); assert.ok(!(de('vanessa').get(zur) || []).includes('Esperando respuesta de la aseguradora'));
  const zurLista = unidad({ aseguradora:'Zurich', estado_revision_tecnica:'revision_terminada', excel_capturado:1, fotos_completas:1 });
  assert.ok(de('orlando').get(zurLista).includes('Enviar a valuación')); assert.ok(!(de('vanessa').get(zurLista) || []).includes('Enviar a valuación'));
  for(const q of ['vanessa', 'orlando', 'beto', 'daniela', 'alejandra', 'admin']){
    await login(q); const r = await req('GET', '/api/mis-pendientes/excel');
    assert.equal(r.status, 200, q); assert.match(r.headers.get('content-disposition'), /\.xlsx"/); assert.equal(r.buf.subarray(0, 2).toString(), 'PK');
  }
  const f = M.filas(db, usuario('vanessa')).filter(x => x[2] === db.prepare('SELECT numero FROM siniestros WHERE id=?').get(mia).numero);
  assert.equal(f.length, 1); assert.equal(f[0].length, 10); assert.deepEqual(f[0].slice(0, 8), ['En piso', 'GNP', f[0][2], 'Chevrolet', 'SONIC', '2015', 'ROJO', 'L82ACU']);
  db.prepare(`INSERT INTO usuarios (nombre, email, password_hash, rol) SELECT 'Patio', 'patio30@serviciocristian.mx', password_hash, 'tecnico' FROM usuarios WHERE email='beto@serviciocristian.mx'`).run();
  await login('patio30');
  assert.equal((await req('GET', '/api/mis-pendientes/excel')).status, 403); assert.equal((await req('GET', '/api/siniestros/ubicaciones')).status, 403);
});
