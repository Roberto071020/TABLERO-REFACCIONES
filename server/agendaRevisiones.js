// ===================== Agenda de revisiones (12-dic-2026) =====================
// Orlando (documento "SOLICITUD CAMBIOS SC CONTROL"): "pasa de todo, me las traslapa una con otra, me pone una cada media
// hora y a veces solo me avisa cuando ya está el carro aquí y yo tengo programado unidades para revisión en piso".
// "Que sea visible para Alejandra y para mí ... horas enteras 10, 11, 12, 1 y por la tarde 3 y 4 ... importante que
// también yo pueda programar en la agenda las unidades que están en piso (grúa)".
// Roberto (mismo día): "En sábado solo de 9 a 12 y a veces caben dos ya que se llevan entre 25 y 30 min a menos que sea
// un daño fuerte"; "para agendar las unidades en tránsito no siempre vamos a tener todos esos datos porque a veces llaman
// los clientes para solicitar cita y no tienen tanta información a la mano".
//   -> Horarios de media hora dentro de esas horas (dos por hora); "daño fuerte" ocupa la hora completa.
//   -> Para agendar basta nombre, teléfono y vehículo del cliente (el siniestro se completa después).
//   -> Cuando llega el carro, Alejandra marca "Llegó" y a Orlando le llega el aviso.

// 16-dic-2026 (Roberto: "Los horarios de revisión deben poder empezar a las 9 am"): entre semana desde las 9:00.
const HORAS = {
  semana: ['09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30','13:00','13:30','15:00','15:30','16:00','16:30'],
  sabado: ['09:00','09:30','10:00','10:30','11:00','11:30']
};
const ACTIVAS = ['agendada', 'llego'];
const ROLES = ['orlando', 'atencion_cliente', 'admin', 'jefe'];

function asegurar(db){
  db.exec(`CREATE TABLE IF NOT EXISTS agenda_revisiones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    duracion INTEGER NOT NULL DEFAULT 30,
    tipo TEXT NOT NULL DEFAULT 'transito',
    siniestro_id INTEGER,
    cliente_nombre TEXT,
    cliente_telefono TEXT,
    vehiculo TEXT,
    aseguradora TEXT,
    numero_siniestro TEXT,
    notas TEXT,
    estado TEXT NOT NULL DEFAULT 'agendada',
    creado_por INTEGER,
    creado_por_nombre TEXT,
    creado_por_rol TEXT,
    creado_en TEXT NOT NULL DEFAULT (datetime('now')),
    llego_en TEXT,
    actualizado_en TEXT
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_agenda_rev_fecha ON agenda_revisiones(fecha)');
}

// Día de la semana de una fecha AAAA-MM-DD (0 = domingo).
const diaSemana = f => new Date(f + 'T12:00:00Z').getUTCDay();
function horasDelDia(fecha){
  const d = diaSemana(fecha);
  if(d === 0) return [];
  return d === 6 ? HORAS.sabado : HORAS.semana;
}
const sumar30 = h => { const [a, b] = h.split(':').map(Number); const m = a * 60 + b + 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
// Medias horas que ocupa una cita.
function bloques(hora, duracion){ return Number(duracion) >= 60 ? [hora, sumar30(hora)] : [hora]; }

function hoyMx(ahora = new Date()){
  return new Intl.DateTimeFormat('en-CA', { timeZone:'America/Mexico_City', year:'numeric', month:'2-digit', day:'2-digit' }).format(ahora);
}
function horaMx(ahora = new Date()){
  return new Intl.DateTimeFormat('en-GB', { timeZone:'America/Mexico_City', hour:'2-digit', minute:'2-digit', hour12:false }).format(ahora);
}

function citasDe(db, desde, hasta){
  return db.prepare(`SELECT a.*, s.numero AS s_numero, s.vehiculo AS s_vehiculo, s.placas AS s_placas, s.aseguradora AS s_aseguradora, s.ubicacion AS s_ubicacion
    FROM agenda_revisiones a LEFT JOIN siniestros s ON s.id = a.siniestro_id
    WHERE a.fecha >= ? AND a.fecha <= ? AND a.estado != 'cancelada' ORDER BY a.fecha, a.hora, a.id`).all(desde, hasta)
    .map(a => ({ ...a, vehiculo: a.vehiculo || a.s_vehiculo, aseguradora: a.aseguradora || a.s_aseguradora, numero_siniestro: a.numero_siniestro || a.s_numero, placas: a.s_placas || null }));
}

// ¿Qué medias horas de ese día están ocupadas? (sin contar la cita `excepto`)
function ocupados(db, fecha, excepto){
  const s = new Set();
  db.prepare(`SELECT id, hora, duracion FROM agenda_revisiones WHERE fecha = ? AND estado IN (${ACTIVAS.map(() => '?').join(',')})`).all(fecha, ...ACTIVAS)
    .forEach(a => { if(a.id !== excepto) bloques(a.hora, a.duracion).forEach(h => s.add(h)); });
  return s;
}

// Revisa que el horario exista, no sea pasado y esté libre. Lanza error con mensaje para la pantalla.
// 16-dic-2026 (Roberto: "A las 9 y necesito la dejes agendada"): Roberto (admin) puede agendar fuera de los horarios
// fijos (p. ej. 9:00 entre semana); se sigue revisando que no sea domingo, que no haya pasado y que no choque con otra cita.
function validarHorario(db, fecha, hora, duracion, excepto, ahora = new Date(), fueraDeHorario = false){
  const err = m => Object.assign(new Error(m), { status:400 });
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw err('Elige el día.');
  const horas = horasDelDia(fecha);
  if(!horas.length) throw err('El domingo no se agendan revisiones.');
  if(fueraDeHorario && !/^([01]\d|2[0-3]):(00|30)$/.test(String(hora || ''))) throw err('Escribe la hora en punto o y media (por ejemplo 09:00).');
  if(!fueraDeHorario && !horas.includes(hora)) throw err('Ese horario no está disponible para revisiones.');
  const hoy = hoyMx(ahora);
  if(fecha < hoy || (fecha === hoy && hora < horaMx(ahora))) throw err('Ese horario ya pasó.');
  const necesita = bloques(hora, duracion);
  if(!fueraDeHorario && necesita.some(h => !horas.includes(h))) throw err('Un daño fuerte ocupa la hora completa: ese horario es el último del bloque. Elige otro.');
  const oc = ocupados(db, fecha, excepto);
  if(necesita.some(h => oc.has(h))) throw err('Ese horario ya está ocupado. Elige otro.');
}

// Unidades en piso que Orlando todavía no revisa y no tienen revisión agendada.
function pisoSinAgenda(db){
  return db.prepare(`SELECT s.id, s.numero, s.vehiculo, s.placas, s.aseguradora, s.fecha_ingreso
    FROM siniestros s
    WHERE s.archivado = 0 AND s.fecha_entrega_real IS NULL AND lower(COALESCE(s.ubicacion,'')) LIKE 'piso%'
      AND (s.valuacion_fecha_envio IS NULL OR s.valuacion_fecha_envio = '')
      AND COALESCE(s.estado_revision_tecnica,'') != 'revision_terminada'
      AND NOT EXISTS (SELECT 1 FROM agenda_revisiones a WHERE a.siniestro_id = s.id AND a.estado IN ('agendada','llego'))
    ORDER BY s.fecha_ingreso ASC, s.id ASC`).all();
}

function agendar(db, b, usuario, ahora = new Date()){
  asegurar(db);
  const err = m => Object.assign(new Error(m), { status:400 });
  const tipo = b.tipo === 'piso' ? 'piso' : 'transito';
  const duracion = Number(b.duracion) >= 60 ? 60 : 30;
  const sid = Number(b.siniestro_id) || null;
  const s = sid ? db.prepare('SELECT id, vehiculo, aseguradora, numero, cliente_nombre, cliente_telefono FROM siniestros WHERE id = ?').get(sid) : null;
  if(sid && !s) throw err('Esa unidad no existe.');
  if(tipo === 'piso' && !s) throw err('Elige la unidad en piso.');
  const T = v => String(v == null ? '' : v).trim();
  const datos = {
    cliente_nombre: T(b.cliente_nombre) || (s && s.cliente_nombre) || '',
    cliente_telefono: T(b.cliente_telefono) || (s && s.cliente_telefono) || '',
    vehiculo: T(b.vehiculo) || (s && s.vehiculo) || '',
    aseguradora: T(b.aseguradora) || (s && s.aseguradora) || '',
    numero_siniestro: T(b.numero_siniestro) || (s && s.numero) || '',
    notas: T(b.notas)
  };
  // Tránsito: ningún dato es obligatorio. Roberto (12-dic-2026): "La información que decías para agendar esta correcta,
  // solo necesito que no sea obligatoria ya que no siempre la vamos a tener". Solo se pide algo para saber de quién es
  // la cita (nombre, teléfono, vehículo, siniestro o una nota).
  if(tipo === 'transito' && !sid && ![datos.cliente_nombre, datos.cliente_telefono, datos.vehiculo, datos.numero_siniestro, datos.notas].some(Boolean))
    throw err('Escribe al menos un dato para saber de quién es la cita (nombre, teléfono, vehículo o una nota).');
  const fuera = !!(b.fuera_de_horario && usuario && usuario.rol === 'admin');
  validarHorario(db, b.fecha, b.hora, duracion, null, ahora, fuera);
  if(fuera && !horasDelDia(b.fecha).includes(b.hora)) datos.notas = ['Fuera de horario (lo agendó Roberto).', datos.notas].filter(Boolean).join(' ');
  const info = db.prepare(`INSERT INTO agenda_revisiones (fecha, hora, duracion, tipo, siniestro_id, cliente_nombre, cliente_telefono, vehiculo, aseguradora, numero_siniestro, notas, creado_por, creado_por_nombre, creado_por_rol)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.fecha, b.hora, duracion, tipo, sid, datos.cliente_nombre, datos.cliente_telefono, datos.vehiculo, datos.aseguradora, datos.numero_siniestro, datos.notas,
      usuario ? usuario.id : null, usuario ? usuario.nombre : null, usuario ? usuario.rol : null);
  return db.prepare('SELECT * FROM agenda_revisiones WHERE id = ?').get(info.lastInsertRowid);
}

function cambiar(db, id, b, usuario, ahora = new Date()){
  asegurar(db);
  const err = (m, st = 400) => Object.assign(new Error(m), { status:st });
  const a = db.prepare('SELECT * FROM agenda_revisiones WHERE id = ?').get(id);
  if(!a) throw err('Cita no encontrada.', 404);
  const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
  switch(b.accion){
    case 'llego':
      if(a.estado !== 'agendada') throw err('Esa cita ya no está pendiente.');
      db.prepare(`UPDATE agenda_revisiones SET estado='llego', llego_en=?, actualizado_en=? WHERE id=?`).run(ts, ts, id); break;
    case 'no_llego':
      if(a.estado !== 'agendada') throw err('Esa cita ya no está pendiente.');
      db.prepare(`UPDATE agenda_revisiones SET estado='no_llego', actualizado_en=? WHERE id=?`).run(ts, id); break;
    case 'cancelar':
      if(!['agendada','no_llego'].includes(a.estado)) throw err('Esa cita ya no se puede cancelar.');
      db.prepare(`UPDATE agenda_revisiones SET estado='cancelada', actualizado_en=? WHERE id=?`).run(ts, id); break;
    case 'reprogramar': {
      if(!['agendada','no_llego'].includes(a.estado)) throw err('Esa cita ya no se puede mover.');
      const dur = b.duracion != null ? (Number(b.duracion) >= 60 ? 60 : 30) : a.duracion;
      validarHorario(db, b.fecha, b.hora, dur, a.id, ahora);
      db.prepare(`UPDATE agenda_revisiones SET fecha=?, hora=?, duracion=?, estado='agendada', actualizado_en=? WHERE id=?`).run(b.fecha, b.hora, dur, ts, id); break;
    }
    case 'vincular': { // ya se dio de alta la unidad: se liga la cita al siniestro
      const s = db.prepare('SELECT id, numero, vehiculo, aseguradora FROM siniestros WHERE id = ?').get(Number(b.siniestro_id));
      if(!s) throw err('Esa unidad no existe.');
      db.prepare(`UPDATE agenda_revisiones SET siniestro_id=?, numero_siniestro=COALESCE(NULLIF(numero_siniestro,''), ?), aseguradora=COALESCE(NULLIF(aseguradora,''), ?), actualizado_en=? WHERE id=?`).run(s.id, s.numero, s.aseguradora, ts, id); break;
    }
    default: throw err('Acción no válida.');
  }
  return db.prepare('SELECT * FROM agenda_revisiones WHERE id = ?').get(id);
}

// Lo que ve la pantalla: días con sus horarios (libre / ocupado) y las citas.
function vista(db, desde, dias = 7, ahora = new Date()){
  asegurar(db);
  const d0 = /^\d{4}-\d{2}-\d{2}$/.test(String(desde || '')) ? desde : hoyMx(ahora);
  const fechas = [];
  for(let i = 0; fechas.length < Math.min(Math.max(Number(dias) || 7, 1), 14) && i < 21; i++){
    const f = new Date(d0 + 'T12:00:00Z'); f.setUTCDate(f.getUTCDate() + i);
    const s = f.toISOString().slice(0, 10);
    if(horasDelDia(s).length) fechas.push(s);
  }
  const citas = fechas.length ? citasDe(db, fechas[0], fechas[fechas.length - 1]) : [];
  const hoy = hoyMx(ahora), ahoraH = horaMx(ahora);
  const diasOut = fechas.map(f => {
    const oc = ocupados(db, f);
    const delDia = citas.filter(c => c.fecha === f);
    // Citas fuera del horario fijo (Roberto) también aparecen en su renglón.
    const base = horasDelDia(f);
    const fuera = delDia.filter(c => ACTIVAS.includes(c.estado)).flatMap(c => bloques(c.hora, c.duracion)).filter(h => !base.includes(h));
    const horarios = [...new Set([...base, ...fuera])].sort().map(h => {
      const cita = delDia.find(c => ACTIVAS.includes(c.estado) && bloques(c.hora, c.duracion).includes(h));
      const pasada = f < hoy || (f === hoy && h < ahoraH);
      return { hora: h, ocupado: oc.has(h), continua: !!(cita && cita.hora !== h), cita_id: cita ? cita.id : null, pasada };
    });
    return { fecha: f, horarios, citas: delDia, libres: horarios.filter(h => !h.ocupado && !h.pasada).length };
  });
  return { dias: diasOut, piso_sin_agenda: pisoSinAgenda(db), hoy };
}

// Avisos al celular de Orlando: cita nueva que agendó otra persona, y "ya llegó".
// 21-dic-2026 (Roberto: "Sería bueno que les llegara a todos el aviso de la cita"): los mismos avisos les llegan
// también a Ale, Dani y Beto (ver conAgenda en server/push.js). A cada quien no le llega la cita que agendó él mismo.
function pushOrlando(db, rolPropio = 'orlando'){
  try{ asegurar(db); }catch(e){ return []; }
  const l = [];
  db.prepare(`SELECT * FROM agenda_revisiones WHERE estado='agendada' AND COALESCE(creado_por_rol,'') != ? AND creado_en >= datetime('now','-3 days') AND fecha >= ?`).all(rolPropio, hoyMx())
    .forEach(a => l.push({ clave:`agenda-${a.id}-${a.fecha}-${a.hora}`, tag:'agenda', titulo:'📅 Revisión agendada',
      cuerpo:`${a.fecha.split('-').reverse().join('/')} ${a.hora}${a.duracion >= 60 ? ' (daño fuerte, 1 h)' : ''}: ${a.vehiculo || ''}${a.cliente_nombre ? ' · ' + a.cliente_nombre : ''}${a.creado_por_nombre ? ' · la agendó ' + a.creado_por_nombre : ''}` }));
  db.prepare(`SELECT * FROM agenda_revisiones WHERE estado='llego' AND llego_en >= datetime('now','-1 days')`).all()
    .forEach(a => l.push({ clave:`agenda-llego-${a.id}`, tag:'agenda', titulo:'🚗 Llegó a revisión', cuerpo:`${a.vehiculo || ''}${a.cliente_nombre ? ' · ' + a.cliente_nombre : ''} (cita de las ${a.hora})` }));
  return l;
}

module.exports = { asegurar, HORAS, ROLES, horasDelDia, bloques, validarHorario, agendar, cambiar, vista, pisoSinAgenda, pushOrlando, hoyMx };
