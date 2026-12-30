// Tareas y alertas del módulo de Alejandra: pendientes ligados a un expediente, manuales o automáticos.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { registrarAuditoria } = require('../utils');
const router = express.Router();
const TA = require('../tareasAuto'); // 10-dic-2026: comentario al cerrar, "Actualizar" en seguimientos y cierre automático
try{ TA.asegurar(db); }catch(e){ console.error('[tareas] asegurar', e && e.message); }

const ESTADOS = ['pendiente','en_proceso','completada','cancelada'];

router.get('/', requireAuth, (req, res)=>{
  const { siniestro_id, estado, responsable_id } = req.query;
  let sql = `SELECT t.*, u.nombre as responsable_nombre FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id WHERE 1=1`;
  const params = [];
  if(siniestro_id){ sql += ' AND t.siniestro_id = ?'; params.push(siniestro_id); }
  if(estado){ sql += ' AND t.estado = ?'; params.push(estado); }
  if(responsable_id){ sql += ' AND t.responsable_id = ?'; params.push(responsable_id); }
  sql += " ORDER BY (t.fecha_limite IS NULL OR t.fecha_limite = ''), t.fecha_limite ASC, t.creado_en DESC";
  res.json(db.prepare(sql).all(...params));
});

// 9-dic-2026. Roberto: "todo lo pendiente se le debe recordar diario a la persona responsable mediante el tablero".
// /mias = lo pendiente de quien entra (sale hasta arriba de su inicio con botón "Hecho");
// /equipo = todo lo pendiente de todos, por persona (solo Roberto: admin/jefe).
const SQL_PENDIENTES = `SELECT t.id, t.siniestro_id, t.tipo, t.disparador, t.descripcion, t.fecha_limite, t.estado, t.creado_en, t.responsable_id,
    u.nombre AS responsable_nombre, u.rol AS responsable_rol, s.numero, s.vehiculo, s.placas, s.aseguradora,
    CASE WHEN COALESCE(t.fecha_limite,'') != '' AND substr(t.fecha_limite,1,10) < date('now','-6 hours') THEN 1 ELSE 0 END AS vencida
  FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id LEFT JOIN siniestros s ON s.id = t.siniestro_id
  WHERE t.estado IN ('pendiente','en_proceso')`;
const ORDEN_PENDIENTES = ` ORDER BY vencida DESC, (t.fecha_limite IS NULL OR t.fecha_limite = ''), t.fecha_limite ASC, t.creado_en ASC`;
// 10-dic-2026: cada renglón trae su clase (seguimiento no se cierra a mano) y la última actualización escrita.
function conDetalle(filas){
  const nota = db.prepare('SELECT texto, usuario_nombre, creado_en FROM tareas_notas WHERE tarea_id = ? ORDER BY id DESC LIMIT 1');
  return filas.map(t => ({ ...t, clase: TA.claseTarea(t), admite_no_aplica: TA.admiteNoAplica(t), ultima_nota: nota.get(t.id) || null }));
}
router.get('/mias', requireAuth, (req, res)=>{
  try{ TA.revisarCierres(db); }catch(e){ console.error('[tareas] cierres', e && e.message); }
  res.json(conDetalle(db.prepare(SQL_PENDIENTES + ' AND t.responsable_id = ?' + ORDEN_PENDIENTES).all(req.session.user.id)));
});
router.get('/equipo', requireAuth, (req, res)=>{
  if(!['admin','jefe'].includes(req.session.user.rol)) return res.status(403).json({ error:'Solo Roberto ve los pendientes de todos.' });
  try{ TA.revisarCierres(db); }catch(e){ console.error('[tareas] cierres', e && e.message); }
  res.json(conDetalle(db.prepare(SQL_PENDIENTES + ORDEN_PENDIENTES).all()));
});
// 10-dic-2026. Roberto: "Necesito los comentarios" -> lo que se cerró hoy (a mano con su comentario, o solo).
router.get('/equipo/hechos', requireAuth, (req, res)=>{
  if(!['admin','jefe'].includes(req.session.user.rol)) return res.status(403).json({ error:'Solo Roberto ve los pendientes de todos.' });
  res.json(db.prepare(`SELECT t.id, t.siniestro_id, t.descripcion, t.completado_en, t.comentario_cierre, t.cierre_auto,
      u.nombre AS responsable_nombre, c.nombre AS completado_por_nombre, s.numero, s.vehiculo, s.placas
    FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id LEFT JOIN usuarios c ON c.id = t.completado_por LEFT JOIN siniestros s ON s.id = t.siniestro_id
    WHERE t.estado = 'completada' AND date(replace(substr(t.completado_en,1,19),'T',' '), '-6 hours') = date('now','-6 hours')
      AND (COALESCE(t.comentario_cierre,'') != '' OR COALESCE(t.cierre_auto,'') != '')
    ORDER BY t.completado_en DESC`).all());
});
// 28-dic-2026: si el pendiente pide un dato del tablero y sigue vacío, no se cierra (ver TA.faltaParaCerrar).
// Solo Roberto puede cerrarlo de todos modos (forzar), después de ver qué falta.
function noSePuedeCerrar(t, req){
  // En Pits Boca Carolina y Juan José son 'jefe' pero no el dueño: mismo criterio que la entrada (server/taller.js).
  const yo = req.session.user, dueno = require('../taller').rolesExentosEntrada.includes(yo.rol) && !yo.supervisa;
  if(dueno && (req.body || {}).forzar) return null;
  const falta = TA.faltaParaCerrar(db, t);
  if(!falta) return null;
  return { error: `Todavía no se puede marcar como hecho: ${falta}.${dueno ? '' : ' Captúralo primero. Si no se pudo, usa "Actualizar" y explica por qué.'}`, falta, puede_forzar: dueno };
}
// "Hecho" desde Mis pendientes: con comentario obligatorio. Los de seguimiento solo los cierra Roberto (o el sistema).
router.post('/:id/hecho', requireAuth, (req, res)=>{
  const t = db.prepare('SELECT t.*, u.rol AS responsable_rol FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id WHERE t.id = ?').get(req.params.id);
  if(!t) return res.status(404).json({ error:'Pendiente no encontrado.' });
  const yo = req.session.user, jefe = ['admin','jefe'].includes(yo.rol);
  if(!jefe && t.responsable_id !== yo.id) return res.status(403).json({ error:'Este pendiente no es tuyo.' });
  if(!['pendiente','en_proceso'].includes(t.estado)) return res.status(400).json({ error:'Ya estaba cerrado.' });
  const comentario = String((req.body || {}).comentario || '').trim();
  if(comentario.length < 5) return res.status(400).json({ error:'Escribe qué hiciste (lo ve Roberto).' });
  if(TA.claseTarea(t) === 'seguimiento' && !jefe) return res.status(400).json({ error:'Los seguimientos no se cierran a mano: usa "Actualizar". Se cierran solos cuando la aseguradora autoriza.' });
  const falta = noSePuedeCerrar(t, req); if(falta) return res.status(409).json(falta);
  marcarBienvenida(t, 'ya_avisado', '', yo); // 29-dic-2026
  db.prepare(`UPDATE tareas SET estado='completada', completado_en=?, completado_por=?, comentario_cierre=? WHERE id=?`).run(new Date().toISOString(), yo.id, comentario, t.id);
  registrarAuditoria(db, { entidad_tipo:'tarea', entidad_id:t.id, accion:'hecho', campo:'estado', valor_anterior:t.estado, valor_nuevo:'completada: ' + comentario, usuario:yo });
  res.json({ ok:true });
});
// 29-dic-2026: "Ya no aplica" (solo mensajes a clientes, con motivo). Roberto lo ve en "Hechos hoy".
router.post('/:id/no-aplica', requireAuth, (req, res)=>{
  const t = db.prepare('SELECT t.*, u.rol AS responsable_rol FROM tareas t LEFT JOIN usuarios u ON u.id = t.responsable_id WHERE t.id = ?').get(req.params.id);
  if(!t) return res.status(404).json({ error:'Pendiente no encontrado.' });
  const yo = req.session.user;
  if(!['admin','jefe'].includes(yo.rol) && t.responsable_id !== yo.id) return res.status(403).json({ error:'Este pendiente no es tuyo.' });
  if(!['pendiente','en_proceso'].includes(t.estado)) return res.status(400).json({ error:'Ya estaba cerrado.' });
  if(!TA.admiteNoAplica(t)) return res.status(400).json({ error:'Este pendiente sí hay que hacerlo. Si no se ha podido, usa "Actualizar".' });
  const motivo = String((req.body || {}).motivo || '').trim().slice(0, 300);
  if(motivo.length < 5) return res.status(400).json({ error:'Escribe por qué ya no aplica.' });
  marcarBienvenida(t, 'no_aplica', motivo, yo);
  db.prepare(`UPDATE tareas SET estado='completada', completado_en=?, completado_por=?, comentario_cierre=? WHERE id=?`).run(new Date().toISOString(), yo.id, '🚫 Ya no aplica: ' + motivo, t.id);
  registrarAuditoria(db, { entidad_tipo:'tarea', entidad_id:t.id, accion:'no_aplica', campo:'estado', valor_anterior:t.estado, valor_nuevo:'ya no aplica: ' + motivo, usuario:yo });
  res.json({ ok:true });
});
// La bienvenida cerrada en Mis pendientes también sale de Mensajes a clientes.
function marcarBienvenida(t, modo, motivo, usuario){
  if(t.disparador !== 'alta_expediente') return;
  const IA = require('../inicioAlejandra');
  if(!IA.yaSeAviso(db, t.siniestro_id, '5.1')) IA.registrarAviso(db, { siniestroId: t.siniestro_id, codigo:'5.1', tipo:'aviso', modo, motivo, usuario });
}
// "Actualizar" un seguimiento: qué dijo la aseguradora; pasa al siguiente día hábil (o a la fecha que pongan).
router.post('/:id/actualizar', requireAuth, (req, res)=>{
  const t = db.prepare('SELECT * FROM tareas WHERE id = ?').get(req.params.id);
  if(!t) return res.status(404).json({ error:'Pendiente no encontrado.' });
  const yo = req.session.user;
  if(!['admin','jefe'].includes(yo.rol) && t.responsable_id !== yo.id) return res.status(403).json({ error:'Este pendiente no es tuyo.' });
  if(!['pendiente','en_proceso'].includes(t.estado)) return res.status(400).json({ error:'Ya estaba cerrado.' });
  const texto = String((req.body || {}).texto || '').trim();
  if(texto.length < 5) return res.status(400).json({ error:'Escribe qué te dijeron o qué hiciste.' });
  const f = String((req.body || {}).fecha_limite || '');
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : TA.siguienteDiaHabil();
  db.prepare('INSERT INTO tareas_notas (tarea_id, texto, usuario_id, usuario_nombre) VALUES (?,?,?,?)').run(t.id, texto, yo.id, yo.nombre);
  db.prepare("UPDATE tareas SET fecha_limite=?, estado='en_proceso' WHERE id=?").run(fecha, t.id);
  registrarAuditoria(db, { entidad_tipo:'tarea', entidad_id:t.id, accion:'actualizacion', campo:'fecha_limite', valor_anterior:t.fecha_limite, valor_nuevo:`${fecha}: ${texto}`, usuario:yo });
  res.json({ ok:true, fecha_limite: fecha });
});

router.post('/', requireAuth, (req, res)=>{
  const b = req.body;
  if(!b.siniestro_id) return res.status(400).json({ error:'La tarea debe ligarse a un expediente.' });
  if(!b.descripcion || !String(b.descripcion).trim()) return res.status(400).json({ error:'Describe la tarea.' });
  const siniestro = db.prepare('SELECT id FROM siniestros WHERE id = ?').get(b.siniestro_id);
  if(!siniestro) return res.status(400).json({ error:'El expediente indicado no existe.' });

  const info = db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,responsable_id,fecha_limite,estado,origen,disparador,creado_por)
    VALUES (?,?,?,?,?,'pendiente','manual',?,?)`)
    .run(b.siniestro_id, b.tipo||'', String(b.descripcion).trim(), b.responsable_id||req.session.user.id, b.fecha_limite||'', b.disparador||null, req.session.user.id);
  res.status(201).json(db.prepare('SELECT t.*, u.nombre as responsable_nombre FROM tareas t LEFT JOIN usuarios u ON u.id=t.responsable_id WHERE t.id=?').get(info.lastInsertRowid));
});

router.patch('/:id', requireAuth, (req, res)=>{
  const anterior = db.prepare('SELECT * FROM tareas WHERE id = ?').get(req.params.id);
  if(!anterior) return res.status(404).json({ error:'Tarea no encontrada.' });
  if(req.body.estado && !ESTADOS.includes(req.body.estado)) return res.status(400).json({ error:'Estado de tarea inválido.' });

  const nuevo = { ...anterior };
  ['descripcion','responsable_id','fecha_limite','estado'].forEach(c=>{ if(req.body[c] !== undefined) nuevo[c] = req.body[c]; });

  const completando = anterior.estado !== 'completada' && nuevo.estado === 'completada';
  // 28-dic-2026: por aquí se podía cerrar sin comentario ni revisión; ahora lleva las mismas reglas que "Hecho".
  const comentario = String(req.body.comentario || '').trim();
  if(completando){
    const conRol = { ...anterior, responsable_rol: (db.prepare('SELECT rol FROM usuarios WHERE id = ?').get(anterior.responsable_id) || {}).rol };
    const falta = noSePuedeCerrar(conRol, req); if(falta) return res.status(409).json(falta);
    if(comentario.length < 5 && !['admin','jefe'].includes(req.session.user.rol)) return res.status(400).json({ error:'Escribe qué hiciste (lo ve Roberto).' });
  }
  const completadoEn = completando ? new Date().toISOString() : anterior.completado_en;
  const completadoPor = completando ? req.session.user.id : anterior.completado_por;

  db.prepare(`UPDATE tareas SET descripcion=?,responsable_id=?,fecha_limite=?,estado=?,completado_en=?,completado_por=? WHERE id=?`)
    .run(nuevo.descripcion, nuevo.responsable_id, nuevo.fecha_limite, nuevo.estado, completadoEn, completadoPor, req.params.id);
  if(completando && comentario) db.prepare('UPDATE tareas SET comentario_cierre=? WHERE id=?').run(comentario, req.params.id);
  registrarAuditoria(db, { entidad_tipo:'tarea', entidad_id: req.params.id, accion:'edicion', campo:'estado',
    valor_anterior: anterior.estado, valor_nuevo: nuevo.estado, usuario: req.session.user });
  res.json(db.prepare('SELECT t.*, u.nombre as responsable_nombre FROM tareas t LEFT JOIN usuarios u ON u.id=t.responsable_id WHERE t.id=?').get(req.params.id));
});

module.exports = router;
