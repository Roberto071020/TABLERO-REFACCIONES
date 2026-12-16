const bcrypt = require('bcryptjs');
const db = require('./db');
const { registrarAuditoria } = require('./utils');
const crypto = require('crypto');

function requireAuth(req, res, next){
  if(!req.session || !req.session.user) return res.status(401).json({ error:'No autenticado. Inicia sesión.' });
  next();
}
function requireRole(...roles){
  return (req, res, next)=>{
    if(!req.session || !req.session.user) return res.status(401).json({ error:'No autenticado.' });
    // 3-dic-2026: la supervisora (rol 'jefe' en sesión) conserva también lo de su rol de base ('operativo').
    const u = req.session.user;
    if(!roles.includes(u.rol) && !(u.rol_base && roles.includes(u.rol_base))) return res.status(403).json({ error:'No tienes permiso para esta acción.' });
    next();
  };
}
// 16-dic-2026: rutas del área de proveedores/refacciones de Daniela que Orlando también puede usar mientras ella no está
// (ver server/periodoRemoto.js, cubreProveedores).
function requireRoleOCubreDani(...roles){
  const base = requireRole(...roles);
  return (req, res, next) => {
    const u = req.session && req.session.user;
    if(u && require('./periodoRemoto').cubreProveedores(u)) return next();
    return base(req, res, next);
  };
}
// 3-dic-2026: rutas que son solo de Roberto aunque acepten 'jefe' -- la supervisora (Daniela) no entra. Ver server/supervisa.js.
function requireRoleDueno(...roles){
  const base = requireRole(...roles);
  return (req, res, next) => base(req, res, () => {
    if(req.session.user.supervisa) return res.status(403).json({ error:'Esto solo lo hace Roberto.' });
    next();
  });
}

function login(req, res){
  const { email, password } = req.body;
  if(!email || !password) return res.status(400).json({ error:'Email y contraseña requeridos.' });
  const u = db.prepare('SELECT * FROM usuarios WHERE email = ? AND activo = 1').get(String(email).toLowerCase().trim());
  if(!u || !bcrypt.compareSync(password, u.password_hash)){
    return res.status(401).json({ error:'Credenciales incorrectas.' });
  }
  req.session.user = require('./supervisa').aplicarASesion({ id:u.id, nombre:u.nombre, email:u.email, rol:u.rol }, u);
  registrarAuditoria(db, { entidad_tipo:'usuario', entidad_id:u.id, accion:'login', usuario:req.session.user });
  let extra = {}; try{ extra = require('./periodoRemoto').banderas(req.session.user); }catch(e){} // 3-dic-2026
  res.json({ user: { ...req.session.user, ...extra } });
}
function logout(req, res){
  const user = req.session.user;
  if(user) registrarAuditoria(db, { entidad_tipo:'usuario', entidad_id:user.id, accion:'logout', usuario:user });
  req.session.destroy(()=> res.json({ ok:true }));
}
function me(req, res){
  if(!req.session || !req.session.user) return res.status(401).json({ error:'No autenticado.' });
  // 3-dic-2026: banderas del periodo de Daniela desde casa (server/periodoRemoto.js); no se guardan en la sesión.
  let extra = {}; try{ extra = require('./periodoRemoto').banderas(req.session.user); }catch(e){}
  res.json({ user: { ...req.session.user, ...extra } });
}

// Solo un admin existente puede crear usuarios nuevos (roles de la sección 3 de la especificación).
function crearUsuario(req, res){
  const { nombre, email, password, rol } = req.body;
  if(!nombre || !email || !password) return res.status(400).json({ error:'Nombre, email y contraseña son obligatorios.' });
  const rolesValidos = ['operativo','jefe','consulta','admin'];
  const rolFinal = rolesValidos.includes(rol) ? rol : 'operativo';
  const hash = bcrypt.hashSync(password, 10);
  try{
    const info = db.prepare('INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?,?,?,?)')
      .run(nombre, String(email).toLowerCase().trim(), hash, rolFinal);
    registrarAuditoria(db, { entidad_tipo:'usuario', entidad_id:info.lastInsertRowid, accion:'alta', usuario:req.session.user });
    res.status(201).json({ id: info.lastInsertRowid, nombre, email, rol: rolFinal });
  }catch(e){
    if(String(e).includes('UNIQUE')) return res.status(409).json({ error:'Ya existe un usuario con ese email.' });
    res.status(500).json({ error:'No se pudo crear el usuario.' });
  }
}

// Solo un admin puede resetear la contraseña de otro usuario (ej. Daniela cambió la suya y ya no la recuerda).
// Genera una temporal legible y la regresa una sola vez; el usuario debe cambiarla en su siguiente login.
function resetPassword(req, res){
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if(!u) return res.status(404).json({ error:'Usuario no encontrado.' });
  const temporal = 'SC-' + crypto.randomBytes(4).toString('hex').toUpperCase() + '!';
  const hash = bcrypt.hashSync(temporal, 10);
  db.prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?').run(hash, u.id);
  registrarAuditoria(db, { entidad_tipo:'usuario', entidad_id:u.id, accion:'password_reseteada_por_admin', usuario:req.session.user });
  res.json({ ok:true, email:u.email, password_temporal: temporal });
}

// 23-nov-2026. Roberto: "Adrián de refacciones ya no trabaja con nosotros" -> botón "Dar de baja" en Entradas de hoy.
// El usuario queda inactivo (no puede entrar y su sesión abierta se cierra); su historial y auditoría se conservan.
function darDeBaja(req, res){
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if(!u) return res.status(404).json({ error:'Usuario no encontrado.' });
  if(u.id === req.session.user.id) return res.status(400).json({ error:'No puedes darte de baja a ti mismo.' });
  if(['admin','jefe'].includes(u.rol) || u.supervisa) return res.status(400).json({ error:'Este usuario no se puede dar de baja desde aquí.' });
  if(!u.activo) return res.json({ ok:true, ya_estaba:true });
  db.prepare('UPDATE usuarios SET activo = 0 WHERE id = ?').run(u.id);
  registrarAuditoria(db, { entidad_tipo:'usuario', entidad_id:u.id, accion:'baja', usuario:req.session.user });
  res.json({ ok:true });
}
// Si a alguien lo dieron de baja con la sesión abierta, en su siguiente acción se le cierra.
function cerrarSiInactivo(req, res, next){
  const s = req.session && req.session.user;
  if(!s || !s.id || typeof req.session.destroy !== 'function') return next(); // la "sesión" del acceso de Claude no es real
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(s.id);
  // 3-dic-2026: la marca de supervisora se aplica (o se quita) sin tener que volver a entrar.
  if(u && u.activo){ require('./supervisa').aplicarASesion(s, u); return next(); }
  req.session.destroy(() => res.status(401).json({ error:'Sesión expirada. Vuelve a iniciar sesión.' }));
}

module.exports = { requireAuth, requireRole, requireRoleOCubreDani, requireRoleDueno, login, logout, me, crearUsuario, resetPassword, darDeBaja, cerrarSiInactivo };
