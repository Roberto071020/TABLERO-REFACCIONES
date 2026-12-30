// 30-dic-2026: reporte en Excel de los pendientes de quien lo pide -- ver server/misPendientes.js.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const M = require('../misPendientes');
const router = express.Router();

router.get('/excel', requireAuth, requireRole('orlando','vanessa','beto','operativo','atencion_cliente','admin','jefe'), (req, res) => {
  const u = req.session.user, hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
  const nombre = String(u.nombre || '').split(' ')[0].normalize('NFD').replace(/[^A-Za-z]/g, '') || 'mios';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Pendientes_${nombre}_${hoy}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(require('../xlsxSimple').libro('Pendientes', M.COLUMNAS, M.filas(db, u)));
});
module.exports = router;
