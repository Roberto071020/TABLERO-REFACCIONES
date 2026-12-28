// ===================== Lista para reparar + Citas a reparación (16-dic-2026) =====================
// Orlando (correo "CAMBIOS SC CONTROL", 16-dic-2026): "Que también se agregue un módulo visible para todos de AGENDA
// REINGRESO REPARACION o CITAS A REPARACION, la forma de alimentarse venga precedido de un check previo por parte del
// área de refacciones donde se indique que la unidad ya cuenta con todas las piezas para comenzar a reparar, o bien ya se
// puede iniciar el proceso de reparación, quedando pendientes piezas que no afecten el proceso del mismo."
// Roberto (16-dic-2026): "ponle 4 pero con opción a agregar uno más (les pedirías comentarios del porqué se agrega o quién
// lo autorizó) y las citas a reparación deberían tener horarios fijos para no duplicar (si fuera necesario igual duplicar
// algún horario se tiene que explicar la razón)".
// Flujo:
//   1) Refacciones (Dani; Orlando mientras la cubre) marca la unidad "Lista para reparar": todas las piezas o puede
//      iniciar con pendientes que no detienen la reparación. Al llegar al 90% de piezas el tablero se lo recuerda a
//      refacciones (ya no va directo a Ale).
//   2) Si la unidad está circulando, a Ale le aparece "Agendar reingreso" y agenda en un horario fijo.
//   3) Máximo 4 citas por día; una 5a solo con motivo y quién la autorizó. Un horario ya ocupado solo con motivo.
//   4) La cita llena siniestros.cita_fecha (Beto ya la ve como reingreso por llegar) y queda en "Citas a reparación".

const MAX_POR_DIA = 4;
const MAX_CON_EXTRA = 5;
// Horarios fijos (día de la semana: 1 = lunes ... 6 = sábado). Roberto (16-dic-2026): "L-V 9 - 9:30 - 10 - 10:30. Sábados por
// lo regular no se citan para reparación pero quedaría solo 9:30 - 10 - 10:30".
const HORARIOS = {
  1:['09:00','09:30','10:00','10:30'], 2:['09:00','09:30','10:00','10:30'], 3:['09:00','09:30','10:00','10:30'],
  4:['09:00','09:30','10:00','10:30'], 5:['09:00','09:30','10:00','10:30'], 6:['09:30','10:00','10:30'],
};
const TIPOS_LISTA = { completas:'Ya están todas las piezas', parcial:'Puede iniciar: lo que falta no detiene la reparación' };

function hoyMX(){ return new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10); }
const diaSemana = fecha => new Date(fecha + 'T12:00:00Z').getUTCDay();
const { festivo } = require('./diasLaborales'); // 28-dic-2026: en festivo oficial no se dan citas
const horariosDe = fecha => festivo(fecha) ? [] : (HORARIOS[diaSemana(fecha)] || []);

function asegurarEsquema(db){
  db.exec(`CREATE TABLE IF NOT EXISTS citas_reparacion (
    id INTEGER PRIMARY KEY AUTOINCREMENT, siniestro_id INTEGER NOT NULL, fecha TEXT NOT NULL, hora TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'agendada', extra INTEGER NOT NULL DEFAULT 0, duplicada INTEGER NOT NULL DEFAULT 0,
    motivo TEXT, autorizo TEXT, creado_por INTEGER, creado_por_nombre TEXT, creado_en TEXT DEFAULT (datetime('now')),
    cancelada_en TEXT, cancelada_por_nombre TEXT, motivo_cancelacion TEXT)`);
  const cols = new Set(db.prepare('PRAGMA table_info(siniestros)').all().map(c => c.name));
  for(const [c, t] of [['lista_reparar_en','TEXT'],['lista_reparar_tipo','TEXT'],['lista_reparar_nota','TEXT'],['lista_reparar_por','TEXT'],['cita_hora','TEXT']]){
    if(!cols.has(c)) db.exec(`ALTER TABLE siniestros ADD COLUMN ${c} ${t}`);
  }
}

const responsableDe = (db, rol) => { const u = db.prepare(`SELECT id FROM usuarios WHERE rol = ? AND activo = 1 ORDER BY id LIMIT 1`).get(rol); return u ? u.id : null; };
const esCirculando = s => s.ingreso_tipo === 'circulando' || /tr[aá]nsito/i.test(String(s.ubicacion || ''));
const unidadTxt = s => [s.vehiculo, s.placas, s.numero].filter(Boolean).join(' · ');

function porcentaje(db, id){
  const r = db.prepare(`SELECT COUNT(z.id) total, SUM(CASE WHEN z.estatus = 'Recibida físicamente' THEN 1 ELSE 0 END) recibidas
    FROM pedidos p JOIN piezas z ON z.pedido_id = p.id WHERE p.siniestro_id = ?`).get(id);
  return { total: r.total || 0, recibidas: r.recibidas || 0, pct: r.total ? Math.round((r.recibidas || 0) / r.total * 100) : 0 };
}

// 1) Marca de refacciones.
function marcarLista(db, { siniestroId, tipo, nota, usuario }){
  asegurarEsquema(db);
  if(!TIPOS_LISTA[tipo]) throw Object.assign(new Error('Elige si ya están todas las piezas o si puede iniciar con lo que falta.'), { status:400 });
  if(tipo === 'parcial' && !String(nota || '').trim()) throw Object.assign(new Error('Escribe qué piezas faltan y por qué no detienen la reparación.'), { status:400 });
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(siniestroId);
  if(!s) throw Object.assign(new Error('Unidad no encontrada.'), { status:404 });
  db.prepare(`UPDATE siniestros SET lista_reparar_en = datetime('now'), lista_reparar_tipo = ?, lista_reparar_nota = ?, lista_reparar_por = ?, actualizado_en = datetime('now') WHERE id = ?`)
    .run(tipo, String(nota || '').trim() || null, usuario ? usuario.nombre : null, s.id);
  const { registrarAuditoria } = require('./utils');
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'lista_para_reparar', campo:'lista_reparar_tipo', valor_nuevo:`${TIPOS_LISTA[tipo]}${nota ? ' — ' + nota : ''}`, usuario });
  // Se cierra el recordatorio de refacciones.
  db.prepare(`UPDATE tareas SET estado='completada', completado_en=datetime('now') WHERE siniestro_id=? AND disparador='revisar_lista_reparar' AND estado IN ('pendiente','en_proceso')`).run(s.id);
  let tareaAle = null;
  if(esCirculando(s) && !(s.cita_fecha && s.cita_fecha >= hoyMX())){
    const ya = db.prepare(`SELECT id FROM tareas WHERE siniestro_id=? AND disparador IN ('lista_reparar','reingreso_90pct') AND estado IN ('pendiente','en_proceso')`).get(s.id);
    if(ya) tareaAle = ya.id;
    else tareaAle = Number(db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,responsable_id,creado_por)
      VALUES (?,?,?,?,'pendiente','automatica','lista_reparar',?,?)`).run(s.id, 'mensaje',
      `Lista para reparar (${tipo === 'completas' ? 'todas las piezas' : 'puede iniciar'}): agenda la cita de reingreso con el cliente.`,
      hoyMX(), responsableDe(db, 'atencion_cliente'), usuario ? usuario.id : null).lastInsertRowid);
  }
  return { ok:true, circulando: esCirculando(s), tarea_ale: tareaAle };
}

// Al 90% de piezas, recordatorio a refacciones (antes iba directo a Ale como 'reingreso_90pct').
// 18-dic-2026 (Roberto: depurar pendientes antes de evidenciar los días de retraso): si la unidad ya está en piso
// y su reparación ya arrancó (o terminó), marcar "Lista para reparar" ya no sirve para nada: no se crea el
// recordatorio y los que siguen abiertos se cierran solos.
const YA_EN_REPARACION = `s.ubicacion = 'Piso' AND s.estado_produccion IS NOT NULL AND s.estado_produccion NOT IN ('', 'programado', 'sin_iniciar')`;

function recordarRefacciones(db){
  asegurarEsquema(db);
  db.prepare(`UPDATE tareas SET estado='completada', completado_en=datetime('now')
    WHERE disparador='revisar_lista_reparar' AND estado IN ('pendiente','en_proceso')
      AND siniestro_id IN (SELECT s.id FROM siniestros s WHERE ${YA_EN_REPARACION})`).run();
  const candidatos = db.prepare(`SELECT s.id, COUNT(z.id) total, SUM(CASE WHEN z.estatus = 'Recibida físicamente' THEN 1 ELSE 0 END) recibidas
    FROM siniestros s JOIN pedidos p ON p.siniestro_id = s.id JOIN piezas z ON z.pedido_id = p.id
    WHERE s.archivado = 0 AND s.requiere_refacciones = 'si' AND (s.lista_reparar_en IS NULL OR s.lista_reparar_en = '')
      AND (s.cita_fecha IS NULL OR s.cita_fecha = '') AND (s.fecha_entrega_real IS NULL OR s.fecha_entrega_real = '')
      AND NOT (${YA_EN_REPARACION})
    GROUP BY s.id
    HAVING COUNT(z.id) > 0 AND (CAST(SUM(CASE WHEN z.estatus = 'Recibida físicamente' THEN 1 ELSE 0 END) AS REAL) / COUNT(z.id)) >= 0.9`).all();
  let n = 0;
  for(const c of candidatos){
    const ya = db.prepare(`SELECT 1 FROM tareas WHERE siniestro_id=? AND disparador IN ('revisar_lista_reparar','reingreso_90pct','lista_reparar') AND estado IN ('pendiente','en_proceso')`).get(c.id);
    if(ya) continue;
    db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,responsable_id,creado_por)
      VALUES (?,?,?,?,'pendiente','automatica','revisar_lista_reparar',?,NULL)`).run(c.id, 'pendiente',
      `Ya llegó el ${Math.round(c.recibidas / c.total * 100)}% de las piezas (${c.recibidas}/${c.total}): revisa y marca "Lista para reparar" para que Ale le dé cita.`,
      hoyMX(), responsableDe(db, 'operativo'));
    n++;
  }
  return n;
}

// Unidades que refacciones tiene que revisar (en su módulo): con piezas, sin marca de lista, sin entregar.
function porRevisar(db){
  asegurarEsquema(db);
  const filas = db.prepare(`SELECT s.* FROM siniestros s WHERE s.archivado = 0 AND s.requiere_refacciones = 'si'
    AND (s.lista_reparar_en IS NULL OR s.lista_reparar_en = '') AND (s.fecha_entrega_real IS NULL OR s.fecha_entrega_real = '')
    AND EXISTS (SELECT 1 FROM pedidos p JOIN piezas z ON z.pedido_id = p.id WHERE p.siniestro_id = s.id)`).all();
  return filas.map(s => ({ id:s.id, numero:s.numero, vehiculo:s.vehiculo, placas:s.placas, aseguradora:s.aseguradora, ubicacion:s.ubicacion,
    circulando: esCirculando(s), ...porcentaje(db, s.id) })).filter(x => x.pct >= 60).sort((a, b) => b.pct - a.pct);
}

// Unidades listas para reparar que esperan cita (circulando, sin cita futura).
function porAgendar(db){
  asegurarEsquema(db);
  const hoy = hoyMX();
  return db.prepare(`SELECT * FROM siniestros WHERE archivado = 0 AND lista_reparar_en IS NOT NULL AND lista_reparar_en != ''
    AND (fecha_entrega_real IS NULL OR fecha_entrega_real = '') AND (cita_fecha IS NULL OR cita_fecha = '' OR cita_fecha < ?)
    AND (fecha_admision IS NULL OR fecha_admision = '' OR ingreso_tipo = 'circulando' OR ubicacion LIKE 'Tr%')`).all(hoy)
    .filter(esCirculando)
    .map(s => ({ id:s.id, numero:s.numero, vehiculo:s.vehiculo, placas:s.placas, cliente_nombre:s.cliente_nombre, cliente_telefono:s.cliente_telefono,
      aseguradora:s.aseguradora, lista_reparar_tipo:s.lista_reparar_tipo, lista_reparar_nota:s.lista_reparar_nota, lista_reparar_en:s.lista_reparar_en }));
}

function citasDel(db, desde, hasta){
  asegurarEsquema(db);
  return db.prepare(`SELECT c.*, s.numero, s.vehiculo, s.placas, s.cliente_nombre, s.aseguradora, s.lista_reparar_tipo, s.fecha_admision
    FROM citas_reparacion c JOIN siniestros s ON s.id = c.siniestro_id WHERE c.estado = 'agendada' AND c.fecha BETWEEN ? AND ? ORDER BY c.fecha, c.hora, c.id`).all(desde, hasta);
}

// Agenda: los próximos N días con horarios (ocupados/libres).
function agenda(db, dias = 14){
  asegurarEsquema(db);
  const hoy = hoyMX();
  const fin = new Date(Date.parse(hoy) + (dias - 1) * 86400000).toISOString().slice(0, 10);
  const citas = citasDel(db, hoy, fin);
  const out = [];
  for(let i = 0; i < dias; i++){
    const f = new Date(Date.parse(hoy) + i * 86400000).toISOString().slice(0, 10);
    const hs = horariosDe(f);
    const delDia = citas.filter(c => c.fecha === f);
    if(!hs.length && !delDia.length) continue;
    out.push({ fecha:f, dia_semana: diaSemana(f), horarios: hs.map(h => ({ hora:h, citas: delDia.filter(c => c.hora === h) })),
      fuera_de_horario: delDia.filter(c => !hs.includes(c.hora)), total: delDia.length, lleno: delDia.length >= MAX_POR_DIA });
  }
  return { hoy, max_por_dia: MAX_POR_DIA, max_con_extra: MAX_CON_EXTRA, dias: out, por_agendar: porAgendar(db) };
}

// 2) Agendar.
function agendar(db, { siniestroId, fecha, hora, motivo, autorizo, usuario }){
  asegurarEsquema(db);
  const err = (m, extra) => Object.assign(new Error(m), { status:400 }, extra || {});
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(siniestroId);
  if(!s) throw Object.assign(new Error('Unidad no encontrada.'), { status:404 });
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw err('Elige la fecha.');
  if(fecha < hoyMX()) throw err('La fecha ya pasó.');
  const hs = horariosDe(fecha);
  if(!hs.length) throw err(festivo(fecha) ? `Ese día es festivo oficial (${festivo(fecha)}): no hay citas.` : 'Ese día no hay citas (domingo).');
  if(!hs.includes(hora)) throw err('Elige uno de los horarios fijos: ' + hs.join(', ') + '.');
  motivo = String(motivo || '').trim(); autorizo = String(autorizo || '').trim();
  const delDia = db.prepare(`SELECT * FROM citas_reparacion WHERE fecha = ? AND estado = 'agendada' AND siniestro_id != ?`).all(fecha, s.id);
  const extra = delDia.length >= MAX_POR_DIA;
  const duplicada = delDia.some(c => c.hora === hora);
  if(delDia.length >= MAX_CON_EXTRA) throw err(`Ese día ya tiene ${delDia.length} citas (máximo ${MAX_CON_EXTRA} con la extra). Elige otro día.`, { codigo:'DIA_LLENO' });
  if(extra && (!motivo || !autorizo)) throw err(`Ese día ya tiene ${MAX_POR_DIA} citas. Para agregar una más escribe el motivo y quién lo autorizó.`, { codigo:'REQUIERE_EXTRA' });
  if(duplicada && !motivo) throw err(`El horario de las ${hora} ya está ocupado. Elige otro, o escribe por qué se tiene que duplicar.`, { codigo:'REQUIERE_DUPLICAR' });
  // Una sola cita vigente por unidad: la anterior se cancela (reprogramación).
  const previa = db.prepare(`SELECT * FROM citas_reparacion WHERE siniestro_id = ? AND estado = 'agendada'`).all(s.id);
  for(const p of previa) db.prepare(`UPDATE citas_reparacion SET estado='cancelada', cancelada_en=datetime('now'), cancelada_por_nombre=?, motivo_cancelacion='Reprogramada' WHERE id=?`).run(usuario ? usuario.nombre : null, p.id);
  const id = Number(db.prepare(`INSERT INTO citas_reparacion (siniestro_id, fecha, hora, extra, duplicada, motivo, autorizo, creado_por, creado_por_nombre)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(s.id, fecha, hora, extra ? 1 : 0, duplicada ? 1 : 0, motivo || null, autorizo || null, usuario ? usuario.id : null, usuario ? usuario.nombre : null).lastInsertRowid);
  db.prepare(`UPDATE siniestros SET cita_fecha = ?, cita_hora = ?, actualizado_en = datetime('now') WHERE id = ?`).run(fecha, hora, s.id);
  db.prepare(`UPDATE tareas SET estado='completada', completado_en=datetime('now') WHERE siniestro_id=? AND disparador IN ('lista_reparar','reingreso_90pct') AND estado IN ('pendiente','en_proceso')`).run(s.id);
  const { registrarAuditoria } = require('./utils');
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'cita_reparacion', campo:'cita_fecha', valor_anterior:s.cita_fecha,
    valor_nuevo:`${fecha} ${hora}${extra ? ' (extra: ' + motivo + ', autorizó ' + autorizo + ')' : duplicada ? ' (horario duplicado: ' + motivo + ')' : ''}`, usuario });
  return { id, extra, duplicada, previas_canceladas: previa.length };
}

function cancelar(db, { citaId, motivo, usuario }){
  asegurarEsquema(db);
  const c = db.prepare('SELECT * FROM citas_reparacion WHERE id = ?').get(citaId);
  if(!c || c.estado !== 'agendada') throw Object.assign(new Error('La cita no existe o ya no está vigente.'), { status:404 });
  if(!String(motivo || '').trim()) throw Object.assign(new Error('Escribe por qué se cancela.'), { status:400 });
  db.prepare(`UPDATE citas_reparacion SET estado='cancelada', cancelada_en=datetime('now'), cancelada_por_nombre=?, motivo_cancelacion=? WHERE id=?`).run(usuario ? usuario.nombre : null, String(motivo).trim(), c.id);
  db.prepare(`UPDATE siniestros SET cita_fecha = NULL, cita_hora = NULL, actualizado_en = datetime('now') WHERE id = ? AND cita_fecha = ?`).run(c.siniestro_id, c.fecha);
  require('./utils').registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:c.siniestro_id, accion:'cita_reparacion_cancelada', campo:'cita_fecha', valor_anterior:`${c.fecha} ${c.hora}`, valor_nuevo:String(motivo).trim(), usuario });
  return { ok:true };
}

module.exports = { MAX_POR_DIA, MAX_CON_EXTRA, HORARIOS, TIPOS_LISTA, horariosDe, asegurarEsquema, marcarLista, recordarRefacciones, porRevisar, porAgendar, agenda, agendar, cancelar };
