// 3-dic-2026. Roberto: "Zurich y ANA los valúa él" (Orlando) y "solo cuando sea ANA necesito que se pueda seleccionar si
// es por BDEO o ACG". Ver server/valuaOrlando.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DB = path.join(__dirname, '..', 'data', 'test-valua-orlando.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;

const app = require('../server/index');
const db = require('../server/db');

const PORT = 3977, BASE = 'http://localhost:' + PORT;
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
const alta = (numero, aseg) => Number(db.prepare(`INSERT INTO siniestros (numero, aseguradora, vehiculo, placas, ubicacion, estado_revision_tecnica, excel_capturado, fotos_completas)
  VALUES (?,?,?,?, 'Piso', 'revision_terminada', 1, 1)`).run(numero, aseg, 'Auto ' + numero, 'P' + numero).lastInsertRowid);

test.before(async () => { await new Promise(r => { server = app.listen(PORT, r); }); });
test.after(() => { server.close(); });

test('ANA: Orlando valúa (BDEO/ACG obligatorio), recibe respuesta, reautoriza y arranca; a Roberto no le llega', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const id = alta('ANA-1', 'ANA');
  let ini = (await orl('GET', '/api/inicio-orlando')).data;
  const c = ini.captura.find(x => x.siniestro_id === id);
  assert.ok(c && c.valua_orlando && c.paso === 'enviar');

  const sinSistema = await orl('PATCH', '/api/siniestros/' + id, { valuacion_fecha_envio:'2026-12-03', estado_autorizacion:'en_autorizacion', autorizacion_fecha_envio:'2026-12-03' });
  assert.equal(sinSistema.status, 400); assert.match(sinSistema.data.error, /BDEO o por ACG/);
  const ok = await orl('PATCH', '/api/siniestros/' + id, { sistema_valuacion:'BDEO', valuacion_fecha_envio:'2026-12-03',
    estado_valuacion:'enviada', estado_autorizacion:'en_autorizacion', autorizacion_fecha_envio:'2026-12-03' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));

  ini = (await orl('GET', '/api/inicio-orlando')).data;
  assert.ok(ini.esperando.some(x => x.siniestro_id === id && x.sistema_valuacion === 'BDEO'));
  const r1 = (await rob('GET', '/api/inicio-roberto')).data;
  assert.ok(!r1.esperando.some(x => x.id === id) && !r1.por_valuar.some(x => x.id === id), 'a Roberto no le llega');

  await orl('PATCH', '/api/siniestros/' + id, { estado_autorizacion:'parcial', piezas_autorizadas_cambio: 2, autorizador:'Ajustador', autorizacion_fecha_respuesta:'2026-12-03', estado_valuacion:'autorizada_parcial' });
  const re = await orl('POST', '/api/complementos', { siniestro_id: id, tipo:'no_autorizado_inicial', pieza_operacion:'Faro', causa:'Piezas no autorizadas por la aseguradora' });
  assert.equal(re.status, 201, JSON.stringify(re.data));
  ini = (await orl('GET', '/api/inicio-orlando')).data;
  assert.ok(ini.arrancar.some(x => x.siniestro_id === id));
  assert.ok(!(await rob('GET', '/api/inicio-roberto')).data.por_arrancar.some(x => x.id === id));
  const arr = await orl('PATCH', `/api/siniestros/${id}/enviar-expediente-completo`, {});
  assert.equal(arr.status, 200, JSON.stringify(arr.data));
});

test('Zurich sí; en otras aseguradoras Orlando no reautoriza ni arranca', async () => {
  const orl = await como('orlando@serviciocristian.mx');
  const z = alta('ZUR-1', 'Zurich');
  db.prepare(`UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?`).run(z);
  assert.equal((await orl('PATCH', `/api/siniestros/${z}/enviar-expediente-completo`, {})).status, 200);
  const g = alta('GNP-1', 'GNP');
  db.prepare(`UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?`).run(g);
  assert.equal((await orl('PATCH', `/api/siniestros/${g}/enviar-expediente-completo`, {})).status, 403);
  assert.equal((await orl('POST', '/api/complementos', { siniestro_id: g, tipo:'no_autorizado_inicial', pieza_operacion:'Faro', causa:'Piezas no autorizadas por la aseguradora' })).status, 403);
  const ini = (await orl('GET', '/api/inicio-orlando')).data;
  const g2 = alta('GNP-2', 'GNP');
  const cg = (await orl('GET', '/api/inicio-orlando')).data.captura.find(x => x.siniestro_id === g2);
  assert.ok(cg && !cg.valua_orlando, 'GNP sigue yendo a Roberto');
});

// 3-dic-2026. Roberto: "Los que se valúen de ANA mediante ACG sí lo hago yo".
test('ANA por ACG: Orlando se la envía a Roberto y no puede arrancarla', async () => {
  const orl = await como('orlando@serviciocristian.mx'), rob = await como('admin@serviciocristian.mx');
  const id = alta('ANA-ACG', 'ANA');
  assert.equal((await orl('GET', '/api/inicio-orlando')).data.captura.find(x => x.siniestro_id === id).valua_orlando, 'elige');
  await orl('PATCH', '/api/siniestros/' + id, { sistema_valuacion:'ACG' });
  await orl('PATCH', '/api/siniestros/' + id, { enviado_propietario:1, enviado_propietario_fecha:'2026-12-03' });
  const r = await orl('PATCH', '/api/siniestros/' + id, { estado_expediente:'listo_para_valuacion' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok((await rob('GET', '/api/inicio-roberto')).data.por_valuar.some(x => x.id === id), 'le llega a Roberto');
  db.prepare(`UPDATE siniestros SET estado_autorizacion='autorizada' WHERE id=?`).run(id);
  assert.equal((await orl('PATCH', `/api/siniestros/${id}/enviar-expediente-completo`, {})).status, 403);
  assert.ok(!(await orl('GET', '/api/inicio-orlando')).data.arrancar.some(x => x.siniestro_id === id));
});
