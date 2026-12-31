// ===================== Mensajes que dependen del caso, no solo de la etapa (31-dic-2026) =====================
// Orlando revisó los mensajes que sugería el tablero (correo "COMENTARIOS MENSAJES SC CONTROL", 30-dic-2026) y en 10 unidades
// no correspondían: "EL MENSAJE SERÍA QUE NOS COMPARTA SU PAGO", "PARA QUE CONFIRME LA CITA", "SI YA SE COMUNICARON CON ELLOS
// PARA EL PAGO DE DAÑOS", "NOS RESERVAMOS EL MENSAJE". Una de ellas tenía el teléfono de otra clienta.
// Roberto (31-dic-2026), sobre los cinco cambios propuestos: "Hazlo".
//   7.1 Autorizada y con deducible sin confirmar -> el seguimiento pide el comprobante (se alterna con el normal, no se repite).
//   7.2 Con cita -> confirmarla (3 días antes o menos). Con cita futura ya no se le pide "agendar su reingreso".
//   7.3 Pago de daños (Tipo de reparación = PDD, ya autorizado y sin empezar a reparar) -> su propio mensaje.
//   7.4 Autorización PARCIAL (31-dic-2026). Roberto: "Está bien que sepan que está autorizado pero parcialmente porque luego
//       dicen que la compañía aún no autoriza y ellos nos corrigen diciendo que sí está autorizado solo que incompleto".
//       Sustituye a 5.3 / 5.6 / 5.7 mientras haya algo por reautorizar; al autorizar todo sale el aviso normal.
//   "No mandar": pausa con motivo y fecha para volver a avisar (máximo 30 días). No quita retrasos ni "ya está lista".
//   Teléfono repetido: avisa si el mismo número está en otra unidad activa con otro cliente.
// Estos textos se mandan a mano desde "Mensajes a clientes"; no son plantillas del envío automático (whatsappFaseA.js).
const vacio = v => !String(v == null ? '' : v).trim();
const f10 = v => String(v || '').slice(0, 10);
const DIAS_CONFIRMAR_CITA = 3, DIAS_PAGO_DANOS = 7, MAX_DIAS_PAUSA = 30;

const PLANTILLAS = { '7.1':{ nombre:'Comprobante de deducible' }, '7.2':{ nombre:'Confirmar cita' }, '7.3':{ nombre:'Pago de daños' },
  '7.4':{ nombre:'Autorización parcial' } };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function fechaLarga(f){ const d = new Date(f + 'T12:00:00Z'); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; }

function asegurar(db){
  const hay = new Set(db.prepare(`SELECT name FROM pragma_table_info('siniestros')`).all().map(c => c.name));
  for(const c of ['mensajes_pausa_motivo', 'mensajes_pausa_hasta', 'mensajes_pausa_por', 'mensajes_pausa_en'])
    if(!hay.has(c)) db.exec(`ALTER TABLE siniestros ADD COLUMN ${c} TEXT`);
}

function texto(db, s, codigo){
  const hola = `Hola, ${String(s.cliente_nombre || '').trim() || 'estimado cliente'}. `;
  const unidad = String(s.vehiculo || '').trim() ? `tu unidad ${String(s.vehiculo).trim()}` : 'tu unidad';
  if(codigo === '7.1') return hola + `La reparación de ${unidad} ya se encuentra autorizada. ¿Nos apoyas compartiéndonos por este medio el comprobante de pago de tu deducible? Si todavía no tienes tu ficha de pago, avísanos y te apoyamos. Gracias.`;
  if(codigo === '7.3') return hola + `La aseguradora ya autorizó el pago de los daños de ${unidad}. ¿Ya se comunicaron contigo para tu pago? Si deseas repararla con nosotros, te invitamos a pasar al taller para dejar tu anticipo y programar la reparación. Quedamos a tus órdenes.`;
  if(codigo === '7.4') return hola + `La aseguradora ya autorizó la reparación de ${unidad}, pero de forma parcial: todavía faltan algunos conceptos por autorizar. Ya estamos dando seguimiento con ellos y en cuanto nos respondan te avisamos cómo continuamos. Gracias.`;
  if(codigo === '7.2'){
    const hora = horaCita(db, s);
    return hola + `Te recordamos que ${unidad} tiene cita en ${require('./taller').nombre} el ${fechaLarga(f10(s.cita_fecha))}${hora ? ` a las ${hora} horas` : ''}. ¿Nos confirmas tu asistencia, por favor? Gracias.`;
  }
  return null;
}
// La hora solo vale si es de esa misma cita (cita_hora se queda con la anterior cuando cambian solo la fecha).
function horaCita(db, s){
  try{ const c = db.prepare(`SELECT hora FROM citas_reparacion WHERE siniestro_id=? AND fecha=? AND estado='agendada' ORDER BY id DESC`).get(s.id, f10(s.cita_fecha)); return c ? c.hora : ''; }
  catch(e){ return ''; }
}
const enviado = (db, id, tipo) => db.prepare(`SELECT MAX(creado_en) m FROM eventos_cliente WHERE siniestro_id=? AND tipo_evento=?`).get(id, tipo).m;
const sinEmpezar = s => vacio(s.estado_produccion) || ['programado', 'sin_iniciar'].includes(s.estado_produccion);
const citaFutura = (s, hoy) => vacio(s.fecha_entrega_real) && f10(s.cita_fecha) > hoy;
const enPausa = (s, hoy) => !vacio(s.mensajes_pausa_motivo) && f10(s.mensajes_pausa_hasta) > hoy;
const esPagoDanos = s => s.tipo_reparacion === 'PDD' && s.estado_autorizacion === 'autorizada' && sinEmpezar(s) && vacio(s.fecha_entrega_real);

// Lo que toca antes del aviso de etapa: undefined = seguir igual que siempre; null = hoy no le toca nada; objeto = este mensaje.
function antesDelAviso(db, s, hoy){
  if(!vacio(s.fecha_entrega_real)) return undefined;
  if(citaFutura(s, hoy)){
    const faltan = Math.round((Date.parse(f10(s.cita_fecha)) - Date.parse(hoy)) / 86400000);
    if(faltan <= DIAS_CONFIRMAR_CITA && !enviado(db, s.id, 'aviso:7.2:' + f10(s.cita_fecha)))
      return { tipo:'aviso', orden:4, color:'ambar', codigo:'7.2', motivo:`Confírmale su cita del ${fechaLarga(f10(s.cita_fecha))}` };
    return undefined;
  }
  if(esPagoDanos(s)){
    const ultimo = enviado(db, s.id, 'seguimiento:7.3');
    if(ultimo && (Date.now() - Date.parse(ultimo.replace(' ', 'T') + 'Z')) / 86400000 < DIAS_PAGO_DANOS) return null;
    return { tipo:'seguimiento', orden:5, color:'gris', codigo:'7.3', dias_sin_aviso: DIAS_PAGO_DANOS, motivo:'Pago de daños: pregúntale si ya lo contactaron e invítalo a reparar con nosotros' };
  }
  return undefined;
}
// Aviso de "hay que agendar tu regreso" cuando la cita ya está dada: fuera de lugar.
const avisoFueraDeLugar = (s, codigo, hoy) => ['5.4', '5.7'].includes(codigo) && citaFutura(s, hoy);
// 7.4: autorización parcial con algo todavía por resolver (sin complementos registrados también cuenta como por resolver).
function parcialPorResolver(db, s){
  if(s.estado_autorizacion !== 'parcial') return false;
  const c = db.prepare(`SELECT COUNT(*) n, SUM(CASE WHEN COALESCE(decision,'pendiente')='pendiente' THEN 1 ELSE 0 END) p FROM complementos WHERE siniestro_id=?`).get(s.id);
  return !c.n || c.p > 0;
}
const codigoAviso = (db, s, codigo) => ['5.3', '5.6', '5.7'].includes(codigo) && parcialPorResolver(db, s) ? '7.4' : codigo;
// Seguimiento de una autorizada con deducible sin confirmar: se alterna con el normal para no estar cobrando cada 3 días.
function codigoSeguimiento(db, s, normal){
  if(!['6.2', '6.3'].includes(normal) || Number(s.deducible_aplica) !== 1 || !vacio(s.deducible_pagado_confirmado_en) || !vacio(s.deducible_excepcion_motivo)) return normal;
  const u = db.prepare(`SELECT tipo_evento FROM eventos_cliente WHERE siniestro_id=? AND tipo_evento LIKE 'seguimiento:%' ORDER BY id DESC LIMIT 1`).get(s.id);
  return u && u.tipo_evento === 'seguimiento:7.1' ? normal : '7.1';
}

// ---- No mandar
const err = (m, status = 400) => Object.assign(new Error(m), { status });
function pausar(db, id, { motivo, hasta, usuario }, hoy){
  const s = db.prepare('SELECT * FROM siniestros WHERE id=?').get(id);
  if(!s) throw err('Unidad no encontrada.', 404);
  motivo = String(motivo || '').trim().slice(0, 300); hasta = String(hasta || '');
  if(motivo.length < 5) throw err('Escribe por qué no se le manda mensaje.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(hasta) || Number.isNaN(Date.parse(hasta)) || hasta <= hoy) throw err('Elige qué día se le vuelve a avisar (de mañana en adelante).');
  if((Date.parse(hasta) - Date.parse(hoy)) / 86400000 > MAX_DIAS_PAUSA) throw err(`Máximo ${MAX_DIAS_PAUSA} días. Si sigue igual, ese día se vuelve a pausar.`);
  db.prepare(`UPDATE siniestros SET mensajes_pausa_motivo=?, mensajes_pausa_hasta=?, mensajes_pausa_por=?, mensajes_pausa_en=datetime('now'), actualizado_en=datetime('now') WHERE id=?`)
    .run(motivo, hasta, usuario ? usuario.nombre : null, s.id);
  require('./utils').registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'mensajes_pausa', campo:'mensajes_pausa_hasta', valor_nuevo:`${hasta}: ${motivo}`, usuario });
  return { ok:true, hasta };
}
function reanudar(db, id, usuario){
  const s = db.prepare('SELECT * FROM siniestros WHERE id=?').get(id);
  if(!s) throw err('Unidad no encontrada.', 404);
  db.prepare(`UPDATE siniestros SET mensajes_pausa_motivo=NULL, mensajes_pausa_hasta=NULL, mensajes_pausa_por=NULL, mensajes_pausa_en=NULL, actualizado_en=datetime('now') WHERE id=?`).run(s.id);
  require('./utils').registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'mensajes_pausa_fin', campo:'mensajes_pausa_hasta', valor_anterior:s.mensajes_pausa_hasta, usuario });
  return { ok:true };
}
const pausadas = (db, hoy) => db.prepare(`SELECT id, numero, vehiculo, placas, cliente_nombre, mensajes_pausa_motivo motivo, mensajes_pausa_hasta hasta, mensajes_pausa_por por
  FROM siniestros WHERE archivado=0 AND COALESCE(mensajes_pausa_motivo,'')!='' AND mensajes_pausa_hasta > ? ORDER BY mensajes_pausa_hasta, id`).all(hoy);

// ---- Teléfono repetido con otro cliente
const tel10 = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const palabras = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(p => p.length > 2);
// Mismo cliente si comparten el nombre completo o dos palabras (nombre y apellido). Sin nombre capturado no se puede saber: se avisa.
function mismoCliente(a, b){
  const x = palabras(a), y = palabras(b);
  if(!x.length || !y.length) return false;
  const comunes = x.filter(p => y.includes(p)).length;
  return comunes >= 2 || comunes === Math.min(x.length, y.length);
}
function indiceTelefonos(unidades){
  const m = new Map();
  for(const s of unidades){ const t = tel10(s.cliente_telefono); if(!t) continue; if(!m.has(t)) m.set(t, []); m.get(t).push(s); }
  return m;
}
function repetidoEn(indice, { id, telefono, nombre }){
  return (indice.get(tel10(telefono)) || []).filter(o => o.id !== Number(id) && !mismoCliente(nombre, o.cliente_nombre))
    .map(o => ({ id:o.id, numero:o.numero, vehiculo:o.vehiculo || '', cliente_nombre:o.cliente_nombre || '' }));
}
function buscarRepetido(db, datos){
  if(!tel10(datos.telefono)) return [];
  return repetidoEn(indiceTelefonos(db.prepare(`SELECT id, numero, vehiculo, cliente_nombre, cliente_telefono FROM siniestros WHERE archivado=0 AND COALESCE(cliente_telefono,'')!=''`).all()), datos);
}

module.exports = { PLANTILLAS, asegurar, texto, antesDelAviso, avisoFueraDeLugar, codigoAviso, codigoSeguimiento, enPausa, pausar, reanudar, pausadas,
  indiceTelefonos, repetidoEn, buscarRepetido, mismoCliente, MAX_DIAS_PAUSA };
