// ===================== Mensajes a clientes: responsable, vigilancia y alertas (16-dic-2026) =====================
// Roberto (16-dic-2026), tras dos encuestas malas de GNP (Versa 0188847123A y Camry 0188792246A: al cliente nunca se le
// avisó nada): "Veo que tenemos un serio problema en seguimiento y atención al cliente que no se resuelve ni con la ayuda
// del tablero", "No quiero depender más de personas", y sobre quién: "Vane no sería candidata para esto?". Después:
// "que la indicación sea para Vanessa pero también la puedan ver Ale y Dani (prefiero tener más personas vigilando esto)".
// Lo que se acordó:
//   1) Los mensajes al cliente (avisos de etapa, seguimiento de +3 días, retrasos) salen de la misma lista que ya calcula
//      el inicio de Alejandra (server/inicioAlejandra.js). Vanessa es la responsable; Alejandra y Daniela ven la misma
//      lista y también pueden enviar. Al confirmar el envío se registra quién lo mandó y sale de la lista de las tres.
//   2) Si un mensaje lleva 2 horas laborales sin salir -> aviso a las tres. Si lleva 4 horas -> aviso a Roberto.
//   3) Una vez al día, Roberto recibe cuántos pendientes llevan 2 o más días vencidos y de quién son.
//   4) "Cuidar mucho a quién le llega la encuesta": unidad GNP lista para entregar con señales de cliente molesto ->
//      aviso a Roberto antes de que el cliente venga, y en la entrega se le recuerda a quien entrega.
// Todo respeta el horario laboral (L-V 9-19, Sáb 9-14): las horas solo cuentan dentro del horario.

const TIPOS_MENSAJE = ['aviso', 'seguimiento', 'retraso', 'sin_datos'];
const HORAS_EQUIPO = 2;
const HORAS_ROBERTO = 4;
const DIAS_VENCIDO_ROBERTO = 2;
// Roles que ven la lista y pueden enviar. 'operativo' es Daniela (la supervisora entra además como 'jefe').
const ROLES_MENSAJES = ['vanessa', 'atencion_cliente', 'operativo', 'admin', 'jefe'];

const { horarioDe } = require('./diasLaborales'); // 28-dic-2026: horario y festivos en un solo lugar
function hoyMX(ahora = new Date()){ return new Date(ahora.getTime() - 6 * 3600000).toISOString().slice(0, 10); }
// Horas laborales (Veracruz, UTC-6) entre dos momentos, en pasos de 5 minutos.
function horasLaborales(desde, hasta = new Date()){
  let t = Math.ceil(new Date(desde).getTime() / 300000) * 300000;
  const fin = new Date(hasta).getTime();
  if(!(t < fin)) return 0;
  let min = 0;
  // Máximo 30 días hacia atrás (más que eso ya rebasa cualquier umbral).
  if(fin - t > 30 * 86400000) t = fin - 30 * 86400000;
  for(; t < fin; t += 300000){
    const mx = new Date(t - 6 * 3600000);
    const h = horarioDe(mx.toISOString());
    if(!h) continue;
    const hora = mx.getUTCHours() + mx.getUTCMinutes() / 60;
    if(hora >= h[0] && hora < h[1]) min += 5;
  }
  return min / 60;
}

function asegurarTabla(db){
  db.exec(`CREATE TABLE IF NOT EXISTS mensajes_vigilancia (
    siniestro_id INTEGER NOT NULL, tipo TEXT NOT NULL, codigo TEXT NOT NULL DEFAULT '',
    visto_en TEXT NOT NULL, PRIMARY KEY (siniestro_id, tipo, codigo))`);
}
const claveDe = t => `${t.id}|${t.tipo_original || t.tipo}|${t.codigo || ''}`;

// Lista de mensajes por enviar (misma regla que el inicio de Alejandra), con desde cuándo está pendiente cada uno.
function listar(db, ahora = new Date()){
  asegurarTabla(db);
  const { calcularInicioAlejandra } = require('./inicioAlejandra');
  const d = calcularInicioAlejandra(db);
  const tarjetas = d.tarjetas.filter(t => TIPOS_MENSAJE.includes(t.tipo));
  const vistos = new Map(db.prepare('SELECT * FROM mensajes_vigilancia').all().map(v => [`${v.siniestro_id}|${v.tipo}|${v.codigo}`, v.visto_en]));
  for(const t of tarjetas){
    const desde = vistos.get(claveDe(t));
    t.pendiente_desde = desde || null;
    t.horas_pendiente = desde ? Math.round(horasLaborales(desde.replace(' ', 'T') + 'Z', ahora) * 10) / 10 : 0;
  }
  return { hoy: d.hoy, tarjetas, numeros: d.numeros, max_seguimientos_dia: d.max_seguimientos_dia };
}

// Anota cuándo apareció cada mensaje pendiente y borra los que ya salieron. Lo llama el barrido de avisos (server/push.js).
function vigilar(db, ahora = new Date()){
  asegurarTabla(db);
  const IA = require('./inicioAlejandra'), { calcularInicioAlejandra } = IA;
  const actuales = calcularInicioAlejandra(db).tarjetas.filter(t => TIPOS_MENSAJE.includes(t.tipo));
  const ahoraSql = new Date(ahora).toISOString().replace('T', ' ').slice(0, 19);
  const claves = new Set();
  const ins = db.prepare(`INSERT OR IGNORE INTO mensajes_vigilancia (siniestro_id, tipo, codigo, visto_en) VALUES (?,?,?,?)`);
  for(const t of actuales){
    if(!TIPOS_MENSAJE.includes(t.tipo)) continue;
    const tipo = t.tipo_original || t.tipo, codigo = t.codigo || '';
    claves.add(`${t.id}|${tipo}|${codigo}`);
    ins.run(t.id, tipo, codigo, ahoraSql);
  }
  const del = db.prepare('DELETE FROM mensajes_vigilancia WHERE siniestro_id=? AND tipo=? AND codigo=?');
  for(const v of db.prepare('SELECT * FROM mensajes_vigilancia').all()){
    if(claves.has(`${v.siniestro_id}|${v.tipo}|${v.codigo}`)) continue;
    del.run(v.siniestro_id, v.tipo, v.codigo);
    // 29-dic-2026: salió de la lista sin enviarse porque la unidad ya avanzó -> queda anotado para que Roberto vea cuántos se van.
    if(v.tipo !== 'aviso' || !v.codigo || v.codigo.startsWith('7.')) continue; // 31-dic-2026: los 7.x no son etapas
    const s = db.prepare('SELECT * FROM siniestros WHERE id = ? AND archivado = 0').get(v.siniestro_id);
    if(!s || IA.yaSeAviso(db, s.id, v.codigo)) continue;
    const avanzo = IA.codigoAvisoActual(db, s, hoyMX(ahora)) !== v.codigo || (v.codigo === '5.1' && IA.bienvenidaCaducada(s, hoyMX(ahora)));
    if(avanzo) db.prepare(`INSERT INTO eventos_cliente (siniestro_id,direccion,canal,tipo_evento,mensaje,resultado) VALUES (?,'saliente','sistema',?,?,'no_enviado')`)
      .run(s.id, 'no_enviado:' + v.codigo, 'No se envió a tiempo: la unidad ya avanzó y este mensaje dejó de aplicar.');
  }
  return claves.size;
}

// Mensajes que se fueron sin enviar este mes (para Roberto).
function perdidosDelMes(db, ahora = new Date()){
  const n = r => db.prepare(`SELECT COUNT(*) n FROM eventos_cliente WHERE resultado=? AND substr(datetime(creado_en,'-6 hours'),1,7)=?`).get(r, hoyMX(ahora).slice(0, 7)).n;
  return { no_enviados: n('no_enviado'), no_aplica: n('no_aplica') };
}

const unidad = t => [t.vehiculo, t.placas, t.numero].filter(Boolean).join(' · ');
// Avisos de push: 2 h para Vanessa, Alejandra y Daniela; 4 h para Roberto. La clave incluye el momento en que apareció,
// así que un mensaje nuevo de la misma unidad vuelve a avisar.
// 21-dic-2026, Roberto: los mensajes le tocan "a Vanessa, en primer lugar, de ahí a Dani ... y por último a Ale", y
// "cuando le llegue a Dani que también le vuelva a llegar a Vanessa y cuando a Ale igual a las otras dos ... No por pasarlo
// a la otra persona se deslinda la anterior". Escalamiento acumulativo:
//   al aparecer -> Vanessa; a las 2 h -> Vanessa y Daniela; a las 4 h -> Vanessa, Daniela y Alejandra (y Roberto, aparte).
// A cada quien le llega solo el nivel más alto que ya alcanzó; cada nivel avisa una sola vez.
// 28-dic-2026: en Pits Boca todo es de Melany (ver server/taller.js).
const PROPIO = require('./taller').mensajes;
const ESCALA_MENSAJES = PROPIO ? PROPIO.escala : { vanessa:[0, 2, 4], operativo:[2, 4], atencion_cliente:[4] };
const NIVEL_MSG = {
  0: { pre:'msg0', titulo:'💬 Mensaje al cliente por enviar' },
  2: { pre:'msg2', titulo:'⏰ Mensaje al cliente sin enviar (2 h)' + (PROPIO ? '' : ': Vane y Dani') },
  4: { pre:'msg4e', titulo:'🚨 Mensaje al cliente sin enviar (4 h)' + (PROPIO ? '' : ': Vane, Dani y Ale') }
};
function pushEquipo(db, ahora = new Date(), rol = 'vanessa'){
  const escala = ESCALA_MENSAJES[rol] || [];
  if(!escala.length) return [];
  return listar(db, ahora).tarjetas.map(t => {
    const alcanzados = escala.filter(h => t.horas_pendiente >= h);
    if(!alcanzados.length) return null;
    const n = NIVEL_MSG[alcanzados[alcanzados.length - 1]];
    return { clave:`${n.pre}-${claveDe(t)}-${t.pendiente_desde}`, titulo:n.titulo,
      cuerpo:`${unidad(t)}${t.cliente_nombre ? ' · ' + t.cliente_nombre : ''}: ${t.motivo} (lleva ${Math.floor(t.horas_pendiente)} h)` };
  }).filter(Boolean);
}
function pushRoberto(db, ahora = new Date()){
  return listar(db, ahora).tarjetas.filter(t => t.horas_pendiente >= HORAS_ROBERTO).map(t => ({
    clave:`msg4-${claveDe(t)}-${t.pendiente_desde}`, titulo:'🚨 Cliente sin su mensaje (4 h)',
    cuerpo:`${unidad(t)}${t.cliente_nombre ? ' · ' + t.cliente_nombre : ''}: ${t.motivo}. ${PROPIO ? PROPIO.quien + ' no lo ha mandado.' : 'Ni Vane, ni Ale, ni Dani lo han mandado.'}` }));
}

// Una vez al día: pendientes con 2 o más días vencidos, por persona.
function vencidosRoberto(db, ahora = new Date()){
  const hoy = hoyMX(ahora);
  const limite = new Date(Date.parse(hoy) - DIAS_VENCIDO_ROBERTO * 86400000).toISOString().slice(0, 10);
  const filas = db.prepare(`SELECT u.nombre, COUNT(*) n FROM tareas t JOIN usuarios u ON u.id = t.responsable_id
    LEFT JOIN siniestros s ON s.id = t.siniestro_id
    WHERE t.estado IN ('pendiente','en_proceso') AND t.fecha_limite IS NOT NULL AND t.fecha_limite != '' AND substr(t.fecha_limite,1,10) <= ?
      AND u.rol != 'admin' AND COALESCE(s.archivado,0) = 0
    GROUP BY u.id ORDER BY n DESC`).all(limite);
  if(!filas.length) return [];
  const total = filas.reduce((a, f) => a + f.n, 0);
  return [{ clave:`venc2-${hoy}`, tag:'vencidos-dia', titulo:`⏰ ${total} pendiente${total === 1 ? '' : 's'} con ${DIAS_VENCIDO_ROBERTO}+ días vencido${total === 1 ? '' : 's'}`,
    cuerpo: filas.map(f => `${String(f.nombre).split(' ')[0]}: ${f.n}`).join(' · ') }];
}

// ---- Encuesta GNP: señales de que el cliente puede estar molesto (16-dic-2026).
function riesgoEncuesta(db, s, ahora = new Date()){
  const r = [];
  if(String(s.aseguradora || '').toUpperCase() !== 'GNP') return r;
  const hoy = hoyMX(ahora);
  const ingreso = String(s.fecha_admision || s.fecha_ingreso || '').slice(0, 10);
  if(ingreso){
    const dias = Math.floor((Date.parse(hoy) - Date.parse(ingreso)) / 86400000);
    if(dias > 30) r.push(`lleva ${dias} días con nosotros`);
  }
  const prometida = String(s.fecha_entrega_prevista || '').slice(0, 10);
  if(prometida && prometida < hoy) r.push(`se le prometió para el ${prometida}`);
  try{
    const enviados = db.prepare(`SELECT COUNT(*) n FROM eventos_cliente WHERE siniestro_id=? AND direccion='saliente' AND COALESCE(resultado,'') NOT IN ('linea_base','no_enviado','no_aplica')`).get(s.id).n
      + db.prepare(`SELECT COUNT(*) n FROM whatsapp_envios_manuales WHERE siniestro_id=? AND estado='enviado'`).get(s.id).n;
    if(enviados < 2) r.push('casi no se le mandaron avisos');
  }catch(e){}
  try{
    const h = db.prepare(`SELECT COUNT(*) n FROM hallazgos_cliente WHERE siniestro_id=? AND (respuesta IS NULL OR respuesta='')`).get(s.id).n;
    if(h) r.push('tiene avisos del taller pendientes de platicar');
  }catch(e){}
  try{
    const rt = db.prepare(`SELECT COUNT(*) n FROM retrabajos WHERE siniestro_id=?`).get(s.id).n;
    if(rt) r.push('tuvo retrabajo');
  }catch(e){}
  return r;
}
function pushRiesgoRoberto(db, ahora = new Date()){
  const lista = [];
  const filas = db.prepare(`SELECT * FROM siniestros WHERE archivado=0 AND UPPER(COALESCE(aseguradora,''))='GNP' AND estado_calidad='liberado'
    AND (fecha_entrega_real IS NULL OR fecha_entrega_real='')`).all();
  for(const s of filas){
    const r = riesgoEncuesta(db, s, ahora);
    if(r.length) lista.push({ clave:`riesgo-${s.id}`, titulo:'⚠️ Cliente GNP en riesgo: llámale antes de entregar',
      cuerpo:`${[s.vehiculo, s.placas, s.numero].filter(Boolean).join(' · ')}${s.cliente_nombre ? ' · ' + s.cliente_nombre : ''}: ${r.join(', ')}.` });
  }
  return lista;
}

module.exports = { perdidosDelMes, TIPOS_MENSAJE, ROLES_MENSAJES, HORAS_EQUIPO, HORAS_ROBERTO, DIAS_VENCIDO_ROBERTO, horasLaborales, asegurarTabla,
  listar, vigilar, pushEquipo, ESCALA_MENSAJES, pushRoberto, vencidosRoberto, riesgoEncuesta, pushRiesgoRoberto };
