// ===================== Avisos push al celular (11-nov-2026) =====================
// Roberto (11-nov-2026): "Me pregunta Orlando como puede activar notificaciones push en su teléfono para que
// al tener algo por hacer en automático le avise" -> eligió la opción 1 (notificación push del tablero).
//
// Cómo funciona:
//   - En su pantalla de inicio, Orlando toca "Activar avisos en este celular". El navegador le pide permiso y
//     el tablero guarda la suscripción de ESE teléfono (tabla push_suscripciones).
//   - Cada 2 minutos el servidor revisa su lista de pendientes (la misma de su pantalla de inicio) y le manda
//     un aviso por cada cosa NUEVA. Lo que ya se avisó queda en push_avisados para no repetirlo.
//   - Al activar, lo que ya tenía pendiente se marca como avisado (ya lo está viendo en pantalla).
//   - Si llegan más de 3 cosas nuevas juntas, manda un solo aviso con el total (para no llenarle el celular).
//
// Claves: VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY viven en variables de entorno de Render (nunca en el repo).
// Sin ellas todo queda apagado y el botón no aparece.
const { calcularInicioOrlando } = require('./inicioOrlando');

const INTERVALO_MS = 2 * 60 * 1000;
const MAX_AVISOS_SUELTOS = 3;
const HORAS_URGENTE_REAUT = 4;

let webpush = null;
function configurado(){ return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY); }
function cliente(){
  if(!configurado()) return null;
  if(!webpush){
    webpush = require('web-push');
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://tablero-refacciones.onrender.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  }
  return webpush;
}

function asegurarTablas(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_suscripciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      dispositivo TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      ultimo_envio_en TEXT,
      ultimo_error TEXT
    );
    CREATE TABLE IF NOT EXISTS push_avisados (
      usuario_id INTEGER NOT NULL,
      clave TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (usuario_id, clave)
    );
  `);
}

// ---- Qué cuenta como "algo por hacer", por rol ----
// Solo lo que le llega de OTRA persona (lo que él mismo dejó a medias ya lo sabe): reautorizaciones (Roberto),
// unidades nuevas por revisar (Alejandra) y complementos por daño oculto (Beto).
function unidad(x){ return [x.vehiculo, x.placas, x.siniestro_numero].filter(Boolean).join(' · '); }
function pendientesOrlando(db){
  const d = calcularInicioOrlando(db);
  const lista = [];
  for(const c of d.reautorizar){
    if(c.con_daniela) continue; // 13-nov-2026: está con Daniela, no le toca a Orlando
    lista.push({ clave:`reaut-${c.id}`, titulo:'🚨 Fotos editadas para reautorizar', cuerpo:`${unidad(c)}: ${c.pieza_operacion || c.causa || ''}. Tienes ${d.horas_reautorizacion} h.` });
    if(c.horas_restantes != null && c.horas_restantes >= 0 && c.horas_restantes <= HORAS_URGENTE_REAUT && !c.fotos_editadas){
      lista.push({ clave:`reaut-${c.id}-urgente`, titulo:`⏰ Quedan ${c.horas_restantes} h para la reautorización`, cuerpo:`${unidad(c)}: faltan las fotos editadas.` });
    }
  }
  // 1-dic-2026. Roberto, al ver reautorizaciones vencidas de Orlando: "Mas bien recordarle cada 3 horas" -> mientras
  // tenga reautorizaciones pendientes, un aviso con todas juntas a las 9, 12, 3 y 6 (el barrido ya respeta el horario
  // laboral: sábado solo 9 y 12). Se detiene solo cuando las marca como enviadas.
  const rec = recordatorioReautorizaciones(d.reautorizar.filter(c => !c.con_daniela));
  if(rec) lista.push(rec);
  for(const x of d.revisar) lista.push({ clave:`revisar-${x.siniestro_id}`, titulo:'🔍 Unidad nueva por revisar', cuerpo:unidad(x) });
  // 3-dic-2026: Zurich y ANA los valúa Orlando -> avisos de su respuesta vencida (3 días hábiles) y de su arranque.
  for(const x of d.esperando || []) if(x.vencida) lista.push({ clave:`espv-${x.siniestro_id}-${x.enviada}`, titulo:'⏰ Sin respuesta de la aseguradora', cuerpo:`${unidad(x)}: enviada el ${x.enviada}, ya pasaron 3 días hábiles.` });
  for(const x of d.arrancar || []) lista.push({ clave:`arrq-${x.siniestro_id}`, titulo:'🚀 Autorizada: falta enviar el expediente completo', cuerpo:`${unidad(x)}: con OT y proveedores, toca "Enviar expediente completo".` });
  for(const c of d.complementos) lista.push({ clave:`comp-${c.id}`, titulo:'🛠️ Complemento por daño oculto', cuerpo:`${unidad(c)}: ${c.causa || ''}` });
  // 23-nov-2026. Roberto: "que se genere el recordatorio para Orlando que si no termina en tablero no me va a llegar"
  // (los expedientes se mandaban por correo pero no se terminaba "Captura y envío a Roberto" y no le salían por valuar).
  // A las 2 h de terminada la revisión, si sigue sin enviarse en el tablero, se le recuerda una vez.
  const limite = Date.now() - HORAS_RECORDAR_ENVIO * 3600000;
  for(const x of d.captura){
    const t = Date.parse(String(x.revision_tecnica_terminada_en || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(x.revision_tecnica_terminada_en || '')) ? '' : 'Z'));
    if(!isNaN(t) && t <= limite) lista.push({ clave:`envio-${x.siniestro_id}`, titulo:'📨 Termina el envío a Roberto', cuerpo:`${unidad(x)}: si no lo terminas en el tablero, a Roberto no le llega para valuar.` });
  }
  return lista;
}
const HORAS_RECORDAR_ENVIO = 2;

const HORAS_RECORDATORIO_REAUT = [9, 12, 15, 18];
function recordatorioReautorizaciones(lista, ahora = Date.now()){
  if(!lista.length) return null;
  const mx = new Date(ahora - 6 * 3600000); // Veracruz, UTC-6 todo el año
  const turno = HORAS_RECORDATORIO_REAUT.filter(h => mx.getUTCHours() >= h).pop();
  if(turno === undefined) return null;
  const estado = c => c.horas_restantes == null ? 'en espera' : c.horas_restantes < 0
    ? `vencida hace ${-c.horas_restantes >= 48 ? Math.floor(-c.horas_restantes / 24) + ' días' : -c.horas_restantes + ' h'}` : `te quedan ${c.horas_restantes} h`;
  const n = lista.length;
  return { clave:`reaut-recordatorio-${mx.toISOString().slice(0, 10)}-${turno}`, tag:'reaut-recordatorio',
    titulo:`🚨 Tienes ${n} reautorizaci${n === 1 ? 'ón pendiente' : 'ones pendientes'}`,
    cuerpo: lista.map(c => `${c.vehiculo || c.siniestro_numero} (${estado(c)})`).join(', ') };
}

// ---- 12-nov-2026: avisos para todo el equipo. Roberto: "Los demás también me están pidiendo las notificaciones
// push" -> aprobó la lista por persona ("Si, nada fuera de días u horarios laborales"). Igual que con Orlando, solo
// lo NUEVO que le llega de otra persona.
const RECIENTE = "datetime('now','-3 days')";
// Expediente completo enviado por Roberto (autorizada, OT y proveedores asignados) -> Alejandra y Daniela.
function expedientesCompletos(db, quien){
  return db.prepare(`SELECT id AS siniestro_id, numero AS siniestro_numero, vehiculo, placas FROM siniestros
    WHERE archivado = 0 AND expediente_completo_enviado_en IS NOT NULL AND expediente_completo_enviado_en != ''
      AND replace(substr(expediente_completo_enviado_en,1,19),'T',' ') >= ${RECIENTE}`).all()
    .map(x => ({ clave:`expc-${x.siniestro_id}`, titulo:'📂 Expediente completo', cuerpo:`${unidad(x)}: ${quien}` }));
}
function pendientesAlejandra(db){
  const { calcularInicioAlejandra } = require('./inicioAlejandra');
  const lista = [];
  for(const t of calcularInicioAlejandra(db).tarjetas){
    const u = unidad({ vehiculo: t.vehiculo, placas: t.placas, siniestro_numero: t.numero });
    if(t.tipo === 'aviso' && t.codigo === '5.11') lista.push({ clave:`lista-${t.id}`, titulo:'✅ Unidad lista para entregar', cuerpo:`${u}: avísale al cliente que puede pasar por ella.` });
    if(t.tipo === 'reingreso') lista.push({ clave:`reing-${t.tarea_id || t.id}`, titulo:'📅 Agendar reingreso', cuerpo:`${u}: ya llegaron sus piezas.` });
  }
  return lista.concat(expedientesCompletos(db, 'avísale al cliente y coordina su entrada a producción.'));
}
function pendientesDaniela(db){
  const { calcularInicioDaniela } = require('./inicioDaniela');
  const d = calcularInicioDaniela(db);
  const lista = [];
  for(const g of d.recibir){
    const ids = g.piezas.map(z => z.id).sort((a, b) => a - b).join('.');
    lista.push({ clave:`rec-${g.siniestro_id}-${ids}`, titulo:'📦 Piezas entregadas por el proveedor', cuerpo:`${unidad(g)}: ${g.piezas.length} pieza(s) por revisar.` });
  }
  for(const z of d.mal){
    lista.push({ clave:`mal-${z.id}-${z.incidencia ? z.incidencia.id : z.estatus}`, titulo:'⚠️ Pieza mal surtida', cuerpo:`${z.descripcion || 'Pieza'} · ${unidad(z)}` });
  }
  return lista.concat(expedientesCompletos(db, 'da seguimiento a sus pedidos.'));
}
function pendientesBeto(db, usuario){
  const { calcularPanoramaBeto } = require('./panoramaBeto');
  const lista = [];
  for(const x of calcularPanoramaBeto(db)){
    if((x.prioridad === 3 || x.prioridad === 3.5) && !x.estado_produccion){
      lista.push({ clave:`iniciar-${x.id}`, titulo:'🔧 Unidad lista para iniciar', cuerpo:`${unidad({ vehiculo:x.vehiculo, placas:x.placas, siniestro_numero:x.numero })}: ${x.motivo}` });
    }
  }
  db.prepare(`SELECT s.id, s.numero AS siniestro_numero, s.vehiculo, s.placas,
      (SELECT MAX(a.id) FROM auditoria a WHERE a.entidad_tipo='siniestro' AND a.entidad_id=s.id AND a.campo='estado_calidad' AND a.valor_nuevo='rechazado_a_retrabajo') AS aud
    FROM siniestros s WHERE s.archivado = 0 AND s.estado_calidad = 'rechazado_a_retrabajo'`).all()
    .forEach(x => lista.push({ clave:`calrech-${x.id}-${x.aud || 0}`, titulo:'↩️ Calidad: hay algo por corregir', cuerpo: unidad(x) }));
  db.prepare(`SELECT c.id, c.causa, c.pieza_operacion, s.numero AS siniestro_numero, s.vehiculo, s.placas FROM complementos c JOIN siniestros s ON s.id = c.siniestro_id
    WHERE c.tipo = 'dano_oculto' AND c.decision IN ('autorizado','parcial') AND s.archivado = 0
      AND COALESCE(c.decision_en, c.actualizado_en) >= ${RECIENTE}`).all()
    .forEach(c => lista.push({ clave:`compaut-${c.id}`, titulo:'👍 Complemento autorizado', cuerpo:`${unidad(c)}: ${c.pieza_operacion || c.causa || ''}` }));
  let extra = [];
  try{ extra = pendientesExtraBeto(db, usuario); }catch(e){ console.error('[push] extra Beto:', e && e.message); }
  return lista.concat(extra);
}

// 23-nov-2026. Roberto: "Hay que pedirle a Beto las fechas de entrega como siempre se hace con unidades en piso e
// insistirle con que debe colocarla" y, sobre mandarle la notificación: "Si, eso y todo lo que consideres le debe
// llegar". Se agrega a Beto lo que hoy solo veía en el corte de las 3 pm o tenía que preguntar:
//   - unidad en piso sin fecha de entrega (mismo criterio que el corte: GNP en piso siempre; las demás con piezas)
//   - fecha de entrega hoy / mañana / vencida (problema: "fechas que se le olvidan por volumen de trabajo")
//   - unidad que reingresó al taller (problema: "reingresó y Beto no se entera")
//   - terminada hace 4 h o más sin revisión de calidad (la revisión la hace Beto)
//   - orden de trabajo nueva (problema: "las OT se le acumulan y las rápidas quedan debajo")
//   - aviso que alguien le dejó a él en una unidad (tareas con responsable = Beto)
const ZONA_MX = 'America/Mexico_City';
const diaMx = f => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_MX, year:'numeric', month:'2-digit', day:'2-digit' }).format(f);
const HORAS_CALIDAD_BETO = 4; // mismo umbral que el corte de las 3 pm
function pendientesExtraBeto(db, usuario, ahora = new Date()){
  const { calcularPanoramaBeto } = require('./panoramaBeto');
  const hoy = diaMx(ahora), manana = diaMx(new Date(ahora.getTime() + 86400000));
  const u = x => unidad({ vehiculo: x.vehiculo, placas: x.placas, siniestro_numero: x.numero || x.siniestro_numero });
  const lista = [];
  for(const x of calcularPanoramaBeto(db)){
    if(x.en_transito || x.reingreso_citado) continue;
    const gnp = /^gnp/i.test(String(x.aseguradora || ''));
    const f = x.fecha_entrega_prevista ? String(x.fecha_entrega_prevista).slice(0, 10) : '';
    if(!f){
      if(gnp || x.refacciones_completas || x.piezas_suficientes){
        lista.push({ clave:`sinfecha-${x.id}`, titulo:'📅 Unidad en piso sin fecha de entrega', cuerpo:`${u(x)}: colócale su fecha de entrega hoy.${gnp ? ' Es GNP y cuenta para el indicador.' : ''}` });
      }
    }else if(f < hoy){
      lista.push({ clave:`vencida-${x.id}-${f}`, titulo:'🚨 Fecha de entrega vencida', cuerpo:`${u(x)}: se debía entregar el ${f.split('-').reverse().join('/')}.` });
    }else if(f === hoy || f === manana){
      lista.push({ clave:`vence-${x.id}-${f}`, titulo: f === hoy ? '⏰ Se entrega hoy' : '⏰ Se entrega mañana', cuerpo:`${u(x)}: revisa que vaya a tiempo.` });
    }
  }
  // 9-dic-2026. Roberto: "Hazlo" (que a Beto se le recuerde DIARIO lo que no tiene fecha de entrega o ya la venció,
  // no solo una vez). Un resumen cada mañana (primer barrido del horario laboral) hasta que lo corrija.
  const sinFecha = lista.filter(p => p.clave.startsWith('sinfecha-')), vencidas = lista.filter(p => p.clave.startsWith('vencida-'));
  if(sinFecha.length || vencidas.length){
    const nombres = l => l.map(p => p.cuerpo.split(':')[0].split(' · ')[0]).join(', ');
    const partes = [];
    if(sinFecha.length) partes.push(`Sin fecha (${sinFecha.length}): ${nombres(sinFecha)}`);
    if(vencidas.length) partes.push(`Vencidas (${vencidas.length}): ${nombres(vencidas)}`);
    const n = sinFecha.length + vencidas.length;
    lista.push({ clave:`fechas-dia-${hoy}`, tag:'fechas-dia', titulo:`📅 ${n} unidad${n === 1 ? '' : 'es'} sin fecha de entrega o vencida${n === 1 ? '' : 's'}`, cuerpo: partes.join(' · ').slice(0, 400) });
  }
  db.prepare(`SELECT id, numero, vehiculo, placas, COALESCE(reingreso_recibido_en, autosurtido_reingreso_en) AS en FROM siniestros
    WHERE archivado = 0 AND ${require('./entregadas').NO_ENTREGADA} AND (estado_produccion IS NULL OR estado_produccion != 'terminado')
      AND replace(substr(COALESCE(reingreso_recibido_en, autosurtido_reingreso_en, ''),1,19),'T',' ') >= ${RECIENTE}`).all()
    .forEach(x => lista.push({ clave:`reingreso-${x.id}-${String(x.en).slice(0, 10)}`, titulo:'🚗 Unidad de regreso en el taller', cuerpo:`${u(x)}: ya reingresó, asígnala.` }));
  try{
    require('./calidadPendiente').unidadesPorRevisarCalidad(db, { minHoras: HORAS_CALIDAD_BETO })
      .forEach(x => lista.push({ clave:`calidad-${x.id}`, titulo:'🔎 Falta revisión de calidad', cuerpo:`${u(x)}: terminada hace ${x.horas_terminada} h.` }));
  }catch(e){}
  db.prepare(`SELECT a.id, s.numero, s.vehiculo, s.placas FROM archivos a JOIN siniestros s ON s.id = a.entidad_id
    WHERE a.entidad_tipo = 'siniestro' AND a.tipo = 'Orden de trabajo' AND COALESCE(a.eliminado, 0) = 0 AND s.archivado = 0
      AND a.creado_en >= ${RECIENTE}`).all()
    .forEach(x => lista.push({ clave:`ot-${x.id}`, titulo:'📄 Nueva orden de trabajo', cuerpo:`${u(x)}: ya puedes verla en el tablero.` }));
  if(usuario && usuario.id){
    db.prepare(`SELECT t.id, t.descripcion, s.numero, s.vehiculo, s.placas FROM tareas t LEFT JOIN siniestros s ON s.id = t.siniestro_id
      WHERE t.responsable_id = ? AND t.estado IN ('pendiente','en_proceso') AND t.creado_en >= ${RECIENTE}`).all(usuario.id)
      .forEach(t => lista.push({ clave:`tarea-${t.id}`, titulo:'📌 Aviso para ti', cuerpo:`${t.vehiculo ? u(t) + ': ' : ''}${String(t.descripcion || '').replace(/^Beto:\s*/i, '').slice(0, 180)}` }));
  }
  return lista;
}
// 9-dic-2026. Roberto: "todo lo pendiente se le debe recordar diario a la persona responsable mediante el tablero".
// Un aviso al día (el primer barrido del horario laboral, 9:00) con todas sus tareas abiertas, hasta que las marque
// como hechas. La clave lleva la fecha, así que se repite cada día laboral.
function recordatorioTareas(db, usuario, ahora = new Date()){
  if(!usuario || !usuario.id) return null;
  const hoy = diaMx(ahora);
  const filas = db.prepare(`SELECT t.descripcion, t.fecha_limite, s.vehiculo, s.numero FROM tareas t LEFT JOIN siniestros s ON s.id = t.siniestro_id
    WHERE t.responsable_id = ? AND t.estado IN ('pendiente','en_proceso') ORDER BY (t.fecha_limite IS NULL OR t.fecha_limite = ''), t.fecha_limite, t.creado_en`).all(usuario.id);
  if(!filas.length) return null;
  const vencidas = filas.filter(t => t.fecha_limite && String(t.fecha_limite).slice(0, 10) < hoy).length;
  const n = filas.length;
  const cuerpo = filas.slice(0, 4).map(t => `${t.vehiculo || t.numero ? (t.vehiculo || t.numero) + ': ' : ''}${String(t.descripcion || '').slice(0, 70)}`).join(' · ')
    + (n > 4 ? ` · y ${n - 4} más` : '') + (vencidas ? ` (${vencidas} vencida${vencidas === 1 ? '' : 's'})` : '');
  return { clave:`tareas-dia-${hoy}`, tag:'tareas-dia', titulo:`📌 Tienes ${n} pendiente${n === 1 ? '' : 's'}`, cuerpo };
}
function tareasNuevas(db, usuario){
  return db.prepare(`SELECT t.id, t.descripcion, s.numero, s.vehiculo, s.placas FROM tareas t LEFT JOIN siniestros s ON s.id = t.siniestro_id
    WHERE t.responsable_id = ? AND t.estado IN ('pendiente','en_proceso') AND t.creado_en >= ${RECIENTE}`).all(usuario.id)
    .map(t => ({ clave:`tarea-${t.id}`, titulo:'📌 Aviso para ti', cuerpo:`${t.vehiculo ? unidad({ vehiculo:t.vehiculo, placas:t.placas, siniestro_numero:t.numero }) + ': ' : ''}${String(t.descripcion || '').slice(0, 180)}` }));
}
function pendientesRoberto(db){
  const { calcularInicioRoberto, LIMITE_COMPLEMENTO } = require('./inicioRoberto');
  const d = calcularInicioRoberto(db, { alertas: false });
  const u = x => unidad({ vehiculo: x.vehiculo, placas: x.placas, siniestro_numero: x.numero });
  const lista = [];
  d.por_valuar.forEach(x => lista.push({ clave:`valuar-${x.id}`, titulo:'🧮 Expediente listo para valuar', cuerpo: u(x) }));
  d.complementos.forEach(c => lista.push({ clave:`compd-${c.complemento_id}`, titulo:`💲 Complemento de más de $${LIMITE_COMPLEMENTO.toLocaleString('es-MX')}`, cuerpo:`${u(c)}: necesita tu decisión.` }));
  d.reautorizaciones.forEach(c => {
    if(c.horas_restantes < 0) lista.push({ clave:`reautv-${c.complemento_id}`, titulo:'🚨 Reautorización vencida', cuerpo:`${u(c)}: Orlando no mandó las fotos editadas.` });
    else lista.push({ clave:`reaut6-${c.complemento_id}`, titulo:`⏰ Reautorización vence en ${c.horas_restantes} h`, cuerpo:`${u(c)}: ${c.pieza_operacion || ''}` });
  });
  db.prepare(`SELECT id, numero AS siniestro_numero, vehiculo, placas, encuesta_comentarios FROM siniestros
    WHERE encuesta_estado = 'no_solicitar' AND fecha_entrega_real >= date('now','-15 days')`).all()
    .forEach(x => lista.push({ clave:`inconf-${x.id}`, titulo:'😕 Cliente GNP inconforme en la entrega', cuerpo:`${unidad(x)}: ${String(x.encuesta_comentarios || '').replace(/^Inconforme en la entrega: /, '')}` }));
  return lista;
}
// 12-nov-2026 (personal de patio, ver server/patio.js): lo que reporta el técnico le llega a quien le toca
// (Daniela: pieza; Orlando: daño oculto; Beto: "terminé" y falta material) y al técnico, cuando Beto le asigna una unidad.
const P = require('./patio');
const conPatio = (fuente, extra) => db => { let l = fuente(db); try{ l = l.concat(extra(db)); }catch(e){} return l; };
function pendientesTecnico(db, usuario){ try{ return P.pushTecnico(db, usuario); }catch(e){ return []; } }
pendientesTecnico.porUsuario = true; // la lista cambia por persona, no por rol
// 23-nov-2026: la lista de Beto incluye los avisos que le dejan a ÉL (tareas), así que se calcula por persona.
function fuenteBeto(db, usuario){ let l = pendientesBeto(db, usuario); try{ l = l.concat(P.pushBeto(db)); }catch(e){} return l; }
fuenteBeto.porUsuario = true;
// 24-nov-2026: avisos del apartado de Particulares (ver server/particulares.js).
const conParticulares = (fuente, quien) => { const f = (db, u) => { let l = fuente(db, u); try{ l = l.concat(require('./particulares').pendientesPush(db, quien)); }catch(e){} return l; }; f.porUsuario = fuente.porUsuario; return f; };
// 3-dic-2026 (Roberto: "solo yo confirmaría"): los pagos por confirmar le llegan solo al admin, no al jefe.
function fuenteAdmin(db){
  let l = pendientesRoberto(db); try{ l = l.concat(require('./particulares').pushRoberto(db)); }catch(e){}
  // 4-dic-2026: expediente que Orlando devolvió sin fotos.
  try{ db.prepare(`SELECT c.id, c.pieza_operacion, c.devuelto_motivo, c.devuelto_nota, c.devuelto_en, s.vehiculo, s.numero FROM complementos c JOIN siniestros s ON s.id=c.siniestro_id
      WHERE c.tipo='no_autorizado_inicial' AND c.devuelto_sin_fotos=1 AND c.regresado_aseguradora_en IS NULL AND c.decision='pendiente' AND s.archivado=0`).all()
    .forEach(c => l.push({ clave:`devsf-${c.id}-${c.devuelto_en}`, titulo:'↩ Orlando te devolvió un expediente (sin fotos)', cuerpo:`${c.vehiculo || c.numero}: ${c.devuelto_motivo}. ${c.devuelto_nota}` })); }catch(e){}
  return l;
}
// 3-dic-2026: Daniela desde casa (15-31 dic, server/periodoRemoto.js): Beto y Alejandra reciben "piezas entregadas por
// el proveedor" (ellos las revisan) y Daniela los avisos de clientes de Alejandra (unidad lista, agendar reingreso).
const conPeriodoRemoto = (fuente, extra) => { const f = (db, u) => { let l = fuente(db, u); try{ if(require('./periodoRemoto').activo()) l = l.concat(extra(db, u)); }catch(e){} return l; }; f.porUsuario = fuente.porUsuario; return f; };
const piezasEntregadas = db => pendientesDaniela(db).filter(a => a.clave.startsWith('rec-'));
const avisosClientes = db => pendientesAlejandra(db).filter(a => a.clave.startsWith('lista-') || a.clave.startsWith('reing-'));
// 12-dic-2026: agenda de revisiones -> a Orlando le avisa la cita nueva que le agendan y cuando llega el carro.
// 21-dic-2026 (Roberto: "Sería bueno que les llegara a todos el aviso de la cita"): también a Ale, Dani y Beto.
const conAgenda = (fuente, rol = 'orlando') => { const f = (db, u) => { let l = fuente(db, u); try{ l = l.concat(require('./agendaRevisiones').pushOrlando(db, rol)); }catch(e){} return l; }; f.porUsuario = fuente.porUsuario; return f; };
// 16-dic-2026 (Roberto: "que la indicación sea para Vanessa pero también la puedan ver Ale y Dani"): mensajes al cliente
// con 2 h sin salir -> a las tres; con 4 h -> a Roberto, junto con los pendientes de 2+ días vencidos y los clientes GNP
// en riesgo antes de entregar (ver server/mensajesClientes.js).
const MC = () => require('./mensajesClientes');
// 21-dic-2026: escalamiento por rol (Vanessa al momento, Dani a las 2 h, Ale a las 4 h; ver server/mensajesClientes.js).
// 23-dic-2026 (Roberto: "debe avisar que se debe reprogramar por inasistencia"): citas no cumplidas, misma escala.
const reprogramar = (db, rol) => { try{ return require('./agendaRevisiones').pushReprogramar(db, new Date(), rol); }catch(e){ console.error('[push] reprogramar', e && e.message); return []; } };
const conMensajes = (fuente, rol) => { const f = (db, u) => { let l = fuente(db, u); try{ l = l.concat(MC().pushEquipo(db, new Date(), rol)); }catch(e){} return l.concat(reprogramar(db, rol)); }; f.porUsuario = fuente.porUsuario; return f; };
const fuenteVanessa = db => { let l = []; try{ l = MC().pushEquipo(db, new Date(), 'vanessa'); }catch(e){} return l.concat(reprogramar(db, 'vanessa')); };
const conVigilanciaRoberto = fuente => db => { let l = fuente(db); try{ l = l.concat(MC().pushRoberto(db), MC().vencidosRoberto(db), MC().pushRiesgoRoberto(db)); }catch(e){} return l; };
const FUENTES = { orlando: conAgenda(conPatio(pendientesOrlando, P.pushOrlando)), atencion_cliente: conAgenda(conMensajes(conPeriodoRemoto(conParticulares(pendientesAlejandra, 'alejandra'), piezasEntregadas), 'atencion_cliente'), 'atencion_cliente'),
  operativo: conAgenda(conMensajes(conPeriodoRemoto(conParticulares(conPatio(pendientesDaniela, P.pushDaniela), 'daniela'), avisosClientes), 'operativo'), 'operativo'),
  beto: conAgenda(conPeriodoRemoto(conParticulares(fuenteBeto, 'beto'), piezasEntregadas), 'beto'), admin: conVigilanciaRoberto(fuenteAdmin), jefe: pendientesRoberto, tecnico: pendientesTecnico,
  vanessa: fuenteVanessa };

// ---- Horario laboral (12-nov-2026, Roberto: "nada fuera de días u horarios laborales"; eligió L-V 9-7, Sáb 9-2).
// Fuera de horario no se manda nada; lo que surja se avisa al abrir (agrupado si son más de 3).
// Veracruz = America/Mexico_City, UTC-6 todo el año (sin horario de verano desde 2022).
// 28-dic-2026: tampoco en festivos oficiales (horario y festivos en server/diasLaborales.js).
const enHorarioLaboral = require('./diasLaborales').enHorario;

function disponiblePara(rol){ return configurado() && !!FUENTES[rol]; }

function marcarAvisados(db, usuarioId, claves){
  const st = db.prepare('INSERT OR IGNORE INTO push_avisados (usuario_id, clave) VALUES (?, ?)');
  for(const k of claves) st.run(usuarioId, k);
}

// Al activar: lo que ya tiene pendiente no se avisa (ya lo ve en pantalla).
function marcarBase(db, usuario){
  const fuente = FUENTES[usuario.rol];
  if(!fuente) return;
  marcarAvisados(db, usuario.id, fuente(db, usuario).map(p => p.clave));
}

function guardarSuscripcion(db, usuario, sub, dispositivo){
  if(!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth){
    throw new Error('Suscripción inválida.');
  }
  db.prepare(`INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth, dispositivo) VALUES (?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET usuario_id=excluded.usuario_id, p256dh=excluded.p256dh, auth=excluded.auth, dispositivo=excluded.dispositivo, ultimo_error=NULL`)
    .run(usuario.id, sub.endpoint, String(sub.keys.p256dh), String(sub.keys.auth), String(dispositivo || '').slice(0, 200));
  marcarBase(db, usuario);
}

function quitarSuscripcion(db, usuarioId, endpoint){
  return db.prepare('DELETE FROM push_suscripciones WHERE usuario_id = ? AND endpoint = ?').run(usuarioId, String(endpoint || '')).changes;
}

// Manda un aviso a todos los celulares del usuario. `enviar` se puede reemplazar en pruebas.
async function enviarAUsuario(db, usuarioId, aviso, enviar){
  const subs = db.prepare('SELECT * FROM push_suscripciones WHERE usuario_id = ?').all(usuarioId);
  // 28-dic-2026: en Pits Boca los avisos también llevan los nombres de su equipo (igual que las pantallas).
  const nom = require('./taller').personas ? require('./marcaTaller').cambiarPersonas : t => t;
  const payload = JSON.stringify({ titulo: nom(String(aviso.titulo || '')), cuerpo: nom(String(aviso.cuerpo || '')), tag: aviso.tag || aviso.clave || 'sc', url: aviso.url || '/' }); // url: 13-nov-2026, el aviso del reporte abre su página
  let enviados = 0;
  for(const s of subs){
    try{
      await enviar({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      db.prepare(`UPDATE push_suscripciones SET ultimo_envio_en = datetime('now'), ultimo_error = NULL WHERE id = ?`).run(s.id);
      enviados++;
    }catch(e){
      // 404/410: el celular ya no acepta avisos (se desinstaló o se quitó el permiso) -> se borra.
      if(e && (e.statusCode === 404 || e.statusCode === 410)) db.prepare('DELETE FROM push_suscripciones WHERE id = ?').run(s.id);
      else db.prepare('UPDATE push_suscripciones SET ultimo_error = ? WHERE id = ?').run(String((e && e.message) || e).slice(0, 300), s.id);
    }
  }
  return enviados;
}

function enviarReal(sub, payload){ return cliente().sendNotification(sub, payload, { TTL: 12 * 3600, urgency: 'high' }); }

let corriendo = false;
async function barrido(db, { enviar = enviarReal, ahora = new Date() } = {}){
  if(corriendo) return { omitido: true };
  if(!enHorarioLaboral(ahora)) return { fuera_de_horario: true };
  corriendo = true;
  const resultado = { usuarios: 0, avisos: 0 };
  try{
    // 10-dic-2026: antes de recordar, se cierran solos los pendientes que ya se cumplieron (ver server/tareasAuto.js).
    try{ require('./tareasAuto').revisarCierres(db); }catch(e){ console.error('[push] cierres', e && e.message); }
    // 16-dic-2026: anota desde cuándo está pendiente cada mensaje al cliente (ver server/mensajesClientes.js).
    try{ require('./mensajesClientes').vigilar(db, ahora); }catch(e){ console.error('[push] mensajes', e && e.message); }
    const usuarios = db.prepare(`SELECT DISTINCT u.id, u.rol FROM usuarios u JOIN push_suscripciones p ON p.usuario_id = u.id WHERE u.activo = 1`).all();
    const porRol = {}; // la misma lista sirve para todos los usuarios del mismo rol en este barrido
    for(const u of usuarios){
      const fuente = FUENTES[u.rol];
      if(!fuente) continue;
      resultado.usuarios++;
      const ya = new Set(db.prepare('SELECT clave FROM push_avisados WHERE usuario_id = ?').all(u.id).map(r => r.clave));
      let todos;
      try{ todos = fuente.porUsuario ? fuente(db, u) : (porRol[u.rol] || (porRol[u.rol] = fuente(db))); }catch(e){ console.error('[push] pendientes de', u.rol, e && e.message); continue; }
      try{ // 9-dic-2026: recordatorio diario + aviso al momento de cada pendiente nuevo que le asignan (a todos, no solo a Beto)
        const rt = recordatorioTareas(db, u, ahora); if(rt) todos = todos.concat(rt);
        const claves = new Set(todos.map(p => p.clave));
        todos = todos.concat(tareasNuevas(db, u).filter(p => !claves.has(p.clave)));
      }catch(e){ console.error('[push] tareas de', u.id, e && e.message); }
      const nuevos = todos.filter(p => !ya.has(p.clave));
      if(!nuevos.length) continue;
      // Se marcan antes de enviar: si el envío falla no se reintenta en cada barrido (lo sigue viendo en pantalla).
      marcarAvisados(db, u.id, nuevos.map(p => p.clave));
      const esDiario = p => p.tag === 'tareas-dia' || p.tag === 'fechas-dia' || p.tag === 'vencidos-dia'; // 16-dic-2026: vencidos de Roberto // 9-dic-2026: los recordatorios diarios van aparte, nunca en el resumen
      const diario = nuevos.filter(esDiario), resto = nuevos.filter(p => !esDiario(p));
      const avisos = diario.concat(resto.length > MAX_AVISOS_SUELTOS
        ? [{ titulo:`📋 Tienes ${resto.length} pendientes nuevos`, cuerpo: resto.slice(0, 3).map(p => p.titulo.replace(/^\S+\s/, '')).join(', ') + '…', tag:'resumen' }]
        : resto);
      for(const a of avisos){ resultado.avisos += (await enviarAUsuario(db, u.id, a, enviar)) ? 1 : 0; }
    }
  }catch(e){
    console.error('[push] barrido falló:', e && e.message);
  }finally{
    corriendo = false;
  }
  return resultado;
}

function iniciarAvisosPush(db){
  asegurarTablas(db);
  if(process.env.TEST_DB_PATH || !configurado()) return null;
  setTimeout(() => barrido(db), 30 * 1000);
  return setInterval(() => barrido(db), INTERVALO_MS);
}

module.exports = { asegurarTablas, iniciarAvisosPush, barrido, enviarAUsuario, guardarSuscripcion, quitarSuscripcion, disponiblePara, configurado, enviarReal,
  enHorarioLaboral, FUENTES, pendientesOrlando, recordatorioReautorizaciones, pendientesAlejandra, pendientesDaniela, pendientesBeto, pendientesExtraBeto, pendientesRoberto, recordatorioTareas };
