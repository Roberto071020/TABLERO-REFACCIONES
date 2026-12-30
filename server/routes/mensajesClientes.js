// Mensajes a clientes (16-dic-2026) -- ver server/mensajesClientes.js. Vanessa es la responsable; Alejandra y Daniela
// ven la misma lista y también pueden enviar. El envío se confirma con la ruta del inicio de Alejandra
// (POST /api/inicio-alejandra/:id/aviso), que registra quién lo mandó y lo saca de la lista de todas.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const MC = require('../mensajesClientes');
const router = express.Router();

router.get('/', requireAuth, requireRole(...MC.ROLES_MENSAJES), (req, res) => {
  try{ res.json({ ...MC.listar(db), ...(req.session.user.rol === 'admin' ? { perdidos: MC.perdidosDelMes(db) } : {}) }); }
  catch(e){ res.status(500).json({ error: e.message }); }
});

module.exports = router;
