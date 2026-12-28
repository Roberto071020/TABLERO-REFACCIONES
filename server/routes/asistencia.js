// Registro de entrada del personal (9-nov-2026) -- ver server/asistencia.js.
const express = require('express');
const fs = require('fs');
const db = require('../db');
const { requireAuth, requireRole, requireRoleDueno } = require('../auth');
const { registrarAuditoria } = require('../utils');
const A = require('../asistencia');
const router = express.Router();

// ¿Esta persona tiene que registrarse hoy y ya lo hizo?
router.get('/estado', requireAuth, (req, res) => {
  const u = req.session.user;
  const { fecha } = A.ahoraMX();
  const taller = A.leerTaller(db);
  // Mientras Roberto no marque la ubicación del taller, nadie queda bloqueado.
  const requiere = A.debeRegistrarHoy(u, fecha) && !!taller; // 28-dic-2026: en festivo no se pide
  const r = db.prepare(`SELECT hora_local, retardo FROM asistencia WHERE usuario_id = ? AND fecha = ?`).get(u.id, fecha);
  res.json({ fecha, requiere, registrado: !!r, hora: r ? r.hora_local : null, retardo: r ? A.esRetardo(r.hora_local) : false, racha: r ? A.racha(db, u.id, fecha) : 0,
    taller_configurado: !!taller, hora_entrada: A.HORA_ENTRADA, tolerancia: A.HORA_TOLERANCIA, remoto: require('../periodoRemoto').entradaRemota(u, fecha) });
});

router.post('/entrada', requireAuth, (req, res) => {
  const u = req.session.user;
  if(!A.requiereRegistro(u)) return res.status(400).json({ error:'Tu usuario no necesita registrar entrada.' });
  const { fecha, hora } = A.ahoraMX();
  const ya = db.prepare(`SELECT hora_local, retardo FROM asistencia WHERE usuario_id = ? AND fecha = ?`).get(u.id, fecha);
  if(ya) return res.json({ ok:true, hora: ya.hora_local, retardo: A.esRetardo(ya.hora_local), ya_registrado: true, racha: A.racha(db, u.id, fecha), primero: A.esPrimeroDelDia(db, u.id, fecha) });
  const remoto = require('../periodoRemoto').entradaRemota(u, fecha); // 3-dic-2026: Daniela desde casa (15-31 dic)
  const v = A.validarEntrada(A.leerTaller(db), req.body || {}, { remoto });
  if(!v.ok){
    // Queda constancia de los intentos rechazados (por ejemplo, desde fuera del taller).
    registrarAuditoria(db, { entidad_tipo:'asistencia', entidad_id: u.id, accion:'entrada_rechazada', campo: v.distancia != null ? 'distancia_m' : null,
      valor_nuevo: v.distancia != null ? v.distancia : v.error, usuario: u });
    return res.status(400).json({ error: v.error });
  }
  const foto = A.guardarFoto(fecha, u.id, v.buf);
  const retardo = A.esRetardo(hora) ? 1 : 0;
  try{
    const info = db.prepare(`INSERT INTO asistencia (usuario_id, usuario_nombre, fecha, hora_local, retardo, lat, lng, precision_m, distancia_m, foto_ruta, ip, dispositivo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.id, u.nombre, fecha, hora, retardo, v.lat, v.lng, v.precision, v.distancia, foto,
      String(req.ip || ''), String(req.get('user-agent') || '').slice(0, 200));
    registrarAuditoria(db, { entidad_tipo:'asistencia', entidad_id: info.lastInsertRowid, accion: v.remoto ? 'entrada_desde_casa' : 'entrada', campo:'hora_local', valor_nuevo: hora, usuario: u });
  }catch(e){
    if(!String(e).includes('UNIQUE')) throw e; // doble toque: ya quedó registrada
  }
  // Para el festejo en pantalla: racha de días a tiempo y si fue el primero en llegar.
  res.json({ ok:true, hora, retardo: !!retardo, racha: A.racha(db, u.id, fecha), primero: A.esPrimeroDelDia(db, u.id, fecha) });
});

// Roberto marca la ubicación del taller desde su celular, estando ahí.
router.post('/taller', requireAuth, requireRole('admin'), (req, res) => {
  const lat = Number(req.body && req.body.lat), lng = Number(req.body && req.body.lng), precision = Number(req.body && req.body.precision);
  if(!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return res.status(400).json({ error:'Ubicación inválida.' });
  const anterior = A.leerTaller(db);
  A.guardarTaller(db, { lat, lng, precision: Number.isFinite(precision) ? Math.round(precision) : null });
  registrarAuditoria(db, { entidad_tipo:'configuracion', entidad_id: 0, accion:'edicion', campo:'taller_ubicacion',
    valor_anterior: anterior ? `${anterior.lat},${anterior.lng}` : null, valor_nuevo: `${lat},${lng}`, usuario: req.session.user });
  res.json({ ok:true, precision: Number.isFinite(precision) ? Math.round(precision) : null });
});

router.get('/hoy', requireAuth, requireRoleDueno('admin', 'jefe'), (req, res) => {
  res.json(A.entradasDeHoy(db));
});

// 22-dic-2026: conteo de faltas y retardos por mes (desde enero 2027). ?mes=AAAA-MM (por defecto el mes actual).
router.get('/conteo', requireAuth, requireRoleDueno('admin', 'jefe'), (req, res) => {
  const { fecha } = A.ahoraMX();
  const mes = /^\d{4}-\d{2}$/.test(String(req.query.mes || '')) ? String(req.query.mes) : fecha.slice(0, 7);
  res.json(A.conteoMes(db, mes, fecha));
});

// 28-dic-2026: justificar una falta o un retardo (o varios días). Solo Roberto (ver server/asistencia.js).
router.post('/justificar', requireAuth, requireRole('admin'), (req, res) => {
  try{
    const r = A.justificar(db, req.body || {}, req.session.user);
    registrarAuditoria(db, { entidad_tipo:'asistencia', entidad_id: r.usuario_id, accion:'justificacion', campo:'fecha',
      valor_nuevo: `${r.nombre}: ${r.dias[0]}${r.dias.length > 1 ? ' a ' + r.dias[r.dias.length - 1] : ''} — ${r.motivo}`, usuario: req.session.user });
    res.json(r);
  }catch(e){ if(!e.status) throw e; res.status(e.status).json({ error: e.message }); }
});
router.delete('/justificar/:id', requireAuth, requireRole('admin'), (req, res) => {
  try{
    const j = A.quitarJustificacion(db, req.params.id);
    registrarAuditoria(db, { entidad_tipo:'asistencia', entidad_id: j.usuario_id, accion:'justificacion_quitada', campo:'fecha', valor_anterior: `${j.fecha} — ${j.motivo}`, usuario: req.session.user });
    res.json({ ok: true });
  }catch(e){ if(!e.status) throw e; res.status(e.status).json({ error: e.message }); }
});

router.get('/:id/foto', requireAuth, (req, res) => {
  const r = db.prepare(`SELECT usuario_id, foto_ruta FROM asistencia WHERE id = ?`).get(req.params.id);
  if(!r || !r.foto_ruta) return res.status(404).json({ error:'Sin foto.' });
  const u = req.session.user;
  if((!['admin', 'jefe'].includes(u.rol) || u.supervisa) && u.id !== r.usuario_id) return res.status(403).json({ error:'No tienes permiso.' });
  const p = A.rutaFoto(r.foto_ruta);
  if(!p || !fs.existsSync(p)) return res.status(404).json({ error:'Sin foto.' });
  res.type('image/jpeg').sendFile(p);
});

module.exports = router;
