// Mensajes a clientes (16-dic-2026) -- ver server/mensajesClientes.js. Vanessa es la responsable; Alejandra y Daniela
// ven la misma lista y también pueden enviar. El envío se confirma con la ruta del inicio de Alejandra
// (POST /api/inicio-alejandra/:id/aviso), que registra quién lo mandó y lo saca de la lista de todas.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const MC = require('../mensajesClientes');
const ME = require('../mensajesEspeciales');
const { hoyMX } = require('../inicioAlejandra');
const router = express.Router();
const roles = requireRole(...MC.ROLES_MENSAJES);

router.get('/', requireAuth, requireRole(...MC.ROLES_MENSAJES), (req, res) => {
  try{ res.json({ ...MC.listar(db), pausadas: ME.pausadas(db, hoyMX()), ...(req.session.user.rol === 'admin' ? { perdidos: MC.perdidosDelMes(db) } : {}) }); }
  catch(e){ res.status(500).json({ error: e.message }); }
});

// 31-dic-2026: "No mandar" (con motivo y fecha para volver a avisar) y teléfono repetido -- ver server/mensajesEspeciales.js.
const intenta = f => (req, res) => { try{ ME.asegurar(db); res.json(f(req)); }catch(e){ res.status(e.status || 500).json({ error: e.message }); } };
router.post('/:id/pausa', requireAuth, roles, intenta(req => ME.pausar(db, Number(req.params.id), { ...(req.body || {}), usuario: req.session.user }, hoyMX())));
router.post('/:id/reanudar', requireAuth, roles, intenta(req => ME.reanudar(db, Number(req.params.id), req.session.user)));
router.post('/telefono', requireAuth, intenta(req => ({ repetido: ME.buscarRepetido(db, req.body || {}) })));

module.exports = router;
