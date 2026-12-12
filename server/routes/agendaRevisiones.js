// Agenda de revisiones (12-dic-2026) -- ver server/agendaRevisiones.js.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { registrarAuditoria } = require('../utils');
const A = require('../agendaRevisiones');
const router = express.Router();
try{ A.asegurar(db); }catch(e){ console.error('[agenda] asegurar', e && e.message); }

const responder = (res, e) => res.status(e.status || 500).json({ error: e.status ? e.message : 'No se pudo guardar.' });

router.get('/', requireAuth, requireRole(...A.ROLES), (req, res) => {
  res.json(A.vista(db, req.query.desde, req.query.dias));
});
// Unidades en tránsito para ligar la cita (búsqueda por siniestro, placas o vehículo).
router.get('/buscar', requireAuth, requireRole(...A.ROLES), (req, res) => {
  const q = String(req.query.q || '').trim();
  if(q.length < 3) return res.json([]);
  res.json(db.prepare(`SELECT id, numero, vehiculo, placas, aseguradora, ubicacion, cliente_nombre, cliente_telefono FROM siniestros
    WHERE archivado = 0 AND fecha_entrega_real IS NULL AND (numero LIKE ? OR placas LIKE ? OR vehiculo LIKE ?) ORDER BY id DESC LIMIT 10`).all(`%${q}%`, `%${q}%`, `%${q}%`));
});
router.post('/', requireAuth, requireRole(...A.ROLES), (req, res) => {
  try{
    const a = A.agendar(db, req.body || {}, req.session.user);
    registrarAuditoria(db, { entidad_tipo:'agenda_revision', entidad_id:a.id, accion:'agendar', campo:'fecha', valor_nuevo:`${a.fecha} ${a.hora} (${a.duracion} min) ${a.vehiculo || ''}`, usuario:req.session.user });
    res.status(201).json(a);
  }catch(e){ responder(res, e); }
});
router.post('/:id/accion', requireAuth, requireRole(...A.ROLES), (req, res) => {
  try{
    const a = A.cambiar(db, Number(req.params.id), req.body || {}, req.session.user);
    registrarAuditoria(db, { entidad_tipo:'agenda_revision', entidad_id:a.id, accion:String((req.body || {}).accion), campo:'estado', valor_nuevo:`${a.estado} ${a.fecha} ${a.hora}`, usuario:req.session.user });
    res.json(a);
  }catch(e){ responder(res, e); }
});
module.exports = router;
