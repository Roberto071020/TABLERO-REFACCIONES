// Lista para reparar + Citas a reparación (16-dic-2026) -- ver server/citasReparacion.js.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole, requireRoleOCubreDani } = require('../auth');
const C = require('../citasReparacion');
const router = express.Router();
const ROLES_REFACCIONES = ['operativo', 'admin', 'jefe'];
const ROLES_AGENDA = ['atencion_cliente', 'operativo', 'admin', 'jefe', 'vanessa'];
const responder = fn => (req, res) => { try{ res.json(fn(req)); }catch(e){ res.status(e.status || 500).json({ error: e.message, codigo: e.codigo }); } };

// La agenda la ven todos.
router.get('/', requireAuth, responder(req => C.agenda(db, Math.min(31, Number(req.query.dias) || 14))));
router.get('/horarios', requireAuth, responder(req => ({ fecha: req.query.fecha, horarios: C.horariosDe(String(req.query.fecha || '')),
  citas: C.agenda(db, 31).dias.find(d => d.fecha === req.query.fecha) || null, max_por_dia: C.MAX_POR_DIA, max_con_extra: C.MAX_CON_EXTRA })));
router.get('/por-revisar', requireAuth, requireRoleOCubreDani(...ROLES_REFACCIONES), responder(() => ({ unidades: C.porRevisar(db) })));
router.post('/lista/:id', requireAuth, requireRoleOCubreDani(...ROLES_REFACCIONES), responder(req =>
  C.marcarLista(db, { siniestroId: Number(req.params.id), tipo: req.body && req.body.tipo, nota: req.body && req.body.nota, usuario: req.session.user })));
router.post('/', requireAuth, requireRole(...ROLES_AGENDA), responder(req => {
  const b = req.body || {};
  return C.agendar(db, { siniestroId: Number(b.siniestro_id), fecha: b.fecha, hora: b.hora, motivo: b.motivo, autorizo: b.autorizo, usuario: req.session.user });
}));
router.post('/:id/cancelar', requireAuth, requireRole(...ROLES_AGENDA), responder(req =>
  C.cancelar(db, { citaId: Number(req.params.id), motivo: req.body && req.body.motivo, usuario: req.session.user })));

module.exports = router;
