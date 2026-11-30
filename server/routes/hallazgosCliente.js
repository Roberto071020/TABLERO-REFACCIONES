// Aviso al cliente: fallas ajenas al siniestro (30-nov-2026) -- ver server/hallazgosCliente.js.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const H = require('../hallazgosCliente');
const router = express.Router();

const responder = (res, fn) => { try{ res.json(fn()); }catch(e){ res.status(e.status || 500).json({ error: e.message }); } };

// Lista de Ale (abiertos). ?siniestro_id= para la ventana de entrega.
router.get('/', requireAuth, requireRole(...H.ROLES_ATENDER), (req, res) => {
  const sid = req.query.siniestro_id ? Number(req.query.siniestro_id) : null;
  res.json({ avisos: H.abiertos(db, sid) });
});

router.get('/unidades', requireAuth, requireRole(...H.ROLES_REGISTRAR), (req, res) => res.json({ unidades: H.unidadesParaRegistrar(db) }));

router.post('/', requireAuth, requireRole(...H.ROLES_REGISTRAR), (req, res) => {
  try{ res.status(201).json(H.registrar(db, req.body || {}, req.session.user)); }
  catch(e){ res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:id/avisado', requireAuth, requireRole(...H.ROLES_ATENDER), (req, res) =>
  responder(res, () => H.marcarAvisado(db, Number(req.params.id), req.session.user, (req.body || {}).medio)));

router.post('/:id/respuesta', requireAuth, requireRole(...H.ROLES_ATENDER), (req, res) =>
  responder(res, () => H.registrarRespuesta(db, Number(req.params.id), req.body || {}, req.session.user)));

module.exports = router;
