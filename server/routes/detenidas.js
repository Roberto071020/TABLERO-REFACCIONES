// Unidades detenidas y a quién le toca destrabarlas (10-nov-2026) -- ver server/detenidas.js.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRoleOCubreDani } = require('../auth');
const { detenidasPara, MOTIVOS, resolverPorRefacciones } = require('../detenidas');
const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  res.json({ detenidas: detenidasPara(db, req.session.user.rol), motivos: MOTIVOS });
});

// 18-dic-2026 (Roberto): Daniela libera las detenidas por pieza cuando ya se resolvió (ver server/detenidas.js).
router.post('/:id/resuelta', requireAuth, requireRoleOCubreDani('operativo', 'jefe', 'admin'), (req, res) => {
  const r = resolverPorRefacciones(db, Number(req.params.id), req.session.user, req.body && req.body.nota);
  if(r.error) return res.status(r.status || 400).json({ error: r.error });
  res.json(r);
});

module.exports = router;
