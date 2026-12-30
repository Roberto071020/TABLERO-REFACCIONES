const express = require('express');
const session = require('express-session');
const path = require('path');
const multer = require('multer');

const db = require('./db');
const SqliteSessionStore = require('./sqliteSessionStore');
require('./seed'); // idempotente: crea usuarios/proveedores/caso de prueba solo si no existen
try{ require('./supervisa').marcarDaniela(require('./db')); }catch(e){ console.error('supervisa:', e.message); } // 3-dic-2026
if(require('./taller').esSC) require('./enriquecerDesdeLibreta').enriquecerDesdeLibreta(); // 2-dic-2026: la LIBRETA es solo de Servicio Cristian // idempotente: solo rellena campos vacíos en expedientes ya existentes
require('./resetEmergenciaDaniela').resetEmergenciaDaniela(); // idempotente: corre una sola vez
require('./backup').programarRespaldosAutomaticos(db); // item 11 del triage: respaldo diario + rotación; no-op en pruebas
require('./whatsappScheduler').iniciarSchedulerWhatsApp(db); // punto 1 (quinta revisión, 3-sep-2026): barrido independiente, no-op en pruebas
require('./reporteArranque').iniciarReporteArranque(db); // 4-nov-2026: correo diario 7:30 con el reporte de arranque; inerte sin REPORTE_ARRANQUE_CORREO + Gmail, no-op en pruebas
require('./fotos').iniciarLimpiezaFotos(db); // 4-nov-2026: borra fotos de unidades entregadas hace +12 meses, o las más antiguas si el disco pasa de 85%; no-op en pruebas
require('./push').iniciarAvisosPush(db);
require('./avisoReportes').iniciarAvisoReportes(db); // 13-nov-2026: SC Control le avisa a Roberto del reporte de arranque y del corte de las 3 // 11-nov-2026: avisos push al celular de Orlando ("que al tener algo por hacer en automático le avise"); inerte sin VAPID_*, no-op en pruebas
if(!process.env.TEST_DB_PATH){ require('./utils').limpiarDuplicadosCorreosPendientesExistentes(db); } // hallazgo de Daniela 26-ago-2026: limpieza unica de correos automaticos duplicados ya acumulados
if(!process.env.TEST_DB_PATH){ require('./utils').corregirBorradoresAutomaticosExistentes(db); } // hallazgo de Daniela 27-ago-2026: corrige destinatario/copia/cuerpo de los borradores automaticos ya existentes
if(!process.env.TEST_DB_PATH){ require('./utils').normalizarFechasCreacionPedidosExistentes(db); } // hallazgo real 27-ago-2026: normaliza fecha_creacion de pedidos importados en DD/MM/AAAA a ISO (la ventana operativa del 1-jun-2026 los ocultaba por error de formato)
if(!process.env.TEST_DB_PATH){ require('./utils').normalizarAseguradorasExistentes(db); } // hallazgo A-03 de Daniela 28-ago-2026: unifica variantes de nombre de aseguradora ya importadas
const { login, logout, me, crearUsuario, requireAuth, requireRole, requireRoleDueno, resetPassword, darDeBaja, cerrarSiInactivo } = require('./auth');
const bcrypt = require('bcryptjs');

const app = express();
// verify: guarda el cuerpo crudo (rawBody) además de parsear el JSON -- lo necesita el webhook de
// WhatsApp Fase A (server/routes/whatsappFaseA.js, punto 3 de la séptima revisión) para validar la firma
// HMAC de Meta (X-Hub-Signature-256), que se calcula sobre los bytes exactos recibidos, no sobre el objeto
// ya parseado. No cambia nada del comportamiento existente para el resto de las rutas.
// 2-dic-2026: servidor de otro taller (TALLER=pits-boca): su nombre, logo, aseguradoras y personas. En Servicio Cristian no aplica.
const taller = require('./taller');
if(!taller.esSC){ const marca = require('./marcaTaller'); app.use(marca.middleware()); app.use('/api', marca.nombresEnApi()); }
app.use(express.json({ limit: '2mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
// 12-nov-2026: acceso completo de Claude (Roberto: "haz lo necesario para que puedas realizar todo lo que yo te pida sin
// restricciones"). Va ANTES de la sesión a propósito: usa su propia clave (CLAUDE_TOKEN), no cookies. Ver server/routes/accesoClaude.js.
app.use('/api/externo/claude', require('./routes/accesoClaude'));
app.use(session({
  store: new SqliteSessionStore(db), // corrige "Sesión expirada" tras cada reinicio (antes: MemoryStore)
  secret: process.env.SESSION_SECRET || 'cambia-este-secreto-en-produccion',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000*60*60*12, sameSite:'lax' } // 12 horas
}));

app.use('/api', cerrarSiInactivo); // 23-nov-2026: usuario dado de baja con la sesión abierta

// 9-nov-2026: el personal de patio (rol 'tecnico') por ahora SOLO registra su entrada. Fuera de su sesión y
// de su registro de entrada no puede consultar nada (ni expedientes ni datos de clientes).
app.use('/api', (req, res, next) => {
  const u = req.session && req.session.user;
  if(!u || u.rol !== 'tecnico') return next();
  // 12-nov-2026: ya ven sus trabajos asignados por Beto (/patio/, cada ruta revisa que la unidad sea suya) y activan avisos (/push/).
  if(req.path.startsWith('/patio/') || req.path.startsWith('/push/')) return next();
  // 12-nov-2026: el auxiliar de refacciones revisa las piezas que llegan (la ruta revisa que sea él).
  if(req.path === '/revision-piezas' || req.path.startsWith('/revision-piezas/')) return next();
  if(req.path.startsWith('/auth/') || req.path === '/asistencia/estado' || req.path === '/asistencia/entrada' || /^\/asistencia\/\d+\/foto$/.test(req.path)) return next();
  return res.status(403).json({ error:'Tu usuario por ahora solo registra la entrada.' });
});

// ---- Auth ----
app.post('/api/auth/login', login);
app.post('/api/auth/logout', logout);
app.get('/api/auth/me', me);
// 30-nov-2026 (Roberto: "Hazlo"): Orlando tenía la pestaña abierta desde hace días y seguía con una versión vieja del
// tablero (sin número de siniestro ni botones nuevos). La pantalla pregunta aquí cada pocos minutos qué versión está
// publicada y, si cambió, se recarga sola. En Render es el commit desplegado; si no existe, la hora en que arrancó.
const VERSION_PUBLICADA = process.env.RENDER_GIT_COMMIT || String(Date.now());
app.get('/api/version', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ version: VERSION_PUBLICADA }); });
app.post('/api/auth/usuarios', requireAuth, requireRole('admin'), crearUsuario);
app.post('/api/auth/usuarios/:id/reset-password', requireAuth, requireRole('admin'), resetPassword);
app.post('/api/auth/usuarios/:id/baja', requireAuth, requireRole('admin'), darDeBaja);
app.get('/api/auth/usuarios', requireAuth, requireRoleDueno('admin','jefe'), (req,res)=>{
  res.json(db.prepare('SELECT id,nombre,email,rol,activo,creado_en FROM usuarios ORDER BY nombre').all());
});
app.patch('/api/auth/password', requireAuth, (req,res)=>{
  const { actual, nueva } = req.body;
  if(!actual || !nueva || nueva.length < 8) return res.status(400).json({ error:'Contraseña actual y nueva (mínimo 8 caracteres) son obligatorias.' });
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.session.user.id);
  if(!bcrypt.compareSync(actual, u.password_hash)) return res.status(401).json({ error:'La contraseña actual no es correcta.' });
  const hash = bcrypt.hashSync(nueva, 10);
  db.prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?').run(hash, u.id);
  res.json({ ok:true });
});

// ---- Recursos ----
app.use('/api/siniestros', require('./routes/siniestros'));
app.use('/api/pedidos', require('./routes/pedidos'));
app.use('/api/piezas', require('./routes/piezas'));
app.use('/api/incidencias', require('./routes/incidencias'));
app.use('/api/proveedores', require('./routes/proveedores'));
app.use('/api/comunicaciones', require('./routes/comunicaciones'));
app.use('/api/archivos', require('./routes/archivos'));
app.use('/api/auditoria', require('./routes/auditoria'));
app.use('/api/reportes', require('./routes/reportes'));
app.use('/api/eventos-cliente', require('./routes/eventosCliente'));
app.use('/api/tareas', require('./routes/tareas'));
app.use('/api/hitos', require('./routes/hitos'));
app.use('/api/mensajes-ia', require('./routes/mensajesIa'));
app.use('/api/carga-masiva', require('./routes/cargaMasiva'));
app.use('/api/danos-evidencia', require('./routes/danosEvidencia'));
app.use('/api/documentos-expediente', require('./routes/documentosExpediente'));
app.use('/api/ordenes-trabajo', require('./routes/ordenesTrabajo'));
app.use('/api/ot-operaciones', require('./routes/otOperaciones'));
app.use('/api/complementos', require('./routes/complementos'));
app.use('/api/retrabajos', require('./routes/retrabajos'));
app.use('/api/checklist-calidad', require('./routes/checklistCalidad'));
app.use('/api/mapeo-estatus-inpart', require('./routes/mapeoEstatusInpart'));
app.use('/api/respaldos', require('./routes/respaldos'));
app.use('/api/discrepancias-proveedor', require('./routes/discrepanciasProveedor'));
app.use('/api/vales-pendientes', require('./routes/valesPendientes'));
app.use('/api/particulares', require('./routes/particulares')); // 24-nov-2026: apartado de Particulares
app.use('/api/autosurtido-piezas', require('./routes/autosurtidoPiezas'));
// Fase 1, punto 10 PORTAL SC (Orlando, 8-sep-2026): integración con Google Drive -- sin credenciales
// reales configuradas todavía; ver server/routes/googleDrive.js (estaConfigurado()).
app.use('/api/google-drive', require('./routes/googleDrive'));
app.use('/api/whatsapp-fase-a', require('./routes/whatsappFaseA')); // solo lectura, admin, no enlazado desde ninguna pantalla
// Rama aislada whatsapp-bandeja-manual (14-sep-2026): bandeja manual asistida (WhatsApp Web) para
// Alejandra/Vanessa/Daniela, sobre los eventos que el motor de arriba ya detecta -- ver server/routes/whatsappBandejaManual.js.
app.use('/api/whatsapp-manual', require('./routes/whatsappBandejaManual'));
// Ventanilla de solo lectura con clave (REPORTE_TOKEN) para que un asistente externo lea el reporte de arranque.
app.use('/api/externo', require('./routes/reporteExterno'));
// Carga de órdenes de trabajo por Claude (5-nov-2026): ventanilla con clave CARGA_OT_TOKEN, solo sube OT a expedientes existentes.
app.use('/api/externo', require('./routes/cargaOt'));
// 7-nov-2026: Claude valida y (con el visto bueno de Roberto) aplica la plantilla de unidades. Requiere ACTUALIZACION_TOKEN.
app.use('/api/externo', require('./routes/actualizacionExterna'));
// 9-nov-2026: consultas de SOLO LECTURA para reportes y estadísticas (LECTURA_TOKEN). Conexión de base en modo lectura.
app.use('/api/externo', require('./routes/consultaExterna'));
// Actualización rápida de unidades (4-nov-2026): pegar una tabla para poner al día muchos expedientes a la vez.
app.use('/api/actualizacion-unidades', require('./routes/actualizacionUnidades'));
// Fotos de la unidad (4-nov-2026): recepción y avance por etapa, visibles y descargables para todos.
app.use('/api/fotos', require('./routes/fotos'));
app.use('/api/citas-reparacion', require('./routes/citasReparacion')); // 16-dic-2026: Lista para reparar + Citas a reparación
app.use('/api/mensajes-clientes', require('./routes/mensajesClientes')); // 16-dic-2026: mensajes a clientes (Vanessa, Ale y Dani)
app.use('/api/inicio-alejandra', require('./routes/inicioAlejandra')); // 5-nov-2026: pantalla de inicio de Alejandra
app.use('/api/inicio-daniela', require('./routes/inicioDaniela')); // 6-nov-2026: pantalla de inicio de Daniela
app.use('/api/inicio-orlando', require('./routes/inicioOrlando')); // 6-nov-2026: pantalla de inicio de Orlando
app.use('/api/asistencia', require('./routes/asistencia'));
app.use('/api/detenidas', require('./routes/detenidas'));
app.use('/api/llegada', require('./routes/llegada')); // 10-nov-2026: "Ya llegó" desde la pantalla de Beto // 10-nov-2026: unidades detenidas y a quién le toca // 9-nov-2026: registro de entrada del personal
app.use('/api/push', require('./routes/push'));
app.use('/api/revision-piezas', require('./routes/revisionPiezas')); // 12-nov-2026: el auxiliar de refacciones revisa lo que llega
app.use('/api/patio', require('./routes/patio')); // 12-nov-2026: personal de patio -- Beto asigna, el técnico ve sus trabajos y reporta
app.use('/api/calidad', require('./routes/calidad')); // 12-nov-2026: checklist de calidad digital por OT, desde el celular // 11-nov-2026: activar/probar avisos push en el celular
app.use('/api/mi-pantalla', require('./routes/miPantalla')); // 27-nov-2026: tema y tamaño de letra por persona
app.use('/api/retiros', require('./routes/retiros'));
app.use('/api/agenda-revisiones', require('./routes/agendaRevisiones')); // 12-dic-2026: agenda de revisiones (Orlando y Alejandra) // 27-nov-2026: PT y "No reparar" que siguen en el taller
app.use('/api/hallazgos-cliente', require('./routes/hallazgosCliente')); // 30-nov-2026: aviso al cliente (batería, llantas...)
app.use('/api/mis-pendientes', require('./routes/misPendientes')); // 30-dic-2026: Excel con los pendientes de cada quien
app.use('/api/inicio-roberto', require('./routes/inicioRoberto')); // 7-nov-2026: pantalla de inicio de Roberto

// ---- Frontend estático ----
// Reporte (2-sep-2026): varios "bugs" reportados ya estaban corregidos en el código pero el navegador
// seguía sirviendo una copia vieja en caché de app.js/index.html, sobre todo en equipos que no hacen
// recarga forzada. Cache-Control: no-cache obliga a revalidar con el servidor en cada carga (rápido,
// vía 304 si no cambió) en vez de servir ciegamente lo que ya tenía guardado.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res, filePath) => {
    if(/\.(js|html|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.use((req, res, next)=>{
  if(req.method !== 'GET') return next();
  if(req.path.startsWith('/api/')) return next();
  if(!taller.esSC) return require('./marcaTaller').enviarIndex(res);
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ---- Manejo de errores (incluye multer: tipo/tamaño de archivo) ----
app.use((err, req, res, next)=>{
  if(err instanceof multer.MulterError || err.message){
    return res.status(400).json({ error: err.message || 'Solicitud inválida.' });
  }
  console.error(err);
  res.status(500).json({ error:'Error interno del servidor.' });
});

const PORT = process.env.PORT || 3000;
if(require.main === module){
  app.listen(PORT, ()=> console.log(`Tablero de Refacciones escuchando en http://localhost:${PORT}`));
}
module.exports = app;
