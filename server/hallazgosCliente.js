// ===================== Aviso al cliente: fallas ajenas al siniestro (30-nov-2026) =====================
// Roberto, al ver en el grupo "por favor pedirle al dueño del kwid que su batería no sirve ya no retiene carga":
// "Que sugieres para esos casos como lo de la batería" -> propuesta aprobada ("Dale"):
//   1. Beto u Orlando (o la oficina) registran lo que encontraron (batería, llantas, balatas...) y, si quieren, una foto.
//   2. A Alejandra le aparece en su inicio con el mensaje para el cliente ya armado.
//   3. Ale anota qué contestó: lo trae él, se lo conseguimos o no quiere. Queda constancia de que se le avisó.
//   4. Si sigue sin respuesta al entregar, se lo recuerda en la ventana de entrega.
const ROLES_REGISTRAR = ['beto', 'orlando', 'operativo', 'atencion_cliente', 'vanessa', 'admin', 'jefe'];
const ROLES_ATENDER = ['atencion_cliente', 'vanessa', 'operativo', 'admin', 'jefe'];
const RESPUESTAS = { trae:'Lo trae él', conseguimos:'Se lo conseguimos', no_quiere:'No quiere' };

function asegurarTabla(db){
  db.exec(`CREATE TABLE IF NOT EXISTS hallazgos_cliente (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    siniestro_id INTEGER NOT NULL,
    descripcion TEXT NOT NULL,
    registrado_por_id INTEGER,
    registrado_por TEXT,
    creado_en TEXT NOT NULL DEFAULT (datetime('now')),
    avisado_en TEXT,
    avisado_por TEXT,
    respuesta TEXT,
    respuesta_nota TEXT,
    cerrado_en TEXT,
    cerrado_por TEXT
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_hallazgos_cliente_sin ON hallazgos_cliente(siniestro_id)`);
}

const primerNombre = u => String((u && u.nombre) || '').trim().split(/\s+/)[0] || '';

function mensajeCliente(h){
  const nombre = String(h.cliente_nombre || '').trim().split(/\s+/)[0];
  const desc = String(h.descripcion || '').trim().replace(/[.\s]+$/, '');
  const vehiculo = String(h.vehiculo || '').trim() || 'vehículo';
  return `Hola${nombre ? ' ' + nombre : ''}, le escribimos de ${require('./taller').nombre}. Al revisar su ${vehiculo} encontramos algo que no forma parte de la reparación del seguro: ${desc}. `
    + `Se lo comentamos para que esté enterado. ¿Usted lo trae o quiere que se lo consigamos?`;
}

function telefono10(t){
  const d = String(t || '').replace(/\D/g, '');
  const n = d.length === 12 && d.startsWith('52') ? d.slice(2) : d.length === 13 && d.startsWith('521') ? d.slice(3) : d;
  return n.length === 10 ? n : null;
}

// Abiertos (sin respuesta), del más viejo al más nuevo. siniestroId opcional (ventana de entrega).
function abiertos(db, siniestroId){
  const filas = db.prepare(`SELECT h.*, s.numero, s.vehiculo, s.placas, s.aseguradora, s.cliente_nombre, s.cliente_telefono, s.fecha_entrega_real
    FROM hallazgos_cliente h JOIN siniestros s ON s.id = h.siniestro_id
    WHERE h.cerrado_en IS NULL ${siniestroId ? 'AND h.siniestro_id = ?' : ''} ORDER BY h.id`).all(...(siniestroId ? [siniestroId] : []));
  return filas.map(h => {
    const fotos = db.prepare(`SELECT id FROM archivos WHERE entidad_tipo='siniestro' AND entidad_id=? AND tipo='foto' AND etapa='aviso_cliente' AND eliminado=0 ORDER BY id`)
      .all(h.siniestro_id).map(a => a.id);
    return { ...h, estado: h.avisado_en ? 'esperando_respuesta' : 'por_avisar', telefono: telefono10(h.cliente_telefono),
      mensaje: mensajeCliente(h), fotos, entregada: !!(h.fecha_entrega_real && String(h.fecha_entrega_real).trim()) };
  });
}

// Unidades donde se puede registrar: en el taller o circulando, sin entregar ni archivar.
function unidadesParaRegistrar(db){
  return db.prepare(`SELECT id, numero, vehiculo, placas, aseguradora, ubicacion FROM siniestros
    WHERE archivado = 0 AND estatus_general != 'Cerrado' AND (fecha_entrega_real IS NULL OR fecha_entrega_real = '')
    ORDER BY CASE WHEN ubicacion LIKE 'Piso%' THEN 0 ELSE 1 END, vehiculo, numero`).all();
}

function registrar(db, { siniestro_id, descripcion }, usuario){
  const { registrarAuditoria } = require('./utils');
  const desc = String(descripcion || '').trim();
  if(!desc) throw Object.assign(new Error('Escribe qué encontraste (ej. la batería ya no retiene carga).'), { status: 400 });
  const s = db.prepare('SELECT id, numero, vehiculo FROM siniestros WHERE id = ?').get(siniestro_id);
  if(!s) throw Object.assign(new Error('Unidad no encontrada.'), { status: 404 });
  const info = db.prepare(`INSERT INTO hallazgos_cliente (siniestro_id, descripcion, registrado_por_id, registrado_por) VALUES (?,?,?,?)`)
    .run(s.id, desc.slice(0, 500), usuario && usuario.id || null, primerNombre(usuario) || null);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'aviso_cliente_registrado', valor_nuevo:'Aviso al cliente: ' + desc, usuario });
  avisarAle(db, s, desc, primerNombre(usuario));
  return db.prepare('SELECT * FROM hallazgos_cliente WHERE id = ?').get(info.lastInsertRowid);
}

// Aviso al celular de Alejandra (si tiene los avisos activados). No detiene nada si falla.
function avisarAle(db, s, desc, quien){
  try{
    const push = require('./push');
    if(!push.configurado()) return;
    push.asegurarTablas(db);
    const ales = db.prepare(`SELECT id FROM usuarios WHERE activo = 1 AND rol = 'atencion_cliente'`).all();
    const aviso = { titulo:`📣 Avisar al cliente: ${s.vehiculo || s.numero}`, cuerpo:`${quien ? quien + ': ' : ''}${desc}`, tag:'hallazgo-' + s.id, url:'/' };
    for(const u of ales) push.enviarAUsuario(db, u.id, aviso, push.enviarReal).catch(() => {});
  }catch(e){ console.error('[aviso-cliente] push:', e && e.message); }
}

function marcarAvisado(db, id, usuario, medio){
  const { registrarAuditoria } = require('./utils');
  const h = db.prepare('SELECT * FROM hallazgos_cliente WHERE id = ?').get(id);
  if(!h) throw Object.assign(new Error('Aviso no encontrado.'), { status: 404 });
  if(h.cerrado_en) throw Object.assign(new Error('Este aviso ya estaba cerrado.'), { status: 400 });
  if(!h.avisado_en){
    db.prepare(`UPDATE hallazgos_cliente SET avisado_en = datetime('now'), avisado_por = ? WHERE id = ?`).run(primerNombre(usuario) || null, id);
    registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:h.siniestro_id, accion:'aviso_cliente_avisado',
      valor_nuevo:`Se le avisó al cliente (${medio === 'whatsapp' ? 'WhatsApp' : 'en persona o por teléfono'}): ${h.descripcion}`, usuario });
  }
  return db.prepare('SELECT * FROM hallazgos_cliente WHERE id = ?').get(id);
}

function registrarRespuesta(db, id, { respuesta, nota }, usuario){
  const { registrarAuditoria } = require('./utils');
  if(!RESPUESTAS[respuesta]) throw Object.assign(new Error('Respuesta no válida.'), { status: 400 });
  const h = db.prepare('SELECT * FROM hallazgos_cliente WHERE id = ?').get(id);
  if(!h) throw Object.assign(new Error('Aviso no encontrado.'), { status: 404 });
  if(h.cerrado_en) throw Object.assign(new Error('Este aviso ya estaba cerrado.'), { status: 400 });
  const quien = primerNombre(usuario) || null;
  const n = String(nota || '').trim().slice(0, 300);
  db.prepare(`UPDATE hallazgos_cliente SET respuesta = ?, respuesta_nota = ?, cerrado_en = datetime('now'), cerrado_por = ?,
      avisado_en = COALESCE(avisado_en, datetime('now')), avisado_por = COALESCE(avisado_por, ?) WHERE id = ?`).run(respuesta, n || null, quien, quien, id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:h.siniestro_id, accion:'aviso_cliente_respuesta',
    valor_nuevo:`${h.descripcion} → ${RESPUESTAS[respuesta]}${n ? ' (' + n + ')' : ''}`, usuario });
  return db.prepare('SELECT * FROM hallazgos_cliente WHERE id = ?').get(id);
}

module.exports = { ROLES_REGISTRAR, ROLES_ATENDER, RESPUESTAS, asegurarTabla, mensajeCliente, abiertos, unidadesParaRegistrar,
  registrar, marcarAvisado, registrarRespuesta };
