// Actualización de unidades por Claude con clave (7-nov-2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-actualizacion-externa.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
delete process.env.ACTUALIZACION_TOKEN;

const app = require('../server/index');
const db = require('../server/db');
const PORT = 3986;
let server;
const post = async (url, body, token) => {
  const h = { 'Content-Type':'application/json' };
  if(token) h.Authorization = 'Bearer ' + token;
  const r = await fetch('http://localhost:' + PORT + url, { method:'POST', headers:h, body: JSON.stringify(body || {}) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
// 26-nov-2026: lleva AUTORIZADA SI, porque sin valuación ni autorización ya no se acepta etapa de producción.
const TEXTO = ['ASEGURADORA\tSINIESTRO\tVEHICULO\tUBICACION\tAUTORIZADA\tETAPA', 'MAPFRE\tEXT-0001\tJETTA AZUL\tPISO\tSI\tHojalatería'].join('\n');

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(async () => { delete process.env.ACTUALIZACION_TOKEN; await new Promise(r => server.close(r)); });

test('EXT-1: sin ACTUALIZACION_TOKEN la ventanilla no existe; con clave equivocada se rechaza', async () => {
  assert.equal((await post('/api/externo/unidades/validar', { texto: TEXTO }, 'x')).status, 503);
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  assert.equal((await post('/api/externo/unidades/validar', { texto: TEXTO })).status, 401);
  assert.equal((await post('/api/externo/unidades/validar', { texto: TEXTO }, 'otra')).status, 401);
});

test('EXT-2: validar no guarda nada; confirmar aplica y deja la auditoría a nombre de Claude', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  const v = await post('/api/externo/unidades/validar', { texto: TEXTO }, 'clave-de-prueba-larga-123456');
  assert.equal(v.status, 200); assert.equal(v.data.resumen.crear, 1);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM siniestros WHERE numero='EXT-0001'`).get().n, 0);
  const c = await post('/api/externo/unidades/confirmar', { texto: TEXTO }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200);
  const s = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-0001'`).get();
  assert.equal(s.aseguradora, 'Mapfre'); assert.equal(s.estado_produccion, 'en_laminado');
  assert.ok(db.prepare(`SELECT 1 FROM auditoria WHERE entidad_id=? AND usuario_nombre='Claude (actualización de unidades)'`).get(s.id));
});

// 26-nov-2026. Roberto: Jetta 2016 XYM154B oculto 8 días ("me dice Orlando que no le apareció nunca en su tablero").
test('EXT-2b: sin valuación ni autorización no se acepta etapa de producción; se avisa y queda para Orlando', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  const texto = ['ASEGURADORA\tSINIESTRO\tVEHICULO\tUBICACION\tETAPA', 'GNP\tEXT-SINVAL\tJETTA 2016 BLANCO\tPISO\tSin iniciar'].join('\n');
  const v = await post('/api/externo/unidades/validar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(v.status, 200);
  assert.ok(v.data.filas[0].avisos.some(a => /Sin valuación ni autorización/.test(a)), JSON.stringify(v.data.filas[0].avisos));
  assert.ok(!v.data.filas[0].cambios.some(c => c.campo === 'estado_produccion'));
  await post('/api/externo/unidades/confirmar', { texto }, 'clave-de-prueba-larga-123456');
  const s = db.prepare(`SELECT estado_produccion FROM siniestros WHERE numero='EXT-SINVAL'`).get();
  assert.equal(s.estado_produccion, null);
  // Ya autorizada, la etapa sí se acepta.
  db.prepare(`UPDATE siniestros SET estado_autorizacion='autorizada' WHERE numero='EXT-SINVAL'`).run();
  await post('/api/externo/unidades/confirmar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(db.prepare(`SELECT estado_produccion FROM siniestros WHERE numero='EXT-SINVAL'`).get().estado_produccion, 'programado');
});

test('EXT-3: REVISION = PENDIENTE manda la unidad a Orlando; POR VALUAR, a la lista de Valuación de Roberto', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  const crear = n => db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, estado_autorizacion) VALUES (?, 'Mapfre', 'Fit', 'en_autorizacion')`).run(n);
  crear('EXT-REV-1'); crear('EXT-REV-2');
  const texto = ['SINIESTRO\tAUTORIZADA\tREVISION', 'EXT-REV-1\tNO\tPENDIENTE', 'EXT-REV-2\tNO\tPOR VALUAR'].join('\n');
  const c = await post('/api/externo/unidades/confirmar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const u1 = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-REV-1'`).get();
  const u2 = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-REV-2'`).get();
  assert.equal(u1.estado_autorizacion, null); assert.equal(u2.estado_autorizacion, null);
  const { calcularInicioOrlando } = require('../server/inicioOrlando');
  const o = calcularInicioOrlando(db);
  assert.ok(o.revisar.some(x => x.siniestro_id === u1.id), 'PENDIENTE: le sale a Orlando para revisar');
  assert.ok(!o.revisar.some(x => x.siniestro_id === u2.id) && !o.captura.some(x => x.siniestro_id === u2.id), 'POR VALUAR: ya no le estorba a Orlando');
  assert.equal(u2.estado_expediente, 'listo_para_valuacion');
  const r = await fetch('http://localhost:' + PORT + '/api/auth/login', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ email:'admin@serviciocristian.mx', password:'ServicioCristian2026!' }) });
  const ck = r.headers.get('set-cookie').split(';')[0];
  const b = await (await fetch('http://localhost:' + PORT + '/api/reportes/bandeja-valuacion', { headers:{ Cookie: ck } })).json();
  assert.ok(b.some(x => x.id === u2.id), 'POR VALUAR: aparece en la lista de Valuación de Roberto');
  assert.ok(!b.some(x => x.id === u1.id));
});

test('EXT-ARCH: ARCHIVAR = SI archiva la unidad (y se puede reactivar después)', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo) VALUES ('EXT-PT-1', 'GNP', 'Spark')`).run();
  const c = await post('/api/externo/unidades/confirmar', { texto: 'SINIESTRO\tARCHIVAR\tMOTIVO\nEXT-PT-1\tSI\tNo reparar: pago de daños' }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200, JSON.stringify(c.data));
  assert.equal(db.prepare(`SELECT archivado FROM siniestros WHERE numero='EXT-PT-1'`).get().archivado, 1);
  const n = await post('/api/externo/unidades/validar', { texto: 'SINIESTRO\tARCHIVAR\nNO-EXISTE-9\tSI' }, 'clave-de-prueba-larga-123456');
  assert.equal(n.data.filas[0].accion, 'error');
});

test('EXT-EXP: EXPEDIENTE = SI registra el expediente completo (solo autorizadas) y avisa a Alejandra y Daniela', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, estado_autorizacion) VALUES ('EXT-EXP-1', 'GNP', 'Sportage', 'en_autorizacion')`).run();
  const v = await post('/api/externo/unidades/validar', { texto: 'SINIESTRO\tEXPEDIENTE\nEXT-EXP-1\tSI' }, 'clave-de-prueba-larga-123456');
  assert.equal(v.data.filas[0].accion, 'error');
  const c = await post('/api/externo/unidades/confirmar', { texto: 'SINIESTRO\tAUTORIZADA\tEXPEDIENTE\nEXT-EXP-1\tSI\tSI' }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const s = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-EXP-1'`).get();
  assert.ok(s.expediente_completo_enviado_en);
  assert.ok(db.prepare(`SELECT 1 FROM tareas WHERE siniestro_id=? AND disparador='expediente_completo_enviado'`).get(s.id));
  // Una segunda vez no duplica nada.
  const c2 = await post('/api/externo/unidades/validar', { texto: 'SINIESTRO\tEXPEDIENTE\nEXT-EXP-1\tSI' }, 'clave-de-prueba-larga-123456');
  assert.equal(c2.data.filas[0].accion, 'sin_cambios');
});

test('EXT-REAUT: NO AUTORIZADAS deja la unidad parcial y abre la reautorización de 24 h para Orlando (sin duplicar)', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, estado_autorizacion) VALUES ('EXT-RA-1', 'GNP', 'CX-5', 'en_autorizacion')`).run();
  const texto = 'SINIESTRO\tNO AUTORIZADAS\nEXT-RA-1\tMoldura puerta del. der.; Masa balero del. der.';
  const c = await post('/api/externo/unidades/confirmar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const s = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-RA-1'`).get();
  assert.equal(s.estado_autorizacion, 'parcial');
  const comp = db.prepare(`SELECT * FROM complementos WHERE siniestro_id=? AND tipo='no_autorizado_inicial'`).all(s.id);
  assert.equal(comp.length, 1); assert.match(comp[0].pieza_operacion, /Masa balero/); assert.ok(comp[0].fecha_limite);
  const o = require('../server/inicioOrlando').calcularInicioOrlando(db);
  assert.ok(o.reautorizar.some(x => x.siniestro_id === s.id));
  const v = await post('/api/externo/unidades/validar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(v.data.filas[0].accion, 'sin_cambios');
});

test('EXT-PT: PERDIDA TOTAL = SI da de alta (o marca) la unidad como pérdida total, archivada como historial', async () => {
  process.env.ACTUALIZACION_TOKEN = 'clave-de-prueba-larga-123456';
  const texto = 'ASEGURADORA\tSINIESTRO\tVEHICULO\tPLACAS\tPERDIDA TOTAL\nInbursa\tEXT-PT-9\tVolkswagen Golf 2016 Negro\tYJP586C\tSI';
  const c = await post('/api/externo/unidades/confirmar', { texto }, 'clave-de-prueba-larga-123456');
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const s = db.prepare(`SELECT * FROM siniestros WHERE numero='EXT-PT-9'`).get();
  assert.equal(s.estatus_general, 'Pérdida total'); assert.equal(s.archivado, 1); assert.equal(s.placas, 'YJP586C');
});
