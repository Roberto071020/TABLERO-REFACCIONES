// 9-dic-2026. Roberto (cliente de la Sorento: "dice que él también pidió trabajar la facia delantera y mi jefe de taller
// asegura que no"): el cliente autoriza por WhatsApp (responde AUTORIZO) y se guarda la captura. "Que ambos tengan la
// opción" (Beto y Alejandra). Sin autorización no se termina; los adicionales llevan su propia autorización.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-part-aut-9dic.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
process.env.LINEA_BASE_DANIELA = '9999-12-31';
process.env.LINEA_BASE_ALEJANDRA = '9999-12-31';
process.env.LINEA_BASE_AUT_PARTICULAR = '2000-01-01';

const app = require('../server/index');
const db = require('../server/db');
const P = require('../server/particulares');

const PORT = 3992, BASE = 'http://localhost:' + PORT;
let server;
function cliente(){
  let cookie = '';
  const f = async (method, url, body) => {
    const h = { 'Content-Type':'application/json' }; if(cookie) h.Cookie = cookie;
    const r = await fetch(BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if(sc) cookie = sc.split(';')[0];
    const t = await r.text(); let d = t; try{ d = JSON.parse(t); }catch(e){}
    return { status: r.status, data: d };
  };
  f.subir = async (url, campos) => {
    const fd = new FormData();
    for(const [k, v] of Object.entries(campos)) fd.append(k, v);
    const r = await fetch(BASE + url, { method:'POST', headers:{ Cookie: cookie }, body: fd });
    const t = await r.text(); let d = t; try{ d = JSON.parse(t); }catch(e){}
    return { status: r.status, data: d };
  };
  return f;
}
const PASS = 'ServicioCristian2026!';
async function como(email){ const c = cliente(); const r = await c('POST', '/api/auth/login', { email, password: PASS }); assert.equal(r.status, 200, email); return c; }
const captura = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46])], { type:'image/jpeg' });

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => { server.close(); });

test('mensaje de WhatsApp con la lista de trabajos y el total; teléfono a formato internacional', () => {
  const t = P.textoAutorizacion({ vehiculo:'Kia Sorento 2018 rojo', placas:'YHY83A', cliente_nombre:'Mario López', trabajo:'Reparar y pintar cofre\nReparar y pintar toldo', monto:9500 });
  assert.match(t, /Kia Sorento 2018 rojo · YHY83A/);
  assert.match(t, /• Reparar y pintar cofre\n• Reparar y pintar toldo/);
  assert.match(t, /Total: \$9,500/);
  assert.match(t, /responda AUTORIZO/);
  assert.match(t, /no se realiza sin su autorización/);
  assert.equal(P.telWhatsApp('229 111 2233'), '522291112233');
  assert.equal(P.telWhatsApp('+52 1 229 111 2233'), '522291112233');
  assert.equal(P.telWhatsApp(''), '');
});

test('sin AUTORIZO no se termina; Alejandra o Beto suben la captura; el adicional lleva su propia autorización y suma al saldo', async () => {
  const beto = await como('beto@serviciocristian.mx');
  const ale = await como('alejandra@serviciocristian.mx');
  let r = await beto('POST', '/api/particulares', { cliente_nombre:'Mario López', cliente_telefono:'2291112233', vehiculo:'Kia Sorento 2018 rojo', placas:'yhy83a',
    trabajo:'Reparar y pintar cofre\nReparar y pintar toldo', monto:'9500', decision:'acepta', en_taller:1, fecha_entrega:'2026-12-15' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.id;
  assert.equal(r.data.paso, 'recibir', 'el inventario va primero');
  r = await ale('POST', `/api/particulares/${id}/accion`, { accion:'recibir' });
  assert.equal(r.data.paso, 'autorizar'); assert.equal(r.data.quien, 'beto_ale');
  assert.equal(r.data.wa_tel, '522291112233');
  assert.match(r.data.aut_mensaje, /Total: \$9,500/);
  assert.match(r.data.texto, /Mandar al cliente por WhatsApp/);

  assert.equal((await beto('POST', `/api/particulares/${id}/accion`, { accion:'terminado' })).status, 400, 'no se termina sin autorización');
  r = await ale('POST', `/api/particulares/${id}/accion`, { accion:'aut_enviado' });
  assert.equal(r.status, 200); assert.ok(r.data.aut_enviado_en); assert.match(r.data.texto, /Esperando que el cliente responda AUTORIZO/);
  assert.equal((await ale.subir(`/api/particulares/${id}/autorizacion`, {})).status, 400, 'sin captura no se marca');
  r = await beto.subir(`/api/particulares/${id}/autorizacion`, { foto: captura() });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.ok(r.data.aut_cliente_en); assert.ok(r.data.aut_captura_id);
  assert.equal(r.data.paso, 'reparar');
  assert.deepEqual(r.data.fotos, [], 'la captura no se mezcla con las fotos del daño');

  // el cliente pide la fascia a media reparación
  r = await beto('POST', `/api/particulares/${id}/accion`, { accion:'adicional', trabajo:'Reparar y pintar fascia delantera', monto:'3000' });
  assert.equal(r.data.paso, 'adicional');
  const adId = r.data.adicional_id;
  assert.match(r.data.adicionales[0].mensaje, /ADICIONAL[\s\S]*fascia delantera[\s\S]*Costo adicional: \$3,000/);
  assert.equal((await beto('POST', `/api/particulares/${id}/accion`, { accion:'terminado' })).status, 400, 'adicional sin autorizar bloquea');
  r = await ale.subir(`/api/particulares/${id}/autorizacion`, { foto: captura(), adicional_id: String(adId) });
  assert.equal(r.status, 201);
  assert.equal(r.data.paso, 'reparar');
  assert.equal(r.data.monto_adicionales, 3000);
  assert.equal(r.data.saldo, 12500, 'el adicional autorizado suma al saldo');

  // un adicional que el cliente no quiso se cancela y no cuenta
  r = await ale('POST', `/api/particulares/${id}/accion`, { accion:'adicional', trabajo:'Pulir faros', monto:'500' });
  r = await ale('POST', `/api/particulares/${id}/accion`, { accion:'adicional_cancelar', adicional_id: r.data.adicional_id });
  assert.equal(r.data.paso, 'reparar'); assert.equal(r.data.saldo, 12500);
  r = await beto('POST', `/api/particulares/${id}/accion`, { accion:'terminado' });
  assert.equal(r.status, 200); assert.equal(r.data.paso, 'cobrar');
  assert.match(r.data.texto, /\$12,500/);
});

test('los particulares de antes de la fecha de arranque no se bloquean', () => {
  process.env.LINEA_BASE_AUT_PARTICULAR = '2000-01-01';
  assert.equal(P.requiereAutorizacion({ decision:'acepta', creado_en:'1999-12-31 10:00:00' }), false);
  assert.equal(P.requiereAutorizacion({ decision:'pensando', creado_en:'2026-12-10 10:00:00' }), false);
});

test('el aviso al celular le llega a Beto y a Alejandra', () => {
  const b = P.pendientesPush(db, 'beto'), a = P.pendientesPush(db, 'alejandra');
  // la unidad de la prueba anterior ya está en cobrar; se da de alta otra para revisar
  const p = P.crear(db, { cliente_nombre:'Ana', cliente_telefono:'2290000000', vehiculo:'Versa', trabajo:'Pintar puerta', monto:2000, decision:'acepta', en_taller:0, fecha_cita:'2026-12-20' }, null);
  assert.equal(p.paso, 'autorizar');
  assert.ok(P.pendientesPush(db, 'beto').some(x => x.clave === `part-${p.id}-autorizar`));
  assert.ok(P.pendientesPush(db, 'alejandra').some(x => x.clave === `part-${p.id}-autorizar`));
  assert.ok(Array.isArray(b) && Array.isArray(a));
});
