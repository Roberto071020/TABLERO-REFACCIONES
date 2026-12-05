// 5-dic-2026. Orlando: en EXPRÉS o AUTOSURTIDO, terminar pasos 1 y 2 y "detener el contador de tiempo si es que no envío
// el expediente ... ya que ese tipo de reparaciones se valúan a su ingreso", con "la libertad de poder continuar con el
// proceso de envío de expediente a valuar". Roberto: "sí".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-valua-al-ingreso.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const app = require('../server/index');
const db = require('../server/db');

const PORT = 3973, BASE = 'http://localhost:' + PORT;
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
const alta = (numero, tipo) => Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_revision_tecnica, revision_tecnica_terminada_en, excel_capturado, fotos_completas, tipo_reparacion)
  VALUES (?, 'GNP', 'Audi A3', ?, 'Piso', 'revision_terminada', datetime('now','-1 day'), 1, 1, ?)`).run(numero, 'P' + numero, tipo).lastInsertRowid);

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => { server.close(); });

test('exprés: "se valúa a su ingreso" la saca de captura; después la puede enviar a Roberto', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const id = alta('EXP-1', 'EXPRES');
  assert.ok((await orl('GET', '/api/inicio-orlando')).data.captura.some(x => x.siniestro_id === id));
  assert.equal((await orl('POST', `/api/siniestros/${id}/valua-al-ingreso`, { valor:true })).status, 200);
  let ini = (await orl('GET', '/api/inicio-orlando')).data;
  assert.ok(!ini.captura.some(x => x.siniestro_id === id), 'sale de captura (se detiene el reloj y los avisos)');
  assert.ok(ini.revisadas.some(x => x.siniestro_id === id && x.valua_al_ingreso_en));
  // cambia de opinión: la regresa y la envía
  assert.equal((await orl('POST', `/api/siniestros/${id}/valua-al-ingreso`, { valor:false })).status, 200);
  await orl('PATCH', '/api/siniestros/' + id, { enviado_propietario:1, enviado_propietario_fecha:'2026-12-05' });
  await orl('PATCH', '/api/siniestros/' + id, { estado_expediente:'listo_para_valuacion' });
  assert.ok((await rob('GET', '/api/inicio-roberto')).data.por_valuar.some(x => x.id === id));
});

test('solo aplica a exprés o autosurtido', async () => {
  const orl = await como('orlando@serviciocristian.mx');
  const id = alta('TRA-1', 'TRADICIONAL');
  assert.equal((await orl('POST', `/api/siniestros/${id}/valua-al-ingreso`, { valor:true })).status, 400);
  const a = alta('AS-1', 'AUTO_SURTIDO');
  assert.equal((await orl('POST', `/api/siniestros/${a}/valua-al-ingreso`, { valor:true })).status, 200);
});
