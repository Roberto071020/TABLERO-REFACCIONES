// Actualización rápida de unidades (4-nov-2026) -- ver server/actualizacionUnidades.js.
// Solo propietario/jefe: cambia datos de muchos expedientes a la vez.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole, requireRoleDueno } = require('../auth');
const { analizar, aplicar, limpiarSalida, revertirArchivado } = require('../actualizacionUnidades');
const router = express.Router();

router.post('/validar', requireAuth, requireRoleDueno('admin','jefe'), (req, res)=>{
  const r = analizar(db, req.body && req.body.texto, { archivarFaltantes: !!(req.body && req.body.archivar_faltantes) });
  if(r.error) return res.status(400).json({ error: r.error });
  res.json(limpiarSalida(r));
});

router.post('/confirmar', requireAuth, requireRoleDueno('admin','jefe'), (req, res)=>{
  const r = aplicar(db, req.body && req.body.texto, req.session.user, { archivarFaltantes: !!(req.body && req.body.archivar_faltantes) });
  if(r.error) return res.status(400).json({ error: r.error });
  res.json(limpiarSalida(r));
});

router.post('/revertir-archivado', requireAuth, requireRoleDueno('admin','jefe'), (req, res)=>{
  const lote = String((req.body && req.body.lote) || '');
  if(!lote) return res.status(400).json({ error:'Falta el lote.' });
  res.json(revertirArchivado(db, lote, req.session.user));
});

module.exports = router;
