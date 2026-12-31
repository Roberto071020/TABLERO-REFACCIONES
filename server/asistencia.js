// ===================== Registro de entrada del personal (9-nov-2026) =====================
// Roberto: "que el personal registre su entrada a oficina en SC Control; con esto los obligo a abrirlo desde que
// llegan". Candado (Roberto descartó un código compartido porque "el primero que llegue se lo puede pasar"):
//   1) Ubicación del celular de la persona: debe estar dentro del taller (RADIO_M + margen por precisión).
//   2) Foto tomada en ese momento con la cámara frontal (en el celular no se puede elegir de la galería).
// Registran todos los que tienen usuario excepto el propietario (admin/jefe). Retardo: después de las 9:00 (desde el 22-dic-2026, después de las 9:15).
const fs = require('fs');
const path = require('path');

const RADIO_M = 100;               // "a menos de unos 100 m" del taller
const MARGEN_MAX_M = 50;           // tolerancia extra por la precisión del GPS (máximo)
const PRECISION_MAX_M = 300;       // con una ubicación peor que esto no se puede saber si está en el taller
const HORA_ENTRADA = process.env.HORA_ENTRADA || '09:00';
// 22-dic-2026, Roberto: "ajustamos la entrada hasta las 9:15 como tolerancia". Retardo = después de las 9:15.
const HORA_TOLERANCIA = process.env.HORA_TOLERANCIA || '09:15';
// 22-dic-2026, Roberto: "a partir de Enero necesito que lleves el conteo de las inasistencias y retardos de cada quien
// tomando en cuenta que 3 retardos equivalen a una falta".
const CONTEO_DESDE = process.env.CONTEO_ASISTENCIA_DESDE || require('./taller').conteoAsistenciaDesde || '2027-01-01';
const RETARDOS_POR_FALTA = 3;
// 22-dic-2026: el domingo no es día laboral aunque alguien registre entrada (el 20-dic Adrián registró en domingo y a
// todos los demás se les cortó la racha: Orlando "Se reiniciaron los contadores de llegada ayer verdad?").
// 28-dic-2026 (Roberto, festivos: "ni se cuenten como inasistencia"): el festivo oficial tampoco es día laboral, aunque
// alguien haya ido a trabajar (ver server/diasLaborales.js).
const { festivo, cierre, esLaboral } = require('./diasLaborales');
const esDomingo = fecha => new Date(fecha + 'T12:00:00Z').getUTCDay() === 0;
// 7-dic-2026: los roles que no registran entrada dependen del taller (server/taller.js). En Pits Boca Roberto: "necesito
// que aquí todos registren su entrada menos yo" (Carolina y Juan José son 'jefe' y sí registran).
const ROLES_EXENTOS = require('./taller').rolesExentosEntrada;
const FOTO_MAX_BYTES = 1500000;

const DIR_FOTOS = process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'uploads', 'asistencia')
  : path.join(__dirname, '..', 'uploads', 'asistencia');

// Hora de Veracruz (UTC-6, sin horario de verano) -- mismo criterio que el resto del tablero.
function ahoraMX(){ const d = new Date(Date.now() - 6 * 3600000).toISOString(); return { fecha: d.slice(0, 10), hora: d.slice(11, 16) }; }

// 3-dic-2026: acepta el usuario de la sesión: la supervisora (Daniela) cuenta como 'jefe' pero SÍ registra su entrada.
function requiereRegistro(r){ if(r && typeof r === 'object') return !!r.supervisa || !ROLES_EXENTOS.includes(r.rol); return !ROLES_EXENTOS.includes(r); }

// ¿Hoy tiene que registrar su entrada? En festivo oficial no: el tablero abre sin pedirla.
function debeRegistrarHoy(u, fecha = ahoraMX().fecha){ return requiereRegistro(u) && !festivo(fecha); }

function leerTaller(db){
  const f = db.prepare(`SELECT valor FROM configuracion WHERE clave='taller_ubicacion'`).get();
  if(!f) return null;
  try{ const t = JSON.parse(f.valor); return Number.isFinite(t.lat) && Number.isFinite(t.lng) ? t : null; }catch(e){ return null; }
}
function guardarTaller(db, { lat, lng, precision }){
  const valor = JSON.stringify({ lat, lng, precision: precision ?? null });
  db.prepare(`INSERT INTO configuracion (clave, valor, actualizado_en) VALUES ('taller_ubicacion', ?, datetime('now'))
    ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor, actualizado_en=excluded.actualizado_en`).run(valor);
}

function distanciaM(a, b){
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Revisa ubicación y foto. Regresa { ok:true, distancia } o { ok:false, error, distancia? }.
function validarEntrada(taller, { lat, lng, precision, foto }, { remoto = false } = {}){
  // 3-dic-2026: entrada desde casa (Daniela, 15-31 dic): sin candado de ubicación, pero con foto y hora.
  if(remoto){
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(foto || ''));
    if(!m) return { ok:false, error:'Falta la foto. Tómala con la cámara al registrarte.' };
    const buf = Buffer.from(m[1], 'base64');
    if(buf.length < 2000 || buf.length > FOTO_MAX_BYTES || buf[0] !== 0xFF || buf[1] !== 0xD8) return { ok:false, error:'La foto no es válida. Vuelve a tomarla.' };
    const n = v => Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null;
    return { ok:true, distancia:null, lat:n(lat), lng:n(lng), precision:n(precision), buf, remoto:true };
  }
  if(!taller) return { ok:false, error:'Roberto todavía no marca la ubicación del taller.' };
  lat = Number(lat); lng = Number(lng); precision = Number(precision);
  if(!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok:false, error:'No se recibió tu ubicación. Activa la ubicación del celular y vuelve a intentar.' };
  if(!Number.isFinite(precision) || precision > PRECISION_MAX_M)
    return { ok:false, error:'Tu ubicación no es precisa. Activa la "ubicación precisa" del celular y vuelve a intentar.' };
  const distancia = Math.round(distanciaM(taller, { lat, lng }));
  if(distancia > RADIO_M + Math.min(precision, MARGEN_MAX_M))
    return { ok:false, distancia, error:`Estás a ${distancia >= 1000 ? (distancia / 1000).toFixed(1) + ' km' : distancia + ' m'} del taller. Regístrate cuando llegues.` };
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(foto || ''));
  if(!m) return { ok:false, error:'Falta la foto. Tómala con la cámara al registrarte.' };
  const buf = Buffer.from(m[1], 'base64');
  if(buf.length < 2000 || buf.length > FOTO_MAX_BYTES || buf[0] !== 0xFF || buf[1] !== 0xD8) return { ok:false, error:'La foto no es válida. Vuelve a tomarla.' };
  return { ok:true, distancia, lat, lng, precision, buf };
}

function guardarFoto(fecha, usuarioId, buf){
  const dir = path.join(DIR_FOTOS, fecha);
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, `u${usuarioId}-${Date.now()}.jpg`);
  fs.writeFileSync(archivo, buf);
  return path.relative(DIR_FOTOS, archivo);
}
function rutaFoto(relativa){
  const p = path.resolve(DIR_FOTOS, String(relativa || ''));
  return p.startsWith(path.resolve(DIR_FOTOS) + path.sep) ? p : null;
}

// 28-dic-2026 (Roberto aprobó el "botón para justificar faltas"): permiso, vacaciones, incapacidad… Solo Roberto justifica.
// Un día justificado no cuenta como falta ni como retardo y no corta la racha.
function asegurarJustificaciones(db){
  db.exec(`CREATE TABLE IF NOT EXISTS asistencia_justificaciones (
    id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL, fecha TEXT NOT NULL, motivo TEXT NOT NULL,
    creado_por INTEGER, creado_por_nombre TEXT, creado_en TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(usuario_id, fecha))`);
}
const justificadosDe = (db, usuarioId) => { asegurarJustificaciones(db); return new Set(db.prepare('SELECT fecha FROM asistencia_justificaciones WHERE usuario_id = ?').all(usuarioId).map(r => r.fecha)); };
const MAX_DIAS_JUSTIFICAR = 31;
// Justifica un día o un rango (vacaciones): solo se guardan los días laborales.
function justificar(db, { usuario_id, fecha, hasta, motivo }, quien){
  const err = m => Object.assign(new Error(m), { status: 400 });
  asegurarJustificaciones(db);
  const valida = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !Number.isNaN(Date.parse(f + 'T12:00:00Z')) && new Date(f + 'T12:00:00Z').toISOString().slice(0, 10) === f;
  const u = db.prepare('SELECT id, nombre, rol FROM usuarios WHERE id = ? AND activo = 1').get(Number(usuario_id) || 0);
  if(!u || ROLES_EXENTOS.includes(u.rol)) throw err('Elige a la persona.');
  if(!valida(fecha)) throw err('Elige el día.');
  hasta = hasta || fecha;
  if(!valida(hasta) || hasta < fecha) throw err('La fecha final no puede ser antes de la inicial.');
  motivo = String(motivo || '').trim().slice(0, 200);
  if(motivo.length < 4) throw err('Escribe el motivo.');
  const dias = [];
  for(let t = Date.parse(fecha + 'T12:00:00Z'); t <= Date.parse(hasta + 'T12:00:00Z'); t += 86400000){
    if(dias.length > MAX_DIAS_JUSTIFICAR) throw err(`Máximo ${MAX_DIAS_JUSTIFICAR} días a la vez.`);
    const f = new Date(t).toISOString().slice(0, 10);
    if(esLaboral(f)) dias.push(f);
  }
  if(!dias.length) throw err('Ese día no se trabaja (domingo, festivo o taller cerrado): no cuenta como falta.');
  const ins = db.prepare(`INSERT INTO asistencia_justificaciones (usuario_id, fecha, motivo, creado_por, creado_por_nombre) VALUES (?,?,?,?,?)
    ON CONFLICT(usuario_id, fecha) DO UPDATE SET motivo=excluded.motivo, creado_por=excluded.creado_por, creado_por_nombre=excluded.creado_por_nombre, creado_en=datetime('now')`);
  for(const f of dias) ins.run(u.id, f, motivo, quien ? quien.id : null, quien ? quien.nombre : null);
  return { usuario_id: u.id, nombre: u.nombre, dias, motivo };
}
function quitarJustificacion(db, id){
  asegurarJustificaciones(db);
  const j = db.prepare('SELECT * FROM asistencia_justificaciones WHERE id = ?').get(Number(id) || 0);
  if(!j) throw Object.assign(new Error('Esa justificación ya no existe.'), { status: 404 });
  db.prepare('DELETE FROM asistencia_justificaciones WHERE id = ?').run(j.id);
  return j;
}

function esRetardo(hora){ return String(hora || '') > HORA_TOLERANCIA; }

// Racha (9-nov-2026, Roberto: "todo lo que motive al personal"): días seguidos llegando a tiempo. Solo cuentan
// los días en que el taller abrió (alguien registró entrada), para que un día festivo o domingo no la rompa.
// Un retardo o un día sin registro (estando abierto el taller) la corta.
function racha(db, usuarioId, hastaFecha){
  const dias = db.prepare(`SELECT DISTINCT fecha FROM asistencia WHERE fecha <= ? ORDER BY fecha DESC LIMIT 400`).all(hastaFecha).map(r => r.fecha)
    .filter(f => esLaboral(f));
  const just = justificadosDe(db, usuarioId); // 28-dic-2026
  // 22-dic-2026: el retardo se calcula con la hora y la tolerancia vigente (9:15), no con la marca guardada al registrar.
  const mios = new Map(db.prepare(`SELECT fecha, hora_local FROM asistencia WHERE usuario_id = ? AND fecha <= ?`).all(usuarioId, hastaFecha).map(r => [r.fecha, esRetardo(r.hora_local)]));
  let n = 0;
  for(const f of dias){
    if(just.has(f) && (!mios.has(f) || mios.get(f))) continue; // justificado: ni suma ni corta
    if(!mios.has(f)){ if(f === hastaFecha) continue; break; } // hoy todavía puede registrarse
    if(mios.get(f)) break;
    n++;
  }
  return n;
}
// Conteo del mes (desde CONTEO_DESDE): días laborales = lunes a sábado, sin festivos oficiales, en que el taller abrió (alguien registró entrada).
// Falta = día laboral ya pasado sin registro. Retardo = entrada después de la tolerancia. 3 retardos = 1 falta.
function conteoMes(db, mes, hoy = ahoraMX().fecha){
  const desde = [mes + '-01', CONTEO_DESDE].sort()[1];
  const hasta = mes + '-31';
  const ph = ROLES_EXENTOS.map(() => '?').join(',');
  const personas = db.prepare(`SELECT id, nombre FROM usuarios WHERE activo = 1 AND rol NOT IN (${ph}) ORDER BY nombre`).all(...ROLES_EXENTOS);
  if(desde > hasta || desde > hoy) return { mes, desde: CONTEO_DESDE, iniciado: false, retardos_por_falta: RETARDOS_POR_FALTA, personas: [] };
  const dias = db.prepare(`SELECT DISTINCT fecha FROM asistencia WHERE fecha BETWEEN ? AND ? AND fecha < ?`).all(desde, hasta, hoy).map(r => r.fecha).filter(f => esLaboral(f));
  const regs = db.prepare(`SELECT usuario_id, fecha, hora_local FROM asistencia WHERE fecha BETWEEN ? AND ? AND fecha <= ?`).all(desde, hasta, hoy).filter(r => esLaboral(r.fecha));
  asegurarJustificaciones(db);
  const justs = db.prepare(`SELECT id, usuario_id, fecha, motivo FROM asistencia_justificaciones WHERE fecha BETWEEN ? AND ? ORDER BY fecha`).all(desde, hasta);
  const lista = personas.map(p => {
    const mios = regs.filter(r => r.usuario_id === p.id);
    const fechas = new Set(mios.map(r => r.fecha));
    const susJust = justs.filter(j => j.usuario_id === p.id), jf = new Set(susJust.map(j => j.fecha));
    const faltas = dias.filter(f => !fechas.has(f) && !jf.has(f)).sort();
    const retardos = mios.filter(r => esRetardo(r.hora_local) && !jf.has(r.fecha)).map(r => ({ fecha: r.fecha, hora: r.hora_local })).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const porRetardos = Math.floor(retardos.length / RETARDOS_POR_FALTA);
    return { usuario_id: p.id, nombre: p.nombre, faltas: faltas.length, fechas_faltas: faltas, retardos: retardos.length, detalle_retardos: retardos,
      faltas_por_retardos: porRetardos, total_faltas: faltas.length + porRetardos,
      justificadas: susJust.map(j => ({ id: j.id, fecha: j.fecha, motivo: j.motivo })) };
  }).sort((a, b) => b.total_faltas - a.total_faltas || b.retardos - a.retardos || a.nombre.localeCompare(b.nombre));
  return { mes, desde: CONTEO_DESDE, iniciado: true, dias_laborales: dias.length, retardos_por_falta: RETARDOS_POR_FALTA, personas: lista };
}
function esPrimeroDelDia(db, usuarioId, fecha){
  const p = db.prepare(`SELECT usuario_id FROM asistencia WHERE fecha = ? ORDER BY hora_local ASC, id ASC LIMIT 1`).get(fecha);
  return !!p && p.usuario_id === usuarioId;
}

// Para el inicio de Roberto: cada persona que debe registrarse, con su registro de hoy (o sin registro).
function entradasDeHoy(db){
  const { fecha } = ahoraMX();
  const ph = ROLES_EXENTOS.map(() => '?').join(',');
  const conPuesto = !!db.prepare(`SELECT 1 FROM pragma_table_info('usuarios') WHERE name='puesto'`).get();
  const personas = db.prepare(`SELECT id, nombre${conPuesto ? ', puesto' : ''} FROM usuarios WHERE activo = 1 AND rol NOT IN (${ph}) ORDER BY nombre`).all(...ROLES_EXENTOS);
  const regs = db.prepare(`SELECT id, usuario_id, hora_local, retardo, distancia_m, foto_ruta FROM asistencia WHERE fecha = ?`).all(fecha);
  const porUsuario = new Map(regs.map(r => [r.usuario_id, r]));
  asegurarJustificaciones(db);
  const justHoy = new Set(db.prepare('SELECT usuario_id FROM asistencia_justificaciones WHERE fecha = ?').all(fecha).map(r => r.usuario_id));
  const lista = personas.map(p => {
    const r = porUsuario.get(p.id);
    return r ? { usuario_id: p.id, nombre: p.nombre, puesto: p.puesto || null, registro_id: r.id, hora: r.hora_local, retardo: esRetardo(r.hora_local), distancia_m: r.distancia_m, con_foto: !!r.foto_ruta, racha: racha(db, p.id, fecha) }
      : { usuario_id: p.id, nombre: p.nombre, puesto: p.puesto || null, registro_id: null, hora: null, retardo: false, justificado: justHoy.has(p.id) };
  }).sort((a, b) => (a.hora ? 0 : 1) - (b.hora ? 0 : 1) || String(a.hora || '').localeCompare(String(b.hora || '')) || a.nombre.localeCompare(b.nombre));
  return { fecha, festivo: festivo(fecha), cerrado: !!cierre(fecha), hora_entrada: HORA_ENTRADA, tolerancia: HORA_TOLERANCIA, taller_configurado: !!leerTaller(db), personas: lista, conteo: conteoMes(db, fecha.slice(0, 7), fecha),
    resumen: { a_tiempo: lista.filter(x => x.hora && !x.retardo).length, retardos: lista.filter(x => x.retardo).length, sin_registro: festivo(fecha) ? 0 : lista.filter(x => !x.hora && !x.justificado).length } };
}

// 12-nov-2026 (Roberto: premiar a quienes llegan temprano). Lunes: quién llegó a tiempo TODOS los días que abrió el
// taller la semana pasada (lunes a sábado). Solo se nombra a quien lo logró; nunca se exhibe a quien no.
const MEDALLAS = [[30, '🏆'], [20, '🥇'], [10, '🥈'], [5, '🥉']];
function iconoMedalla(racha){ const m = MEDALLAS.find(([d]) => racha >= d); return m ? m[1] : null; }
function semanaPerfecta(db, hoyISO){
  const d = new Date(hoyISO + 'T12:00:00Z');
  if(d.getUTCDay() !== 1) return null;
  const iso = n => new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10);
  const desde = iso(-7), hasta = iso(-2);
  // 28-dic-2026: los festivos oficiales no cuentan para la semana perfecta.
  const laborables = db.prepare(`SELECT DISTINCT fecha FROM asistencia WHERE fecha BETWEEN ? AND ?`).all(desde, hasta).map(r => r.fecha).filter(f => esLaboral(f));
  const dias = laborables.length;
  if(!dias) return null;
  const enDias = laborables.map(() => '?').join(',');
  const ph = ROLES_EXENTOS.map(() => '?').join(',');
  const nombres = db.prepare(`SELECT u.nombre FROM usuarios u WHERE u.activo = 1 AND u.rol NOT IN (${ph})
      AND (SELECT COUNT(*) FROM asistencia a WHERE a.usuario_id = u.id AND a.fecha IN (${enDias}) AND a.hora_local <= ?) = ?
    ORDER BY u.nombre`).all(...ROLES_EXENTOS, ...laborables, HORA_TOLERANCIA, dias).map(r => r.nombre);
  return { desde, hasta, dias, nombres };
}
// Medallas vigentes (racha de días a tiempo hasta ayer), de la más alta a la más baja.
function medallasVigentes(db, hoyISO){
  const ayer = new Date(new Date(hoyISO + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  const ph = ROLES_EXENTOS.map(() => '?').join(',');
  return db.prepare(`SELECT id, nombre FROM usuarios WHERE activo = 1 AND rol NOT IN (${ph}) ORDER BY nombre`).all(...ROLES_EXENTOS)
    .map(u => ({ nombre: u.nombre, racha: racha(db, u.id, ayer) }))
    .filter(x => iconoMedalla(x.racha)).map(x => ({ ...x, icono: iconoMedalla(x.racha) }))
    .sort((a, b) => b.racha - a.racha || a.nombre.localeCompare(b.nombre));
}

module.exports = { justificar, quitarJustificacion, asegurarJustificaciones, debeRegistrarHoy, semanaPerfecta, medallasVigentes, RADIO_M, HORA_ENTRADA, HORA_TOLERANCIA, CONTEO_DESDE, RETARDOS_POR_FALTA, conteoMes, esDomingo, ahoraMX, requiereRegistro, leerTaller, guardarTaller, validarEntrada, guardarFoto, rutaFoto, esRetardo, entradasDeHoy, distanciaM, racha, esPrimeroDelDia };
