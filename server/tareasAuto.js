// ===================== Pendientes: comentario al cerrar y cierre automático (10-dic-2026) =====================
// Orlando: "¿si le pongo HECHO a esto, te afecta a ti también? ... no quiero darle hecho y que lo pierdas de vista".
// Roberto: "Necesito los comentarios y que el sistema lo revise solo".
//   - "Hecho" pide escribir qué se hizo; Roberto lo ve en "Hechos hoy" con el comentario.
//   - Los "Seguimiento con <aseguradora>" no se cierran a mano: se ACTUALIZAN (qué dijo la aseguradora) y pasan al
//     siguiente día hábil, hasta que la unidad cambia en el tablero.
//   - El sistema los cierra solo cuando la unidad cambia DESPUÉS de crear el pendiente:
//       seguimiento -> la unidad quedó autorizada, pérdida total o archivada;
//       fecha (Beto) -> se puso fecha de entrega;
//       entrega (Alejandra) -> se registró la entrega;
//       piezas (Daniela) -> ya no le falta ninguna pieza por recibir y recibió alguna después del pendiente.

const { festivo } = require('./diasLaborales');

function asegurar(db){
  const cols = db.prepare('PRAGMA table_info(tareas)').all().map(c => c.name);
  if(!cols.includes('comentario_cierre')) db.exec('ALTER TABLE tareas ADD COLUMN comentario_cierre TEXT');
  if(!cols.includes('cierre_auto')) db.exec('ALTER TABLE tareas ADD COLUMN cierre_auto TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS tareas_notas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tarea_id INTEGER NOT NULL,
    texto TEXT NOT NULL,
    usuario_id INTEGER,
    usuario_nombre TEXT,
    creado_en TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

// Qué clase de pendiente es (por su texto y por quién lo tiene).
function claseTarea(t){
  const d = String(t.descripcion || ''), rol = t.responsable_rol || '';
  if(/^\s*seguimiento con/i.test(d)) return 'seguimiento';
  if(rol === 'beto' && /fecha de entrega|fecha nueva/i.test(d)) return 'fecha';
  if(rol === 'atencion_cliente' && /se entregó|registrar la entrega|registrarla|sin fecha de entrega/i.test(d)) return 'entrega';
  if(rol === 'operativo' && /recib|reclam|pedido|piezas/i.test(d)) return 'piezas';
  return 'accion';
}

const PIEZA_LISTA = ['Recibida físicamente', 'Cancelada', 'Devuelta'];

// 12-dic-2026. Alejandra (correo "SINIESTROS EN TABLERO"): "son los siniestros que me aparecen en mi tablero, algunos
// ya entregados" -> avisos viejos ("Enviar mensaje inicial" de septiembre, unidades No reparar/PT) seguían abiertos.
// Cualquier pendiente se cierra solo si la unidad se entregó o se archivó (No reparar, pérdida total, cancelada)
// DESPUÉS de crear el pendiente. Los que se crean después (garantía, retiro de una PT) siguen abiertos.
function motivoUnidadCerrada(db, t, s){
  const desde = String(t.creado_en || '').replace('T', ' ').slice(0, 19);
  if(s.fecha_entrega_real && String(s.fecha_entrega_real).slice(0, 10) >= desde.slice(0, 10))
    return `la unidad se entregó el ${String(s.fecha_entrega_real).slice(0, 10).split('-').reverse().join('/')}`;
  if(s.archivado){
    const ev = db.prepare(`SELECT MAX(fecha) f FROM auditoria WHERE entidad_tipo='siniestro' AND entidad_id=? AND campo IN ('archivado','estatus_general')`).get(s.id);
    const cuando = [ev && ev.f, s.no_reparar_en].filter(Boolean).sort().pop();
    if(!cuando || String(cuando).replace('T', ' ').slice(0, 19) > desde)
      return `la unidad ya no está activa (${s.estatus_general || 'archivada'})`;
  }
  return null;
}
// ¿La unidad cambió después de crear el pendiente? Regresa el motivo del cierre o null.
function motivoCierre(db, t){
  const clase = claseTarea(t);
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(t.siniestro_id);
  if(!s) return null;
  const general = motivoUnidadCerrada(db, t, s); // 12-dic-2026
  if(general) return general;
  // 29-dic-2026: la bienvenida vivía en dos lados sin conectar. Se cierra si en Mensajes ya quedó atendida o si ya caducó.
  if(t.disparador === 'alta_expediente'){
    const IA = require('./inicioAlejandra');
    if(IA.yaSeAviso(db, s.id, '5.1')) return 'la bienvenida ya quedó atendida en Mensajes a clientes';
    return IA.bienvenidaCaducada(s) ? 'la bienvenida no se envió a tiempo y ya no aplica' : null;
  }
  const desde = String(t.creado_en || '').replace('T', ' ').slice(0, 19);
  const cambio = campo => db.prepare(`SELECT valor_nuevo, fecha FROM auditoria WHERE entidad_tipo='siniestro' AND entidad_id=? AND campo=? AND fecha > ? ORDER BY id DESC LIMIT 1`).get(s.id, campo, desde);
  if(clase === 'seguimiento'){
    const pt = cambio('estatus_general') || cambio('archivado');
    if(s.archivado && pt) return 'la unidad quedó como pérdida total o archivada';
    const a = cambio('estado_autorizacion');
    if(s.estado_autorizacion === 'autorizada' && a && a.valor_nuevo === 'autorizada') return 'la aseguradora autorizó la unidad';
    return null;
  }
  if(clase === 'fecha'){
    const f = cambio('fecha_entrega_prevista');
    if(s.fecha_entrega_prevista && f) return `se puso fecha de entrega (${String(s.fecha_entrega_prevista).slice(0, 10).split('-').reverse().join('/')})`;
    return null;
  }
  if(clase === 'entrega'){
    if(s.fecha_entrega_real) return `se registró la entrega (${String(s.fecha_entrega_real).slice(0, 10).split('-').reverse().join('/')})`;
    return null;
  }
  if(clase === 'piezas'){
    const r = db.prepare(`SELECT COUNT(*) total,
        SUM(CASE WHEN pz.estatus NOT IN (${PIEZA_LISTA.map(() => '?').join(',')}) THEN 1 ELSE 0 END) faltan,
        SUM(CASE WHEN pz.estatus = 'Recibida físicamente' AND substr(COALESCE(pz.fecha_recepcion,''),1,10) >= ? THEN 1 ELSE 0 END) nuevas
      FROM piezas pz JOIN pedidos p ON p.id = pz.pedido_id WHERE p.siniestro_id = ?`).get(...PIEZA_LISTA, desde.slice(0, 10), s.id);
    if(r && r.total > 0 && !r.faltan && r.nuevas > 0) return 'ya se recibieron todas las piezas';
    return null;
  }
  return null;
}

// 28-dic-2026 (Roberto aprobó "que no se pueda cerrar un pendiente sin haberlo hecho"): el teléfono del March 0192253433A y
// la fecha de entrega y piezas de la HR-V 0191462258A se marcaron "Hecho" y en el tablero seguían vacíos. Cuando el
// pendiente pide un DATO del tablero, se revisa que ya esté. Regresa qué falta o null.
// Si de verdad no se pudo, se usa "Actualizar" (el pendiente sigue abierto con la explicación).
const sinAcentos = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const PIDE = '(?:captur|falta|consigu|consegu|pide|pedir|registr|agreg|anot|complet|poner|ponle|pon |toma)';
const pideDato = (d, dato) => new RegExp(PIDE + '[^.;]{0,60}\\b(?:' + dato + ')\\b').test(d);
function faltaParaCerrar(db, t, hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10)){
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(t.siniestro_id);
  if(!s || s.archivado || s.fecha_entrega_real && claseTarea(t) !== 'entrega') return null;
  const d = sinAcentos(t.descripcion), clase = claseTarea(t), vacio = v => !String(v == null ? '' : v).trim();
  if(pideDato(d, 'telefono|celular') && String(s.cliente_telefono || '').replace(/\D/g, '').length < 10) return 'el teléfono del cliente sigue vacío en el tablero';
  if(pideDato(d, 'correo del cliente|correo electronico|su correo') && !/@/.test(String(s.cliente_correo || ''))) return 'el correo del cliente sigue vacío en el tablero';
  if(pideDato(d, 'placas') && !/desmont|resguard|retir/.test(d) && vacio(s.placas)) return 'las placas siguen vacías en el tablero';
  if(pideDato(d, 'vin|numero de serie') && vacio(s.vin)) return 'el VIN sigue vacío en el tablero';
  if((clase === 'fecha' || /(captur|registr|asign|ponle|ponla|poner|pon )[^.;]{0,40}fecha de entrega/.test(d)) && !/^tr/i.test(String(s.ubicacion || ''))){
    const f = String(s.fecha_entrega_prevista || '').slice(0, 10);
    if(!f) return 'la unidad sigue sin fecha de entrega en el tablero';
    if(f < hoy) return `la fecha de entrega del tablero (${f.split('-').reverse().join('/')}) ya venció: falta la nueva`;
  }
  if(clase === 'entrega' && /registr/.test(d) && !s.fecha_entrega_real) return 'la entrega sigue sin registrarse en el tablero';
  if(/(carg|captur|sub)\w*[^.;]{0,40}pedido/.test(d) && !db.prepare('SELECT 1 FROM pedidos WHERE siniestro_id = ?').get(s.id)) return 'la unidad sigue sin pedido cargado en el tablero';
  if((clase === 'piezas' || (t.responsable_rol === 'jefe' && /pieza|pedido|refacc/.test(d))) && /(marc|registr|confirm|recibe|recibir|recibel|recibid)/.test(d) && /recib/.test(d)){
    const r = db.prepare(`SELECT SUM(CASE WHEN pz.estatus NOT IN (${PIEZA_LISTA.map(() => '?').join(',')}) THEN 1 ELSE 0 END) faltan,
        SUM(CASE WHEN pz.estatus = 'Recibida físicamente' AND substr(COALESCE(pz.fecha_recepcion,''),1,10) >= ? THEN 1 ELSE 0 END) nuevas
      FROM piezas pz JOIN pedidos p ON p.id = pz.pedido_id WHERE p.siniestro_id = ?`).get(...PIEZA_LISTA, String(t.creado_en || '').slice(0, 10), s.id);
    if(r && r.faltan > 0 && !r.nuevas) return `en el tablero no se ha recibido ninguna pieza nueva (faltan ${r.faltan})`;
  }
  return null;
}

// 29-dic-2026: pendientes de mensaje al cliente que se pueden quitar con "Ya no aplica" (con motivo). Las quejas (⭐) no.
function admiteNoAplica(t){
  const esMensaje = t.disparador === 'alta_expediente' || t.tipo === 'mensaje' || t.responsable_rol === 'vanessa';
  return esMensaje && claseTarea(t) !== 'seguimiento' && !/⭐|queja/i.test(String(t.descripcion || ''));
}

// Revisa los pendientes abiertos y cierra solos los que ya se cumplieron. Regresa cuántos cerró.
function revisarCierres(db){
  asegurar(db);
  const abiertas = db.prepare(`SELECT t.*, u.rol AS responsable_rol FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id
    WHERE t.estado IN ('pendiente','en_proceso')`).all();
  let n = 0;
  const cerrar = db.prepare(`UPDATE tareas SET estado='completada', completado_en=?, completado_por=NULL, cierre_auto=? WHERE id=?`);
  for(const t of abiertas){
    let m = null;
    try{ m = motivoCierre(db, t); }catch(e){ continue; }
    if(!m) continue;
    cerrar.run(new Date().toISOString(), m, t.id);
    try{ db.prepare(`INSERT INTO auditoria (entidad_tipo, entidad_id, accion, campo, valor_anterior, valor_nuevo, usuario_nombre) VALUES ('tarea', ?, 'cierre_automatico', 'estado', ?, 'completada', 'sistema')`).run(t.id, t.estado); }catch(e){}
    n++;
  }
  return n;
}

// Siguiente día hábil (lun-vie, sin festivos oficiales desde el 28-dic-2026) en hora de México, en AAAA-MM-DD.
function siguienteDiaHabil(desde = new Date()){
  const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone:'America/Mexico_City', year:'numeric', month:'2-digit', day:'2-digit' }).format(desde) + 'T12:00:00Z');
  do{ d.setUTCDate(d.getUTCDate() + 1); }while([0, 6].includes(d.getUTCDay()) || festivo(d.toISOString()));
  return d.toISOString().slice(0, 10);
}

module.exports = { asegurar, claseTarea, motivoCierre, faltaParaCerrar, admiteNoAplica, revisarCierres, siguienteDiaHabil };
