const express = require('express');
const db = require('../db');
const { requireAuth, requireRole, requireRoleDueno } = require('../auth');
const { registrarAuditoria, auditarCambios, archivarSiniestrosVencidos, calcularRutaAseguradora, sistemaValuacionSugerido, calcularSemaforo, verificarDisponibleParaRevision, requisitosAdmisionFaltantes, marcarHitoGeneradoAutomatico } = require('../utils');
const whatsappFaseA = require('../whatsappFaseA'); // WhatsApp Fase A -- modo "solo registro", autorizado por Roberto (3-sep-2026)
const router = express.Router();

const PLACEHOLDERS = ['', 'por confirmar', 'sin datos', 'n/a', 'na', 'pendiente', '-', 'xxx'];
// Tránsito = circulando (fuera del taller). Acepta "Tránsito", "TRANSITO", "transito".
function esUbicacionTransito(u){ return /^tr/i.test(String(u || '').trim()); }
function esGenerico(v){ return !v || PLACEHOLDERS.includes(String(v).trim().toLowerCase()); }
function calcularCompleto(row){
  return (!esGenerico(row.vehiculo) && !esGenerico(row.placas)) ? 1 : 0;
}

// Triage Daniela, item 10 (matriz de roles): el PATCH general de siniestros cubre campos de varios
// módulos especializados (admisión, técnica, expediente, valuación/autorización, producción, calidad,
// entrega, finiquito). El frontend ya oculta los botones de captura a quien no es el rol dueño de cada
// módulo, pero el backend no lo exigía: cualquier usuario autenticado podía escribir esos campos llamando
// la API directamente. Esto formaliza en el servidor la misma separación que ya existe en pantalla, para
// que "solo lectura" sea real y no solo una convención de la interfaz. Los campos generales del expediente
// (vehículo, placas, cliente, notas, etc.) siguen abiertos a cualquier usuario autenticado, como siempre.
// 30-dic-2026 (Roberto: "Si a todo"): Vanessa con los permisos de Orlando, menos valuar Zurich y ANA ("las hace Orla").
// Por eso el grupo 'valuación/autorización' se queda sin ella.
const GRUPOS_CAMPOS_RESTRINGIDOS = [
  { campos:['cita_fecha','grua_operador','grua_hora','fecha_admision','kilometraje','combustible_nivel','llaves_entregadas','pertenencias','estado_admision','motivo_admision','ingreso_tipo','ingreso_seguro','requiere_dado_seguridad','dado_seguridad_colocado','grupo_whatsapp_creado','es_particular','deducible_aplica'],
    roles:['atencion_cliente','vanessa','admin','jefe'], nombre:'admisión' },
  { campos:['estado_revision_tecnica','riesgo_seguridad','riesgo_seguridad_motivo','estado_evidencia','tipo_reparacion'],
    roles:['orlando','vanessa','admin','jefe'], nombre:'revisión técnica' },
  { campos:['fecha_borrador_captura','excel_capturado','excel_capturado_fecha','fotos_completas','fotos_completas_fecha','enviado_propietario','enviado_propietario_fecha'],
    roles:['orlando','vanessa','admin','jefe', ...require('../taller').rolesArmadoExtra], nombre:'captura y envío' }, // 4-dic-2026: Melany en Pits Boca
  { campos:['estado_expediente','sistema_valuacion','expediente_folio','expediente_listo_fecha'],
    // Orlando absorbe temporalmente la captura de Vanessa (incapacidad, 31-ago-2026).
    roles:['vanessa','orlando','admin','jefe', ...require('../taller').rolesArmadoExtra], nombre:'expediente digital' },
  { campos:['valuacion_folio','valuacion_version','valuacion_importe','valuacion_fecha_envio','valuacion_fecha_respuesta','valuacion_observaciones',
      'estado_autorizacion','autorizacion_fecha_envio','autorizacion_fecha_respuesta','autorizador','autorizacion_importe','autorizacion_restricciones',
      'piezas_autorizadas_cambio','estado_valuacion'],
    roles:['orlando','admin','jefe'], nombre:'valuación/autorización' },
  { campos:['estado_produccion','entrega_compromiso_gnp'], roles:['beto','orlando','vanessa','admin','jefe'], nombre:'producción' },
  // Puntos 5-8 del documento PORTAL SC (Orlando, 8-sep-2026): flujo de Autosurtidos. Daniela cotiza
  // (autosurtido_cotizado_en) y regresa el expediente a Alejandra, quien agenda la cita de ingreso
  // (cita_fecha, ya cubierto por el grupo de admisión), anota el reingreso físico y carga el inventario
  // condicional (los tres restantes).
  { campos:['autosurtido_cotizado_en'], roles:['operativo','admin','jefe'], nombre:'cotización de autosurtido (Daniela)' },
  { campos:['autosurtido_reingreso_en','autosurtido_inventario_cargado','autosurtido_inventario_cargado_en'],
    roles:['atencion_cliente','admin','jefe'], nombre:'reingreso e inventario de autosurtido (Alejandra)' },
  // 6-nov-2026 (Roberto): Beto es el responsable de la revisión de calidad, pero todos pueden hacerla y liberarla.
  { campos:['estado_calidad'], roles:['beto','orlando','atencion_cliente','operativo','vanessa','admin','jefe'], nombre:'calidad' },
  { campos:['entrega_receptor','entrega_identificacion','entrega_kilometraje','entrega_combustible','entrega_llaves_entregadas','entrega_observacion','estado_entrega','deducible_pagado_confirmado_en','entrega_encuesta_gnp_solicitada'],
    roles:['beto','atencion_cliente','admin','jefe'], nombre:'entrega' },
  { campos:['finiquito_estado','finiquito_fecha','finiquito_observacion','encuesta_estado','encuesta_calificacion','encuesta_comentarios','postventa_resultado'],
    roles:['atencion_cliente','admin','jefe'], nombre:'finiquito/encuesta' }
];
function campoRestringidoSinPermiso(body, rol, supervisa){
  for(const g of GRUPOS_CAMPOS_RESTRINGIDOS){
    if(g.campos.some(c=> body[c] !== undefined) && !g.roles.includes(rol)) return g.nombre;
    // 3-dic-2026: valuar y registrar autorizaciones sigue siendo solo de Roberto (no de la supervisora).
    if(supervisa && g.nombre === 'valuación/autorización' && g.campos.some(c=> body[c] !== undefined)) return g.nombre;
  }
  return null;
}

router.get('/', requireAuth, (req, res)=>{
  archivarSiniestrosVencidos(db);
  const { aseguradora, q, archivado } = req.query;
  let sql = 'SELECT * FROM siniestros WHERE 1=1';
  const params = [];
  if(aseguradora){ sql += ' AND aseguradora = ?'; params.push(aseguradora); }
  if(q){ sql += ' AND (numero LIKE ? OR placas LIKE ? OR vehiculo LIKE ?)'; const like = `%${q}%`; params.push(like,like,like); }
  // Módulo Alejandra (Fase 1): el módulo de Daniela (rol operativo) solo debe ver expedientes
  // relevantes para refacciones. 'por_definir' se sigue mostrando porque ella puede ser quien lo determine
  // al dar de alta el primer pedido. Solo se oculta lo marcado explícitamente como 'no'.
  if(req.session.user.rol === 'operativo'){ sql += " AND requiere_refacciones != 'no'"; }
  // Requerimiento de Daniela: archivar a los 3 meses de la entrega sin borrar nada, solo para no saturar
  // la vista diaria. Por default se ocultan los archivados; ?archivado=1 los muestra únicamente a ellos;
  // ?archivado=all muestra ambos (para búsqueda/historial).
  if(archivado === '1'){ sql += ' AND archivado = 1'; }
  else if(archivado !== 'all'){ sql += ' AND archivado = 0'; }
  sql += ' ORDER BY creado_en DESC';
  res.json(db.prepare(sql).all(...params));
});

// 30-dic-2026: dónde está cada unidad activa, para la etiqueta "En piso / Circulando" de todas las listas.
router.get('/ubicaciones', requireAuth, requireRole('orlando','vanessa','beto','operativo','atencion_cliente','consulta','admin','jefe'), (req, res)=>{
  const o = {};
  for(const s of db.prepare(`SELECT id, ubicacion FROM siniestros WHERE archivado = 0`).all()) o[s.id] = require('../misPendientes').ubicacionTexto(s.ubicacion);
  res.json(o);
});

router.get('/:id', requireAuth, (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  // Detalle de qué falta exactamente para quedar disponible para revisión (sección 3.1 de la propuesta
  // de Orlando) -- ya sellado (fecha_hora_disponible_revision) no hace falta recalcular nada.
  const admisionFaltantes = s.fecha_hora_disponible_revision ? [] : requisitosAdmisionFaltantes(db, s);
  res.json({ ...s, semaforo: calcularSemaforo(s), admision_faltantes: admisionFaltantes });
});

// 19-nov-2026: quien recibe la unidad confirma (y corrige si hace falta) los datos tomados del volante.
const CAMPOS_VOLANTE = ['vehiculo','placas','vin','cliente_nombre','cliente_telefono','cliente_correo'];
router.post('/:id/confirmar-volante', requireAuth, requireRole('atencion_cliente','operativo','orlando','vanessa','beto','admin','jefe'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  if(!s.volante_origen) return res.status(400).json({ error:'Esta unidad no se dio de alta por volante.' });
  if(s.volante_confirmado_en) return res.status(400).json({ error:'Los datos del volante ya estaban confirmados.' });
  const b = req.body || {};
  const nuevo = { ...s };
  for(const c of CAMPOS_VOLANTE) if(b[c] !== undefined) nuevo[c] = String(b[c]).trim();
  if(b.deducible_aplica !== undefined && b.deducible_aplica !== '') nuevo.deducible_aplica = Number(b.deducible_aplica) ? 1 : 0;
  nuevo.volante_confirmado_en = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`UPDATE siniestros SET vehiculo=?, placas=?, vin=?, cliente_nombre=?, cliente_telefono=?, cliente_correo=?, deducible_aplica=?, volante_confirmado_en=?, actualizado_en=datetime('now') WHERE id=?`)
    .run(nuevo.vehiculo, nuevo.placas, nuevo.vin, nuevo.cliente_nombre, nuevo.cliente_telefono, nuevo.cliente_correo, nuevo.deducible_aplica, nuevo.volante_confirmado_en, s.id);
  auditarCambios(db, { entidad_tipo:'siniestro', entidad_id:s.id, anterior:s, nuevo, usuario:req.session.user });
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'volante_confirmado', valor_nuevo:'Datos del volante confirmados con la unidad', usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});

router.post('/', requireAuth, (req, res)=>{
  const b = req.body;
  if(!b.numero || !String(b.numero).trim()) return res.status(400).json({ error:'El número de siniestro es obligatorio.' });
  const existente = db.prepare('SELECT * FROM siniestros WHERE numero = ?').get(String(b.numero).trim());
  if(existente) return res.status(409).json({ error:'Ya existe un siniestro con ese número (no se crean duplicados).', duplicado: existente });
  if(!b.aseguradora) return res.status(400).json({ error:'La aseguradora es obligatoria.' });
  // 19-nov-2026 (Roberto: "ni que se duplique la información"): si las placas o el VIN coinciden con una unidad dada de
  // alta por volante que todavía no llega, se pregunta si es la misma antes de crear otra (es_otro_siniestro = sí, crear).
  if(!b.es_otro_siniestro){
    const V = require('../volantes');
    const c = V.buscarCoincidencia(db, { placas: b.placas, vin: b.vin, numero: b.numero });
    if(c) return res.status(409).json({ error: V.mensajeCoincidencia(c), coincide_volante: c });
  }
  // 27-nov-2026 (Roberto: "¿consideras que todos deberíamos poder registrar unidades?... muchas veces Ale no lo hace por
  // no estar en su lugar"): ahora registra más gente, así que también se pregunta si las placas ya están en una unidad
  // activa. Nunca bloquea: puede ser otro siniestro del mismo carro (es_otro_siniestro = sí, crear).
  if(!b.es_otro_siniestro){
    const AR = require('../altaRapida');
    const m = AR.buscarMismaPlaca(db, { placas: b.placas, numero: b.numero });
    if(m) return res.status(409).json({ error: AR.mensajeMismaPlaca(m), coincide_unidad: m });
  }
  // Módulo Alejandra (Fase 1): cuando ella da de alta el expediente desde recepción, los datos
  // básicos de contacto son obligatorios. No se exige a otros roles, para no alterar el flujo actual de Daniela.
  if(req.session.user.rol === 'atencion_cliente'){
    if(!b.cliente_nombre || !String(b.cliente_nombre).trim()) return res.status(400).json({ error:'El nombre del cliente es obligatorio.' });
    if(!b.cliente_telefono || !String(b.cliente_telefono).trim()) return res.status(400).json({ error:'El teléfono del cliente es obligatorio.' });
    if(!b.cliente_correo || !String(b.cliente_correo).trim()) return res.status(400).json({ error:'El correo del cliente es obligatorio.' });
  }
  const requiereRefacciones = ['si','no','por_definir'].includes(b.requiere_refacciones) ? b.requiere_refacciones : 'por_definir';

  const completo = calcularCompleto(b);
  const piezasIniciales = b.piezas_autorizadas_cambio!==undefined && b.piezas_autorizadas_cambio!=='' ? Number(b.piezas_autorizadas_cambio) : null;
  const rutaInicial = calcularRutaAseguradora(b.aseguradora, piezasIniciales);
  const sistemaValuacionInicial = (b.sistema_valuacion && String(b.sistema_valuacion).trim()) || sistemaValuacionSugerido(b.aseguradora);
  const esParticular = (b.es_particular===1||b.es_particular===true||b.es_particular==='1') ? 1 : 0;
  const llavesEntregadasIni = (b.llaves_entregadas===1||b.llaves_entregadas===true||b.llaves_entregadas==='1') ? 1 : 0;
  const dadoSeguridadIni = (b.dado_seguridad_colocado===1||b.dado_seguridad_colocado===true||b.dado_seguridad_colocado==='1') ? 1 : 0;
  // deducible_aplica: informativo del alta (¿aplica o no?), tri-estado; NO es cubre_deducible (eso se
  // pregunta aparte, en la entrega, cuando ya quedó validado con la aseguradora y en firme).
  const deducibleAplicaIni = (b.deducible_aplica===''||b.deducible_aplica===undefined||b.deducible_aplica===null) ? null
    : ((b.deducible_aplica===1||b.deducible_aplica===true||b.deducible_aplica==='1') ? 1 : 0);
  // Documento de Alejandra (2-sep-2026): "Fecha de admisión" ya no se captura a mano en el alta normal
  // -- el formulario "Nuevo expediente" la manda ya resuelta (hoy) porque ahí sí representa que la unidad
  // está físicamente presente. Aquí solo se respeta lo que venga en el body (o queda null si no viene),
  // para no romper el patrón de "reingreso citado" (un expediente que se cita a futuro sin que el
  // vehículo haya llegado todavía no debe traer fecha_admision).
  const fechaAdmisionIni = (b.fecha_admision!==undefined && b.fecha_admision!==null && String(b.fecha_admision).trim()!=='')
    ? b.fecha_admision : null;
  const info = db.prepare(`INSERT INTO siniestros (numero,aseguradora,vehiculo,anio_modelo,placas,vin,fecha_ingreso,ubicacion,responsable,estatus_general,notas,completo,creado_por,
      cliente_nombre,cliente_telefono,cliente_correo,cliente_notas,orden_admision,canal_origen,etapa_actual,prioridad,requiere_refacciones,
      ingreso_tipo,ingreso_seguro,piezas_autorizadas_cambio,aseguradora_ruta_refacciones,aseguradora_regla_aplicada,sistema_valuacion,
      es_particular,llaves_entregadas,dado_seguridad_colocado,deducible_aplica,fecha_admision)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?, ?,?,?,?,?)`)
    .run(String(b.numero).trim(), b.aseguradora, b.vehiculo||'', b.anio_modelo||'', b.placas||'', b.vin||'',
         b.fecha_ingreso || new Date().toISOString().slice(0,10), b.ubicacion||'Piso', b.responsable||req.session.user.nombre,
         b.estatus_general||'Abierto', b.notas||'', completo, req.session.user.id,
         b.cliente_nombre||'', b.cliente_telefono||'', b.cliente_correo||'', b.cliente_notas||'', b.orden_admision||'',
         b.canal_origen||'', b.etapa_actual||'Preingreso', b.prioridad||'', requiereRefacciones,
         b.ingreso_tipo||'', b.ingreso_seguro!==undefined?(b.ingreso_seguro?1:0):null, piezasIniciales, rutaInicial.ruta, rutaInicial.regla, sistemaValuacionInicial,
         esParticular, llavesEntregadasIni, dadoSeguridadIni, deducibleAplicaIni, fechaAdmisionIni);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: info.lastInsertRowid, accion:'alta', usuario:req.session.user,
    valor_nuevo: `Siniestro ${b.numero} (${b.aseguradora})` });
  // 27-nov-2026: alta rápida hecha por alguien que no es Ale -> le aparece a ella como "falta recibirla".
  if(b.alta_rapida && req.session.user.rol !== 'atencion_cliente'){
    db.prepare(`UPDATE siniestros SET alta_rapida_por=?, alta_rapida_en=datetime('now') WHERE id=?`)
      .run(String(req.session.user.nombre || '').split(' ')[0] || 'otra persona', info.lastInsertRowid);
  }

  // Módulo Alejandra (Fase 2): alta de expediente -> tarea automática de mensaje inicial (regla del punto 7 del documento).
  if(req.session.user.rol === 'atencion_cliente'){
    db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,responsable_id,fecha_limite,estado,origen,disparador,creado_por)
      VALUES (?,?,?,?,?,'pendiente','automatica','alta_expediente',?)`)
      .run(info.lastInsertRowid, 'mensaje', 'Enviar mensaje inicial: explicar el proceso y confirmar datos de recepción con el cliente.',
           req.session.user.id, new Date().toISOString().slice(0,10), req.session.user.id);
  }

  const creado = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(info.lastInsertRowid);
  whatsappFaseA.procesarCreacionSiniestro(db, creado); // solo registro interno, no envía nada
  res.status(201).json({ ...creado, advertencia: completo ? null : 'Faltan datos (vehículo/placas). Queda marcado como Pendiente de completar.' });
});

// Punto 2 del documento PORTAL SC (Orlando, 8-sep-2026): "en el tablero de Alejandra, que le permita
// editar los datos capturados del siniestro, ya que en ocasiones los captura erróneamente y no hay modo
// de poder editarlo." El formulario "Editar" ya existía para vehículo/placas/año/notas/cliente, pero el
// NÚMERO de siniestro (el dato que más le importa a Orlando cuando se equivoca al capturarlo) nunca fue
// editable -- no estaba en la lista de campos del PATCH general. Se agrega aquí, con la MISMA validación
// de duplicados que ya usa el alta (POST): nunca se permite dejar dos siniestros con el mismo número.
function numeroDuplicado(numero, idPropio){
  const fila = db.prepare('SELECT * FROM siniestros WHERE numero = ? AND id != ?').get(String(numero).trim(), idPropio);
  return fila || null;
}

router.patch('/:id', requireAuth, (req, res)=>{
  const anterior = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!anterior) return res.status(404).json({ error:'Siniestro no encontrado.' });
  const moduloSinPermiso = campoRestringidoSinPermiso(req.body, req.session.user.rol, req.session.user.supervisa);
  if(moduloSinPermiso) return res.status(403).json({ error: `No tienes permiso para modificar campos de ${moduloSinPermiso}.` });
  // 3-dic-2026 (Roberto: "solo cuando sea ANA necesito que se pueda seleccionar si es por BDEO o ACG"): al registrar el
  // envío de la valuación de una unidad ANA, el sistema es obligatorio.
  if(req.body.valuacion_fecha_envio && String(anterior.aseguradora || '').trim().toUpperCase() === 'ANA'){
    const sis = req.body.sistema_valuacion !== undefined ? req.body.sistema_valuacion : anterior.sistema_valuacion;
    if(!require('../valuaOrlando').SISTEMAS_ANA.includes(sis)) return res.status(400).json({ error:'En ANA indica si la valuación fue por BDEO o por ACG.' });
  }
  if(req.body.numero !== undefined){
    const numeroNuevo = String(req.body.numero || '').trim();
    if(!numeroNuevo) return res.status(400).json({ error:'El número de siniestro no puede quedar vacío.' });
    const dup = numeroDuplicado(numeroNuevo, req.params.id);
    if(dup) return res.status(409).json({ error:'Ya existe otro siniestro con ese número (no se crean duplicados).', duplicado: dup });
  }
  const campos = ['numero','aseguradora','vehiculo','anio_modelo','placas','vin','fecha_ingreso','ubicacion','responsable','estatus_general','notas',
    'cliente_nombre','cliente_telefono','cliente_correo','cliente_notas','orden_admision','canal_origen','etapa_actual','prioridad',
    'requiere_refacciones','deducible','forma_pago','fecha_entrega_prevista','fecha_entrega_real','postventa_programada','postventa_completada',
    'estado_valuacion','estado_produccion','estado_calidad','ingreso_tipo','ingreso_seguro','piezas_autorizadas_cambio','entrega_compromiso_gnp',
    // Documento Maestro / Fase B: recepción, admisión y revisión técnica (Orlando)
    'cita_fecha','grua_operador','grua_hora','fecha_admision','kilometraje','combustible_nivel','llaves_entregadas','pertenencias',
    'estado_admision','motivo_admision','estado_revision_tecnica','riesgo_seguridad','riesgo_seguridad_motivo','estado_evidencia',
    'requiere_dado_seguridad','dado_seguridad_colocado','grupo_whatsapp_creado','es_particular','deducible_aplica',
    // MODIFICACIONES DE TABLERO ALEJANDRA (28-ago-2026): tipo de reparación, lo captura Orlando en revisión técnica
    'tipo_reparacion',
    // Documento Maestro / Fase C: captura y armado de expediente (Vanessa)
    'estado_expediente','sistema_valuacion','expediente_folio','expediente_listo_fecha',
    // Documento Maestro / Fase D: valuación y autorización
    'valuacion_folio','valuacion_version','valuacion_importe','valuacion_fecha_envio','valuacion_fecha_respuesta','valuacion_observaciones',
    'estado_autorizacion','autorizacion_fecha_envio','autorizacion_fecha_respuesta','autorizador','autorizacion_importe','autorizacion_restricciones',
    // Documento Maestro / Fase F: control de calidad, entrega, finiquito y encuesta
    'estado_calidad','entrega_receptor','entrega_identificacion','entrega_kilometraje','entrega_combustible','entrega_llaves_entregadas','entrega_observacion','estado_entrega',
    'finiquito_estado','finiquito_fecha','finiquito_observacion','encuesta_estado','encuesta_calificacion','encuesta_comentarios','postventa_resultado','deducible_pagado_confirmado_en','entrega_encuesta_gnp_solicitada',
    // Propuesta Orlando/Vanessa fusionados: Excel capturado, fotos/carpeta completas, enviado al propietario
    'fecha_borrador_captura','excel_capturado','excel_capturado_fecha','fotos_completas','fotos_completas_fecha','enviado_propietario','enviado_propietario_fecha',
    // Documento PORTAL SC (Orlando, 8-sep-2026), puntos 7 y 8: flujo de Autosurtidos.
    'autosurtido_cotizado_en','autosurtido_reingreso_en','autosurtido_inventario_cargado','autosurtido_inventario_cargado_en'];
  const nuevo = { ...anterior };
  campos.forEach(c=>{ if(req.body[c] !== undefined) nuevo[c] = req.body[c]; });
  if(req.body.numero !== undefined) nuevo.numero = String(req.body.numero).trim();
  nuevo.completo = calcularCompleto(nuevo);

  // Punto 4 del documento PORTAL SC (Orlando, 8-sep-2026): timestamp AUTOMÁTICO, nunca capturado a mano
  // -- se sella solo la PRIMERA vez que estado_revision_tecnica pasa a 'revision_terminada' (mismo patrón
  // "gana el primer registro" que fecha_borrador_captura/excel_capturado_fecha). Si ya se había marcado
  // y alguien vuelve a mandar 'revision_terminada' (p. ej. re-guardar el mismo formulario), no se
  // sobrescribe -- sigue reflejando cuándo se terminó la revisión la primera vez.
  if(nuevo.estado_revision_tecnica === 'revision_terminada' && anterior.estado_revision_tecnica !== 'revision_terminada' && !anterior.revision_tecnica_terminada_en){
    nuevo.revision_tecnica_terminada_en = new Date().toISOString().replace('T',' ').slice(0,19);
  } else {
    nuevo.revision_tecnica_terminada_en = anterior.revision_tecnica_terminada_en;
  }
  // Si la revisión deja de estar en 'revision_terminada' (se reabre), el sello se limpia -- ya no es
  // cierto que "terminó" en ese momento; si se vuelve a marcar terminada después, se vuelve a sellar.
  if(anterior.estado_revision_tecnica === 'revision_terminada' && nuevo.estado_revision_tecnica !== 'revision_terminada'){
    nuevo.revision_tecnica_terminada_en = null;
  }

  // Punto 8: "carga de inventario condicional" -- se sella sola la primera vez que se marca (mismo
  // patrón que excel_capturado_fecha), y a partir de aquí se normaliza a booleano real.
  nuevo.autosurtido_inventario_cargado = (nuevo.autosurtido_inventario_cargado===1||nuevo.autosurtido_inventario_cargado===true||nuevo.autosurtido_inventario_cargado==='1') ? 1 : 0;
  if(nuevo.autosurtido_inventario_cargado && !anterior.autosurtido_inventario_cargado && !nuevo.autosurtido_inventario_cargado_en){
    nuevo.autosurtido_inventario_cargado_en = new Date().toISOString().slice(0,10);
  }
  // Punto 8: mientras el expediente sea autosurtido y ya haya reingresado, no puede pasar a Vanessa
  // (estado_expediente no puede salir de su valor por defecto) sin la carga de inventario condicional.
  // Antes del reingreso no aplica -- el expediente ni siquiera debería estar en captura todavía.
  if(nuevo.tipo_reparacion === 'AUTO_SURTIDO' && anterior.autosurtido_reingreso_en
      && !nuevo.autosurtido_inventario_cargado
      && req.body.estado_expediente !== undefined && req.body.estado_expediente
      && req.body.estado_expediente !== anterior.estado_expediente){
    return res.status(400).json({ error:'Este expediente es autosurtido y ya reingresó: falta la carga de inventario condicional (Alejandra) antes de poder pasarlo a captura.' });
  }

  // Propuesta Orlando/Vanessa: "quién registra la fecha de entrega del borrador a captura" — Roberto
  // confirmó que gana la primera vez que se registra, sin importar quién la mandó. Si ya tenía valor,
  // se ignora cualquier intento posterior de sobrescribirla (no error: transición sin fricción).
  if(anterior.fecha_borrador_captura){
    nuevo.fecha_borrador_captura = anterior.fecha_borrador_captura;
  }
  // Al marcar por primera vez Excel capturado / fotos completas / enviado al propietario, se sella la
  // fecha automáticamente si no se mandó una explícita — así ninguno de los dos tiene que capturarla aparte.
  const hoyISO = new Date().toISOString().slice(0,10);
  if(nuevo.excel_capturado && !anterior.excel_capturado && !nuevo.excel_capturado_fecha) nuevo.excel_capturado_fecha = hoyISO;
  if(nuevo.fotos_completas && !anterior.fotos_completas && !nuevo.fotos_completas_fecha) nuevo.fotos_completas_fecha = hoyISO;
  if(nuevo.enviado_propietario && !anterior.enviado_propietario && !nuevo.enviado_propietario_fecha) nuevo.enviado_propietario_fecha = hoyISO;
  // Roberto (28-ago-2026): sella sola la primera vez que el expediente queda listo para valuar, para
  // poder medir después cuánto tardó él mismo en capturarlo y enviarlo a evaluación (valuacion_fecha_envio).
  if(nuevo.estado_expediente === 'listo_para_valuacion' && anterior.estado_expediente !== 'listo_para_valuacion' && !nuevo.expediente_listo_fecha) nuevo.expediente_listo_fecha = hoyISO;
  nuevo.excel_capturado = nuevo.excel_capturado ? 1 : 0;
  nuevo.fotos_completas = nuevo.fotos_completas ? 1 : 0;
  nuevo.enviado_propietario = nuevo.enviado_propietario ? 1 : 0;

  // F-17/F-21 del documento maestro: una excepción o condición fuera de lo normal debe traer motivo,
  // igual que Daniela exige motivo de cancelación en pedidos. Mismo criterio aquí para admisión y riesgo.
  if(['condicionado','no_admitido'].includes(nuevo.estado_admision) && !(nuevo.motivo_admision && String(nuevo.motivo_admision).trim())){
    return res.status(400).json({ error:'Indica el motivo cuando la admisión queda condicionada o no admitida.' });
  }
  const riesgoActivo = nuevo.riesgo_seguridad===1 || nuevo.riesgo_seguridad===true || nuevo.riesgo_seguridad==='1';
  if(riesgoActivo && !(nuevo.riesgo_seguridad_motivo && String(nuevo.riesgo_seguridad_motivo).trim())){
    return res.status(400).json({ error:'Indica el motivo técnico cuando se marca riesgo de seguridad.' });
  }
  nuevo.riesgo_seguridad = riesgoActivo ? 1 : (nuevo.riesgo_seguridad ? 1 : 0);
  nuevo.llaves_entregadas = (nuevo.llaves_entregadas===1||nuevo.llaves_entregadas===true||nuevo.llaves_entregadas==='1') ? 1 : (nuevo.llaves_entregadas ? 1 : 0);
  nuevo.es_particular = (nuevo.es_particular===1||nuevo.es_particular===true||nuevo.es_particular==='1') ? 1 : (nuevo.es_particular ? 1 : 0);
  // tipo_reparacion tiene CHECK(NULL o uno de los 6 valores) -- '' (Sin definir) se normaliza a NULL.
  if(nuevo.tipo_reparacion === '') nuevo.tipo_reparacion = null;
  // deducible_aplica: tri-estado (NULL=sin definir, 1=sí aplica, 0=no aplica) -- normalizar lo que llegue del select.
  if(nuevo.deducible_aplica === ''){
    nuevo.deducible_aplica = null;
  } else if(nuevo.deducible_aplica !== null && nuevo.deducible_aplica !== undefined){
    nuevo.deducible_aplica = (nuevo.deducible_aplica===1||nuevo.deducible_aplica===true||nuevo.deducible_aplica==='1') ? 1 : 0;
  }

  // Propuesta de Orlando (sección 3.1): si el vehículo tiene daño de suspensión, se exige el dado de
  // seguridad como cuarto requisito antes de aparecer disponible para su revisión.
  nuevo.requiere_dado_seguridad = (nuevo.requiere_dado_seguridad===1||nuevo.requiere_dado_seguridad===true||nuevo.requiere_dado_seguridad==='1') ? 1 : (nuevo.requiere_dado_seguridad ? 1 : 0);
  nuevo.dado_seguridad_colocado = (nuevo.dado_seguridad_colocado===1||nuevo.dado_seguridad_colocado===true||nuevo.dado_seguridad_colocado==='1') ? 1 : (nuevo.dado_seguridad_colocado ? 1 : 0);

  // Flujo de reparación (31-ago-2026), punto 6 autorizado por Roberto: "los de GNP que se quedan en piso
  // siempre tienen una fecha de entrega establecida por el supervisor... que se debe cumplir sí o sí."
  // Una vez marcado entrega_compromiso_gnp, la fecha de entrega queda bloqueada para todos salvo admin/jefe.
  nuevo.entrega_compromiso_gnp = (nuevo.entrega_compromiso_gnp===1||nuevo.entrega_compromiso_gnp===true||nuevo.entrega_compromiso_gnp==='1') ? 1 : (nuevo.entrega_compromiso_gnp ? 1 : 0);
  if(nuevo.entrega_compromiso_gnp === 1 && anterior.entrega_compromiso_gnp !== 1){
    nuevo.entrega_compromiso_establecido_en = new Date().toISOString();
  } else {
    nuevo.entrega_compromiso_establecido_en = anterior.entrega_compromiso_establecido_en;
  }
  // Fecha de entrega (Roberto, 5-nov-2026): la captura Beto (principal), Alejandra o Daniela; una vez
  // capturada, CAMBIARLA solo pueden Daniela o Roberto (admin/jefe), con el motivo en la auditoría.
  if(req.body.fecha_entrega_prevista !== undefined
      && String(req.body.fecha_entrega_prevista || '') !== String(anterior.fecha_entrega_prevista || '')){
    const rol = req.session.user.rol;
    const esCambio = !!(anterior.fecha_entrega_prevista && String(anterior.fecha_entrega_prevista).trim());
    const pueden = esCambio ? ['operativo','admin','jefe'] : ['beto','atencion_cliente','operativo','orlando','vanessa','admin','jefe'];
    if(!pueden.includes(rol)){
      return res.status(403).json({ error: esCambio
        ? 'La fecha de entrega ya está capturada; solo Daniela o Roberto pueden cambiarla.'
        : 'No tienes permiso para capturar la fecha de entrega.' });
    }
    if(esCambio) req._cambioFechaEntrega = { anterior: anterior.fecha_entrega_prevista, nueva: req.body.fecha_entrega_prevista || '(sin fecha)',
      motivo: req.body.motivo_cambio_fecha ? String(req.body.motivo_cambio_fecha).slice(0,300) : '' };
  }
  if(anterior.entrega_compromiso_gnp === 1 && req.body.fecha_entrega_prevista !== undefined
      && String(req.body.fecha_entrega_prevista) !== String(anterior.fecha_entrega_prevista || '')
      && (!['admin','jefe'].includes(req.session.user.rol) || req.session.user.supervisa)){ // 3-dic-2026: no la supervisora
    return res.status(403).json({ error:'Esta fecha de entrega es un compromiso obligatorio de GNP establecido por el supervisor; solo Roberto puede moverla.' });
  }
  // 9-nov-2026 (Roberto): "no puede tener fecha de entrega si no está en piso". Capturarla a una unidad que
  // circula se rechaza; si la unidad pasa a Tránsito (o ya estaba así con una fecha vieja), la fecha se quita.
  if(esUbicacionTransito(nuevo.ubicacion) && nuevo.fecha_entrega_prevista && String(nuevo.fecha_entrega_prevista).trim() && !nuevo.fecha_entrega_real){
    if(req.body.fecha_entrega_prevista !== undefined && String(req.body.fecha_entrega_prevista || '') !== String(anterior.fecha_entrega_prevista || '')){
      return res.status(400).json({ error:'La unidad está circulando: no puede tener fecha de entrega hasta que entre a piso.' });
    }
    nuevo.fecha_entrega_prevista = null;
  }

  // Documento Maestro / Fase C, tabla 9: "criterio de salida: expediente digital validado y listo para
  // valuación." No se puede marcar listo si hay documentos faltantes o ilegibles pendientes (misma lógica
  // que el cierre condicionado de Daniela: el sistema bloquea, no solo advierte).
  // 7-nov-2026: igual que valuación/autorización, estas dos reglas se revisan cuando el expediente PASA a "listo
  // para valuación", no en cada cambio posterior (un dato viejo incompleto bloqueaba, p. ej., registrar el envío).
  const pasaAListo = nuevo.estado_expediente === 'listo_para_valuacion' && anterior.estado_expediente !== 'listo_para_valuacion';
  if(pasaAListo){
    const pendientes = db.prepare(`SELECT tipo_documento FROM documentos_expediente WHERE siniestro_id = ? AND estado IN ('faltante','no_legible')`).all(req.params.id);
    if(pendientes.length){
      return res.status(400).json({ error:'No se puede marcar el expediente como listo para valuación: hay documentos faltantes o no legibles.',
        detalle: pendientes.map(p=>p.tipo_documento) });
    }
  }
  // Punto 10 del documento de Orlando (2-sep-2026): la condición para que el expediente pase de
  // Orlando/Vanessa a Roberto (valuación) exige los 3 checks completos -- fotos de revisión entregadas,
  // expediente digital armado y envío del expediente al propietario -- no solo la bandera manual.
  if(pasaAListo){
    const faltan = [];
    if(!anterior.fotos_completas) faltan.push('Fotos/carpeta completas');
    if(!anterior.enviado_propietario) faltan.push('Enviado al propietario');
    if(faltan.length){
      return res.status(400).json({ error:'No se puede marcar el expediente como listo para valuación: falta completar captura y envío.',
        detalle: faltan });
    }
  }

  // Documento Maestro / Fase D, tabla 10: "criterio de salida: valuación enviada y resolución registrada."
  const ESTADOS_VALUACION_CON_ENVIO = ['enviada','observada','ajustada','autorizada_parcial','autorizada_total','rechazada'];
  // Inicio de Alejandra (5-nov-2026): estas dos reglas solo se exigen cuando el PATCH toca esa parte del
  // expediente. Antes se revisaban en CUALQUIER cambio, así que un dato viejo incompleto de valuación o
  // autorización bloqueaba acciones ajenas (p. ej. Alejandra agendando una cita o recibiendo la unidad)
  // con un mensaje que ella no puede resolver.
  const tocaCampos = (...cs) => cs.some(c => req.body[c] !== undefined && String(req.body[c] ?? '') !== String(anterior[c] ?? ''));
  if(tocaCampos('estado_valuacion','valuacion_fecha_envio') && ESTADOS_VALUACION_CON_ENVIO.includes(nuevo.estado_valuacion) && !(nuevo.valuacion_fecha_envio && String(nuevo.valuacion_fecha_envio).trim())){
    return res.status(400).json({ error:'Indica la fecha de envío de la valuación antes de marcarla en este estado.' });
  }
  // Fotos obligatorias por etapa (4-nov-2026, Roberto): no se puede salir de mecánica, hojalatería,
  // preparación, pintura o armado sin al menos una foto de esa etapa, ni marcar Terminado sin foto de la
  // unidad terminada. La pantalla abre la ventana para subirlas y vuelve a intentar sola (public/fotos.js).
  if(nuevo.estado_produccion !== anterior.estado_produccion){
    const faltan = require('../fotos').fotosFaltantesCambioEtapa(db, anterior.id, anterior.estado_produccion, nuevo.estado_produccion);
    if(faltan) return res.status(409).json({ error: faltan.mensaje, codigo:'FOTOS_REQUERIDAS', etapa: faltan.etapa, etiqueta: faltan.etiqueta });
  }

  // 10-nov-2026 (Roberto): al marcar "Detenido" se indica POR QUÉ; el sistema le avisa a quien le toca destrabarla
  // (server/detenidas.js). Al regresarla a una etapa de trabajo, el motivo se limpia (queda en la auditoría).
  {
    const { MOTIVOS } = require('../detenidas');
    const motivo = req.body.detenido_motivo;
    const nota = String(req.body.detenido_nota || '').trim().slice(0, 200) || null;
    const entra = nuevo.estado_produccion === 'detenido' && anterior.estado_produccion !== 'detenido';
    const sigue = nuevo.estado_produccion === 'detenido' && anterior.estado_produccion === 'detenido';
    if(entra || (sigue && motivo !== undefined)){
      if(!MOTIVOS[motivo]) return res.status(400).json({ error:'Indica por qué está detenida la unidad.' });
      if(motivo === 'otro' && !nota) return res.status(400).json({ error:'Escribe brevemente por qué está detenida.' });
      req._detenido = { motivo, nota, nueva: entra };
    } else if(anterior.estado_produccion === 'detenido' && nuevo.estado_produccion !== 'detenido'){
      req._detenidoFin = true;
    }
  }

  // 29-dic-2026: tampoco por aquí se registra la entrega con el deducible sin confirmar.
  if(String(nuevo.fecha_entrega_real || '').trim() && !String(anterior.fecha_entrega_real || '').trim()){
    const DE = require('../deducibleEntrega');
    if(DE.falta({ ...anterior, ...nuevo, fecha_entrega_real: null })) return res.status(400).json({ error: DE.TEXTO });
  }

  // Tabla 11: "criterio de salida: alcance autorizado y restricciones conocidas." Autorizada/parcial exige
  // quién autorizó y cuándo respondió (mismos datos que pide la tabla: "fecha envío/respuesta, autorizador").
  if(tocaCampos('estado_autorizacion','autorizacion_fecha_respuesta','autorizador') && ['autorizada','parcial'].includes(nuevo.estado_autorizacion)){
    if(!(nuevo.autorizacion_fecha_respuesta && String(nuevo.autorizacion_fecha_respuesta).trim())){
      return res.status(400).json({ error:'Indica la fecha de respuesta de la autorización.' });
    }
    if(!(nuevo.autorizador && String(nuevo.autorizador).trim())){
      return res.status(400).json({ error:'Indica quién autorizó (ajustador/plataforma/propietario).' });
    }
  }

  // Documento Maestro / Fase F, tabla 16: "criterio de salida: checklist completo, defectos cerrados y
  // liberación registrada." No se puede liberar calidad con rubros rechazados pendientes.
  if(nuevo.estado_calidad === 'liberado'){
    const rechazados = db.prepare(`SELECT dimension FROM checklist_calidad WHERE siniestro_id = ? AND resultado = 'rechazado'`).all(req.params.id);
    if(rechazados.length){
      return res.status(400).json({ error:'No se puede liberar calidad: hay rubros del checklist rechazados sin corregir.',
        detalle: rechazados.map(r=>r.dimension) });
    }
  }
  // Finiquito firmado exige que la unidad ya se haya entregado.
  if(nuevo.finiquito_estado === 'firmado' && !nuevo.fecha_entrega_real){
    return res.status(400).json({ error:'No se puede firmar el finiquito antes de registrar la entrega de la unidad.' });
  }
  // Tabla 19: "cualquier incidencia convertida en tarea." Una inconformidad en el finiquito genera
  // automáticamente una tarea de seguimiento para Alejandra (mismo patrón que el resto de automatizaciones).
  const nuevaInconformidad = nuevo.finiquito_estado === 'inconformidad_abierta' && anterior.finiquito_estado !== 'inconformidad_abierta';

  // Propuesta: "unidades por avisar autorización" (panorama de Alejandra) — mismo patrón que
  // refacciones_completas: cuando la autorización se resuelve, se crea una tarea de aviso al cliente.
  const autorizacionReciénResuelta = ['autorizada','parcial'].includes(nuevo.estado_autorizacion) && !['autorizada','parcial'].includes(anterior.estado_autorizacion);

  // Depuración SC Control (31-ago-2026, autorizado por Roberto): si este PATCH general es el que marca
  // estatus_general='Cerrado' (en vez de pasar por /cerrar), aplica el mismo efecto -- sale de inmediato
  // de las bandejas operativas reutilizando `archivado`, igual que el endpoint dedicado. No lo desarchiva
  // si ya lo estaba (nunca revierte un archivado_en existente).
  if(nuevo.estatus_general === 'Cerrado' && anterior.estatus_general !== 'Cerrado' && !anterior.archivado){
    nuevo.archivado = 1;
    nuevo.archivado_en = new Date().toISOString().replace('T',' ').slice(0,19);
  }

  // Documento Maestro / Fase D: recalcular la ruta de refacciones cada vez que cambie la aseguradora
  // o el número de piezas autorizadas a cambio (regla GNP 1-3 = autosurtido obligatorio).
  const ruta = calcularRutaAseguradora(nuevo.aseguradora, nuevo.piezas_autorizadas_cambio);
  // 4-nov-2026: una unidad GNP marcada directamente como "Autosurtido GNP" (actualización masiva, sin
  // capturar el número de piezas) conserva su ruta en vez de regresar a "pendiente de confirmar".
  // 7-nov-2026 (Roberto): cualquier aseguradora puede SOLICITAR autosurtido para agilizar una entrega (solo
  // GNP con 1 a 3 piezas lo tiene como regla fija). Una unidad marcada como autosurtido lo conserva mientras
  // no cambien la aseguradora ni el número de piezas a cambio (que es lo que decide la regla automática).
  const cambioBaseRuta = nuevo.aseguradora !== anterior.aseguradora
    || String(nuevo.piezas_autorizadas_cambio ?? '') !== String(anterior.piezas_autorizadas_cambio ?? '');
  const conservarAutosurtido = anterior.aseguradora_ruta_refacciones === 'autosurtido' && ruta.ruta !== 'autosurtido'
    && (!cambioBaseRuta || (ruta.ruta === 'pendiente_confirmar' && nuevo.aseguradora === 'GNP'));
  nuevo.aseguradora_ruta_refacciones = conservarAutosurtido ? 'autosurtido' : ruta.ruta;
  nuevo.aseguradora_regla_aplicada = conservarAutosurtido ? anterior.aseguradora_regla_aplicada : ruta.regla;

  db.prepare(`UPDATE siniestros SET numero=?,aseguradora=?,vehiculo=?,anio_modelo=?,placas=?,vin=?,fecha_ingreso=?,ubicacion=?,responsable=?,estatus_general=?,notas=?,completo=?,
      cliente_nombre=?,cliente_telefono=?,cliente_correo=?,cliente_notas=?,orden_admision=?,canal_origen=?,etapa_actual=?,prioridad=?,
      requiere_refacciones=?,deducible=?,forma_pago=?,fecha_entrega_prevista=?,fecha_entrega_real=?,postventa_programada=?,postventa_completada=?,
      estado_valuacion=?,estado_produccion=?,estado_calidad=?,ingreso_tipo=?,ingreso_seguro=?,piezas_autorizadas_cambio=?,entrega_compromiso_gnp=?,entrega_compromiso_establecido_en=?,
      aseguradora_ruta_refacciones=?,aseguradora_regla_aplicada=?,
      cita_fecha=?,grua_operador=?,grua_hora=?,fecha_admision=?,kilometraje=?,combustible_nivel=?,llaves_entregadas=?,pertenencias=?,
      estado_admision=?,motivo_admision=?,estado_revision_tecnica=?,riesgo_seguridad=?,riesgo_seguridad_motivo=?,estado_evidencia=?,
      requiere_dado_seguridad=?,dado_seguridad_colocado=?,grupo_whatsapp_creado=?,es_particular=?,tipo_reparacion=?,deducible_aplica=?,
      estado_expediente=?,sistema_valuacion=?,expediente_folio=?,expediente_listo_fecha=?,
      valuacion_folio=?,valuacion_version=?,valuacion_importe=?,valuacion_fecha_envio=?,valuacion_fecha_respuesta=?,valuacion_observaciones=?,
      estado_autorizacion=?,autorizacion_fecha_envio=?,autorizacion_fecha_respuesta=?,autorizador=?,autorizacion_importe=?,autorizacion_restricciones=?,
      entrega_receptor=?,entrega_identificacion=?,entrega_kilometraje=?,entrega_combustible=?,entrega_llaves_entregadas=?,entrega_observacion=?,estado_entrega=?,
      finiquito_estado=?,finiquito_fecha=?,finiquito_observacion=?,encuesta_estado=?,encuesta_calificacion=?,encuesta_comentarios=?,postventa_resultado=?,deducible_pagado_confirmado_en=?,entrega_encuesta_gnp_solicitada=?,
      fecha_borrador_captura=?,excel_capturado=?,excel_capturado_fecha=?,fotos_completas=?,fotos_completas_fecha=?,enviado_propietario=?,enviado_propietario_fecha=?,
      revision_tecnica_terminada_en=?,autosurtido_cotizado_en=?,autosurtido_reingreso_en=?,autosurtido_inventario_cargado=?,autosurtido_inventario_cargado_en=?,
      archivado=?,archivado_en=?,
      actualizado_en=datetime('now') WHERE id=?`)
    .run(nuevo.numero, nuevo.aseguradora, nuevo.vehiculo, nuevo.anio_modelo, nuevo.placas, nuevo.vin, nuevo.fecha_ingreso, nuevo.ubicacion, nuevo.responsable, nuevo.estatus_general, nuevo.notas, nuevo.completo,
      nuevo.cliente_nombre, nuevo.cliente_telefono, nuevo.cliente_correo, nuevo.cliente_notas, nuevo.orden_admision, nuevo.canal_origen, nuevo.etapa_actual, nuevo.prioridad,
      nuevo.requiere_refacciones, nuevo.deducible, nuevo.forma_pago, nuevo.fecha_entrega_prevista, nuevo.fecha_entrega_real, nuevo.postventa_programada, nuevo.postventa_completada,
      nuevo.estado_valuacion, nuevo.estado_produccion, nuevo.estado_calidad, nuevo.ingreso_tipo, nuevo.ingreso_seguro, nuevo.piezas_autorizadas_cambio, nuevo.entrega_compromiso_gnp, nuevo.entrega_compromiso_establecido_en,
      nuevo.aseguradora_ruta_refacciones, nuevo.aseguradora_regla_aplicada,
      nuevo.cita_fecha, nuevo.grua_operador, nuevo.grua_hora, nuevo.fecha_admision, nuevo.kilometraje, nuevo.combustible_nivel, nuevo.llaves_entregadas, nuevo.pertenencias,
      nuevo.estado_admision, nuevo.motivo_admision, nuevo.estado_revision_tecnica, nuevo.riesgo_seguridad, nuevo.riesgo_seguridad_motivo, nuevo.estado_evidencia,
      nuevo.requiere_dado_seguridad, nuevo.dado_seguridad_colocado, nuevo.grupo_whatsapp_creado, nuevo.es_particular, nuevo.tipo_reparacion, nuevo.deducible_aplica,
      nuevo.estado_expediente, nuevo.sistema_valuacion, nuevo.expediente_folio, nuevo.expediente_listo_fecha,
      nuevo.valuacion_folio, nuevo.valuacion_version, nuevo.valuacion_importe, nuevo.valuacion_fecha_envio, nuevo.valuacion_fecha_respuesta, nuevo.valuacion_observaciones,
      nuevo.estado_autorizacion, nuevo.autorizacion_fecha_envio, nuevo.autorizacion_fecha_respuesta, nuevo.autorizador, nuevo.autorizacion_importe, nuevo.autorizacion_restricciones,
      nuevo.entrega_receptor, nuevo.entrega_identificacion, nuevo.entrega_kilometraje, nuevo.entrega_combustible, nuevo.entrega_llaves_entregadas, nuevo.entrega_observacion, nuevo.estado_entrega,
      nuevo.finiquito_estado, nuevo.finiquito_fecha, nuevo.finiquito_observacion, nuevo.encuesta_estado, nuevo.encuesta_calificacion, nuevo.encuesta_comentarios, nuevo.postventa_resultado, nuevo.deducible_pagado_confirmado_en, (nuevo.entrega_encuesta_gnp_solicitada===undefined||nuevo.entrega_encuesta_gnp_solicitada===null||nuevo.entrega_encuesta_gnp_solicitada==='')?null:(nuevo.entrega_encuesta_gnp_solicitada?1:0),
      nuevo.fecha_borrador_captura, nuevo.excel_capturado, nuevo.excel_capturado_fecha, nuevo.fotos_completas, nuevo.fotos_completas_fecha, nuevo.enviado_propietario, nuevo.enviado_propietario_fecha,
      nuevo.revision_tecnica_terminada_en, nuevo.autosurtido_cotizado_en, nuevo.autosurtido_reingreso_en, nuevo.autosurtido_inventario_cargado, nuevo.autosurtido_inventario_cargado_en,
      nuevo.archivado, nuevo.archivado_en,
      req.params.id);
  auditarCambios(db, { entidad_tipo:'siniestro', entidad_id:req.params.id, anterior, nuevo, usuario:req.session.user });
  // 12-nov-2026 (personal de patio): al pasar Beto la unidad a otra etapa queda confirmado el "Terminé" del técnico.
  try{ require('../patio').alCambiarEtapa(db, anterior, nuevo); }catch(e){ console.error('[patio] alCambiarEtapa', e.message); }
  if(req._detenido){
    const d = req._detenido;
    db.prepare(`UPDATE siniestros SET detenido_motivo = ?, detenido_nota = ?, detenido_desde = CASE WHEN ? = 1 OR detenido_desde IS NULL THEN datetime('now') ELSE detenido_desde END WHERE id = ?`)
      .run(d.motivo, d.nota, d.nueva ? 1 : 0, anterior.id);
    registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:anterior.id, accion:'detenida', campo:'detenido_motivo',
      valor_anterior: anterior.detenido_motivo || null, valor_nuevo: d.motivo + (d.nota ? ' — ' + d.nota : ''), usuario:req.session.user });
  }
  if(req._detenidoFin){
    registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:anterior.id, accion:'detenida_resuelta', campo:'detenido_motivo',
      valor_anterior: anterior.detenido_motivo || null, valor_nuevo: nuevo.estado_produccion || null, usuario:req.session.user });
    db.prepare(`UPDATE siniestros SET detenido_motivo = NULL, detenido_nota = NULL, detenido_desde = NULL WHERE id = ?`).run(anterior.id);
  }
  if(req._cambioFechaEntrega){
    const c = req._cambioFechaEntrega;
    registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:anterior.id, accion:'cambio_fecha_entrega', campo:'motivo',
      valor_anterior: c.anterior, valor_nuevo: `${c.nueva}${c.motivo ? ' — Motivo: ' + c.motivo : ''}`, usuario:req.session.user });
  }
  whatsappFaseA.procesarTransicionSiniestro(db, { anterior, nuevo }); // solo registro interno, no envía nada

  // Reactivación simplificada (28-sep-2026, autorizado por Roberto): "un movimiento dentro de SC Control
  // debe alimentar automáticamente a quien sigue". Beto entra a hojalatería/pintura, o calidad se libera
  // -> marca el hito de comunicación correspondiente como listo para avisar al cliente (sin que Beto/
  // Orlando tengan que hacer nada adicional, y sin pisar nada que Alejandra ya haya tocado a mano).
  if(nuevo.estado_produccion === 'en_laminado' && anterior.estado_produccion !== 'en_laminado'){
    marcarHitoGeneradoAutomatico(db, req.params.id, 'hojalateria');
  }
  if(nuevo.estado_produccion === 'pintura' && anterior.estado_produccion !== 'pintura'){
    marcarHitoGeneradoAutomatico(db, req.params.id, 'pintura');
  }
  if(nuevo.estado_calidad === 'liberado' && anterior.estado_calidad !== 'liberado'){
    marcarHitoGeneradoAutomatico(db, req.params.id, 'listo_entrega');
  }
  if(nuevaInconformidad){
    db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
      VALUES (?,?,?,?,'pendiente','automatica','inconformidad_finiquito',?)`)
      .run(req.params.id, 'seguimiento', 'Dar seguimiento a la inconformidad registrada en el finiquito.', new Date().toISOString().slice(0,10), req.session.user.id);
  }
  if(autorizacionReciénResuelta){
    const yaExiste = db.prepare(`SELECT id FROM tareas WHERE siniestro_id=? AND disparador='autorizacion_resuelta' AND estado IN ('pendiente','en_proceso')`).get(req.params.id);
    if(!yaExiste){
      db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
        VALUES (?,?,?,?,'pendiente','automatica','autorizacion_resuelta',?)`)
        .run(req.params.id, 'mensaje', 'Autorización resuelta: avisar al cliente y explicar el siguiente paso.', new Date().toISOString().slice(0,10), req.session.user.id);
    }
  }

  // Modificación 7 (Modificaciones_Tablero_SC_Control.docx): hoy Beto se entera del expediente autorizado
  // hasta que le imprimen y dejan la OT físicamente, sin contexto previo. En cuanto la autorización se
  // resuelve (equivalente digital a "Roberto lo libera"), se le avisa de una vez en el sistema -- no
  // depende de que alguien le entregue el papel.
  if(autorizacionReciénResuelta){
    const yaExisteAvisoBeto = db.prepare(`SELECT id FROM tareas WHERE siniestro_id=? AND disparador='ot_lista_beto' AND estado IN ('pendiente','en_proceso')`).get(req.params.id);
    if(!yaExisteAvisoBeto){
      db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
        VALUES (?,?,?,?,'pendiente','automatica','ot_lista_beto',?)`)
        .run(req.params.id, 'aviso', 'Expediente autorizado: ya puedes revisar la orden de trabajo y proveedores asignados, aunque todavía no llegue la hoja impresa.', new Date().toISOString().slice(0,10), req.session.user.id);
    }
  }

  // Propuesta de Orlando (sección 3.1): si este PATCH tocó algún requisito de admisión (llaves, dado de
  // seguridad, tipo de ingreso, fecha de admisión), reevalúa si el vehículo ya queda disponible para su
  // revisión. verificarDisponibleParaRevision es idempotente: si ya estaba sellado, no hace nada.
  const camposAdmisionTocados = ['llaves_entregadas','requiere_dado_seguridad','dado_seguridad_colocado','ingreso_tipo','fecha_admision'].some(c => req.body[c] !== undefined);
  if(camposAdmisionTocados){
    verificarDisponibleParaRevision(db, req.params.id, req.session.user);
  }

  // Propuesta de Orlando (sección 3.3): al cerrar su parte (Excel + orden de admisión + fotos listos =
  // estado_revision_tecnica='revision_terminada'), se sella la hora de cierre una sola vez y se avisa a
  // Roberto con una tarea visible en el expediente -- sin esperar a que Vanessa termine el expediente
  // digital, que sigue siendo el criterio real para la bandeja de valuación (no se toca esa compuerta).
  if(nuevo.estado_revision_tecnica === 'revision_terminada' && anterior.estado_revision_tecnica !== 'revision_terminada'){
    db.prepare("UPDATE siniestros SET fecha_hora_revision_concluida=datetime('now') WHERE id=? AND fecha_hora_revision_concluida IS NULL").run(req.params.id);
    const yaExisteAviso = db.prepare(`SELECT id FROM tareas WHERE siniestro_id=? AND disparador='revision_lista_para_evaluar'`).get(req.params.id);
    if(!yaExisteAviso){
      db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
        VALUES (?,?,?,?,'pendiente','automatica','revision_lista_para_evaluar',?)`)
        .run(req.params.id, 'mensaje', 'Orlando cerró su revisión: Excel, orden de admisión y fotos listos para evaluar.', new Date().toISOString().slice(0,10), req.session.user.id);
    }
  }

  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id));
});

// Proceso_Completo_Servicio_Cristian.docx (secciones 8-9): dos avisos propios de Roberto que hoy manda
// por correo y que quiere ver reflejados en el tablero, cada uno disparando tareas automáticas a quien
// corresponde -- mismo patrón que 'ot_lista_beto' / 'autorizacion_resuelta' (tareas visibles en la
// bitácora del expediente, no una bandeja personal). Ambas exclusivas de admin/jefe (el propietario).

// Sección 8: "ya está todo autorizado pero seguimos esperando que Impart asigne proveedor" -- avisa a
// Alejandra (para que informe al cliente que va en tiempo, aunque falte proveedor) y a Daniela (para
// que lo tenga en su radar de seguimiento).
// 5-dic-2026. Orlando: en EXPRÉS o AUTOSURTIDO, "detener el contador de tiempo si es que no envío el expediente ... ya que
// ese tipo de reparaciones se valúan a su ingreso. Así mismo también tener la libertad de poder continuar con el proceso
// de envío de expediente a valuar si es que existe algún tema de posible daño menor al deducible u obligar al cliente a
// que pague su deducible". Roberto: "sí". valor=true lo saca de "Captura y envío"; valor=false lo regresa (para enviarlo).
router.post('/:id/valua-al-ingreso', requireAuth, requireRole('orlando','vanessa','admin','jefe'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  const valor = !!(req.body && req.body.valor);
  if(valor && !['EXPRES','AUTO_SURTIDO'].includes(s.tipo_reparacion)) return res.status(400).json({ error:'Solo aplica a reparaciones exprés o autosurtido.' });
  if(valor && Number(s.enviado_propietario)) return res.status(400).json({ error:'Esta unidad ya se le envió a Roberto.' });
  const nuevo = valor ? new Date().toISOString() : null;
  db.prepare(`UPDATE siniestros SET valua_al_ingreso_en = ?, actualizado_en = datetime('now') WHERE id = ?`).run(nuevo, s.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion: valor ? 'se_valua_al_ingreso' : 'enviar_a_valuar', campo:'valua_al_ingreso_en', valor_anterior:s.valua_al_ingreso_en, valor_nuevo:nuevo, usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});

router.patch('/:id/avisar-proveedores-pendientes', requireAuth, requireRole('admin','jefe','orlando'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  // 3-dic-2026: Roberto, y Orlando en Zurich/ANA (las valúa él). La supervisora no.
  if(!require('../valuaOrlando').puedeComoValuador(req.session.user, s.aseguradora, s.sistema_valuacion)) return res.status(403).json({ error: req.session.user.rol === 'orlando' ? 'Solo en Zurich y ANA por BDEO lo haces tú; las demás las arranca Roberto.' : 'Esto solo lo hace Roberto.' });
  if(!['autorizada','parcial'].includes(s.estado_autorizacion)){
    return res.status(400).json({ error:'La valuación debe estar autorizada (total o parcial) antes de avisar que faltan proveedores.' });
  }
  if(s.proveedores_aviso_pendiente_en){
    return res.status(400).json({ error:'Ya se avisó de proveedores pendientes el ' + s.proveedores_aviso_pendiente_en.slice(0,16).replace('T',' ') + '.' });
  }
  const ahora = new Date().toISOString();
  db.prepare(`UPDATE siniestros SET proveedores_aviso_pendiente_en=? WHERE id=?`).run(ahora, req.params.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:req.params.id, accion:'aviso_proveedores_pendientes', usuario:req.session.user });
  db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
    VALUES (?,?,?,?,'pendiente','automatica','proveedores_pendientes_aviso',?)`)
    .run(req.params.id, 'mensaje', 'Valuación ya autorizada, todavía en espera de que se asignen proveedores. Alejandra: informar al cliente que va en tiempo. Daniela: dar seguimiento en Impart hasta que queden asignados.', ahora.slice(0,10), req.session.user.id);
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id));
});

// Sección 9: el "suelta" del expediente completo (ya autorizado y con proveedor) -- reemplaza el
// correo que hoy manda Roberto a todo el equipo. Avisa a Alejandra (informar al cliente que ya se
// puede programar) y a Daniela (seguimiento del pedido en Impart).
router.patch('/:id/enviar-expediente-completo', requireAuth, requireRole('admin','jefe','orlando'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  // 3-dic-2026: Roberto, y Orlando en Zurich/ANA (las valúa él). La supervisora no.
  if(!require('../valuaOrlando').puedeComoValuador(req.session.user, s.aseguradora, s.sistema_valuacion)) return res.status(403).json({ error: req.session.user.rol === 'orlando' ? 'Solo en Zurich y ANA por BDEO lo haces tú; las demás las arranca Roberto.' : 'Esto solo lo hace Roberto.' });
  if(!['autorizada','parcial'].includes(s.estado_autorizacion)){
    return res.status(400).json({ error:'La valuación debe estar autorizada (total o parcial) antes de enviar el expediente completo.' });
  }
  if(s.expediente_completo_enviado_en){
    return res.status(400).json({ error:'El expediente completo ya se envió el ' + s.expediente_completo_enviado_en.slice(0,16).replace('T',' ') + '.' });
  }
  const ahora = new Date().toISOString();
  db.prepare(`UPDATE siniestros SET expediente_completo_enviado_en=? WHERE id=?`).run(ahora, req.params.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:req.params.id, accion:'expediente_completo_enviado', usuario:req.session.user });
  db.prepare(`INSERT INTO tareas (siniestro_id,tipo,descripcion,fecha_limite,estado,origen,disparador,creado_por)
    VALUES (?,?,?,?,'pendiente','automatica','expediente_completo_enviado',?)`)
    .run(req.params.id, 'mensaje', 'Expediente completo: evaluación autorizada, orden de trabajo y proveedores ya asignados. Alejandra: informar al cliente y coordinar entrada a producción. Daniela: dar seguimiento a los pedidos en Impart.', ahora.slice(0,10), req.session.user.id);
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id));
});


// Requerimientos de Daniela — Registrar entrega de la unidad.
// Permitido a Daniela (operativo), la persona de seguimiento a clientes (atencion_cliente) y admin.
router.patch('/:id/entrega', requireAuth, requireRole('operativo','atencion_cliente','admin'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  // Sección 9 del documento maestro: "el expediente no pasa a listo para entrega hasta que todos los
  // retrabajos críticos estén cerrados."
  const retrabajosCriticos = db.prepare(`SELECT origen FROM retrabajos WHERE siniestro_id = ? AND severidad = 'critica' AND estado != 'cerrado'`).all(s.id);
  if(retrabajosCriticos.length){
    return res.status(400).json({ error:'No se puede registrar la entrega: hay retrabajos críticos sin cerrar.', detalle: retrabajosCriticos.map(r=>r.origen) });
  }
  // Reactivación simplificada (28-sep-2026, autorizado por Roberto): "sin control de calidad aprobado,
  // el vehículo no puede considerarse listo ni entregarse." Antes solo se bloqueaba el aviso automático
  // al cliente (plantilla 5.11); ahora también se bloquea el registro de la entrega física en sí.
  if(s.estado_calidad !== 'liberado'){
    return res.status(400).json({ error:'No se puede registrar la entrega: el control de calidad todavía no está aprobado/liberado.' });
  }
  const fecha = req.body.fecha_entrega_real || new Date().toISOString().slice(0,10);
  // 16-dic-2026: candados de la entrega (fotos de la unidad limpia, calidad por otra persona, sin fecha hacia atrás).
  const faltan = require('../candadosEntrega').faltantes(db, s, req.session.user, fecha);
  if(faltan.length) return res.status(400).json({ error:'No se puede registrar la entrega: ' + faltan.map(x => x.texto).join(' '), faltan });
  // Registrar/editar la entrega es una decisión fresca: si antes se había bloqueado el archivo automático, se reactiva.
  db.prepare("UPDATE siniestros SET fecha_entrega_real=?, no_auto_archivar=0, actualizado_en=datetime('now') WHERE id=?").run(fecha, s.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'entrega_registrada', campo:'fecha_entrega_real',
    valor_anterior: s.fecha_entrega_real, valor_nuevo: fecha, usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});

// 16-dic-2026: lo que falta para poder entregar (la pantalla lo pregunta antes de abrir el paso a paso de la entrega).
router.get('/:id/puede-entregar', requireAuth, (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  const hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0,10);
  const faltan = require('../candadosEntrega').faltantes(db, s, req.session.user, hoy);
  if(s.estado_calidad !== 'liberado') faltan.unshift({ codigo:'CALIDAD', texto:'La revisión de calidad todavía no está liberada.' });
  const MC = require('../mensajesClientes');
  res.json({ puede: !faltan.length, faltan, riesgo_encuesta: MC.riesgoEncuesta(db, s),
    fotos_terminado: require('../candadosEntrega').fotosTerminado(db, s.id), fotos_minimas: require('../candadosEntrega').FOTOS_TERMINADO_MINIMAS });
});

// Requerimientos de Daniela — Cierre de siniestro condicionado.
// Solo puede cerrarse cuando todos los pedidos están en un estado terminal (Recibido completo / Cancelado)
// y la unidad ya fue entregada (fecha_entrega_real capturada). Permitido a Daniela (operativo), Jefe y admin.
const ESTATUS_TERMINALES_PEDIDO = ['Recibido completo','Cancelado'];
router.patch('/:id/cerrar', requireAuth, requireRole('operativo','jefe','admin'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });

  const pedidos = db.prepare('SELECT numero, estatus_operativo FROM pedidos WHERE siniestro_id = ?').all(s.id);
  const pendientes = pedidos.filter(p => !ESTATUS_TERMINALES_PEDIDO.includes(p.estatus_operativo));
  const problemas = [];
  if(pendientes.length){
    problemas.push(`Pedidos sin recibir/cancelar: ${pendientes.map(p=>p.numero).join(', ')}`);
  }
  if(!s.fecha_entrega_real){
    problemas.push('Falta registrar la fecha de entrega de la unidad.');
  }
  // 18-nov-2026 (Roberto): entregada con vale pendiente -> no se cierra hasta instalar lo pendiente.
  const vales = db.prepare(`SELECT pieza_pendiente FROM vales_pendientes WHERE siniestro_id = ? AND estado = 'pendiente'`).all(s.id);
  if(vales.length) problemas.push(`Vale pendiente sin instalar: ${vales.map(v => v.pieza_pendiente).join('; ')}`);
  if(problemas.length){
    return res.status(400).json({ error:'No se puede cerrar el siniestro todavía.', detalle: problemas });
  }

  // Depuración SC Control (31-ago-2026, autorizado por Roberto): un expediente Cerrado debe salir de
  // inmediato de todas las bandejas operativas (Kanban, lista maestra, panorama de Beto, bandejas de
  // Orlando/Vanessa, resumen de Inicio, etc.), no hasta que se cumplan los 90 días del archivo automático.
  // Se reutiliza el mecanismo de `archivado` ya existente (mismo campo que usa archivarSiniestrosVencidos)
  // en vez de tocar cada consulta por separado: todas esas bandejas ya filtran por archivado=0, así que
  // marcarlo aquí las saca de operación en el acto sin duplicar lógica. El historial completo sigue
  // disponible sin límite de tiempo vía GET /api/siniestros?archivado=1 (pantalla "Historial / Terminados").
  db.prepare("UPDATE siniestros SET estatus_general='Cerrado', archivado=1, archivado_en=datetime('now'), actualizado_en=datetime('now') WHERE id=?").run(s.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'cierre', campo:'estatus_general',
    valor_anterior: s.estatus_general, valor_nuevo: 'Cerrado', usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});


// 27-nov-2026 (Orlando: "este Mustang, que al final no va a ingresar por siniestro, colocar alguna opción que diga
// 'unidad no reparar' y que haya un campo de texto libre para poder poner la explicación del porqué"). Aprobado por
// Roberto. Sale de todos los pendientes con el mismo mecanismo de archivado que el cierre; se regresa con desarchivar.
router.post('/:id/no-reparar', requireAuth, (req, res)=>{
  const AR = require('../altaRapida');
  if(!AR.ROLES_NO_REPARAR.includes(req.session.user.rol)) return res.status(403).json({ error:'No tienes permiso para esta acción.' });
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  // 28-dic-2026: sí se puede si está archivada sin motivo (caso Tiida).
  if(s.estatus_general === 'Cerrado' || (s.archivado && !require('../archivar').sinMotivo(s))) return res.status(400).json({ error:'Esta unidad ya no está en proceso.' });
  if(s.fecha_entrega_real) return res.status(400).json({ error:'Esta unidad ya se entregó.' });
  const motivo = String((req.body && req.body.motivo) || '').trim().slice(0, 300);
  if(motivo.length < 5) return res.status(400).json({ error:'Escribe por qué no se va a reparar.' });
  if(s.archivado) return res.json(require('../archivar').archivar(db, s.id, { tipo:'no_reparar', motivo }, req.session.user));
  const quien = String(req.session.user.nombre || '').split(' ')[0];
  db.prepare(`UPDATE siniestros SET estatus_general='No reparar', archivado=1, archivado_en=datetime('now'), no_reparar_motivo=?,
    no_reparar_en=datetime('now'), no_reparar_por=?, actualizado_en=datetime('now') WHERE id=?`).run(motivo, quien, s.id);
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'no_reparar', campo:'estatus_general',
    valor_anterior: s.estatus_general, valor_nuevo: 'No reparar — ' + motivo, usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});

// 29-dic-2026: entregar sin el deducible pagado, solo si Roberto lo autoriza con motivo (ver server/deducibleEntrega.js).
try{ require('../deducibleEntrega').asegurar(db); }catch(e){ console.error('[deducible] asegurar', e && e.message); }
router.post('/:id/deducible-excepcion', requireAuth, requireRole('admin'), (req, res)=>{
  try{ res.json(require('../deducibleEntrega').autorizar(db, Number(req.params.id), (req.body || {}).motivo, req.session.user)); }
  catch(e){ if(!e.status) throw e; res.status(e.status).json({ error: e.message }); }
});

// 28-dic-2026: archivar siempre con motivo, y ponérselo a las que se archivaron sin él (ver server/archivar.js).
try{ require('../archivar').asegurar(db); }catch(e){ console.error('[archivar] asegurar', e && e.message); }
router.post('/:id/archivar', requireAuth, requireRole('operativo','jefe','admin'), (req, res)=>{
  try{ res.json(require('../archivar').archivar(db, Number(req.params.id), req.body || {}, req.session.user)); }
  catch(e){ if(!e.status) throw e; res.status(e.status).json({ error: e.message }); }
});

// 28-nov-2026: PT evidente desde la revisión (ver server/ptEvidente.js).
router.post('/:id/pt-evidente', requireAuth, requireRole('orlando','vanessa','admin','jefe'), (req, res)=>{
  try{ res.json(require('../ptEvidente').marcar(db, Number(req.params.id), req.session.user, registrarAuditoria)); }
  catch(e){ res.status(400).json({ error: e.message }); }
});

// 27-nov-2026 (Roberto: "Hazlo", juntar unidades duplicadas). Solo admin/jefe. Ver server/fusionar.js.
router.post('/:id/fusionar-en/:destino', requireAuth, requireRoleDueno('admin','jefe'), (req, res)=>{
  try{ res.json(require('../fusionar').fusionar(db, Number(req.params.id), Number(req.params.destino), req.session.user, registrarAuditoria)); }
  catch(e){ res.status(400).json({ error: e.message }); }
});

// Desarchivar manualmente (correcciones/consultas puntuales). Mismo permiso que cerrar/administrar.
router.patch('/:id/desarchivar', requireAuth, requireRole('operativo','jefe','admin'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  db.prepare("UPDATE siniestros SET archivado=0, archivado_en=NULL, archivado_motivo=NULL, no_auto_archivar=1 WHERE id=?").run(s.id);
  // 27-nov-2026: si estaba como "No reparar" (al final sí entra), regresa a proceso. El motivo queda en la auditoría.
  if(['No reparar', 'Archivada'].includes(s.estatus_general)){
    db.prepare("UPDATE siniestros SET estatus_general='Abierto', no_reparar_motivo=NULL, no_reparar_en=NULL, no_reparar_por=NULL WHERE id=?").run(s.id);
  }
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'desarchivado_manual', usuario:req.session.user });
  res.json(db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id));
});

// Reporte técnico de Roberto (2-sep-2026), punto 5: hasta hoy no existía ninguna forma de borrar
// un expediente de forma permanente (solo "archivar", que lo saca de las bandejas pero conserva el
// dato). Esto es EXCLUSIVO para depurar registros de prueba/verificación que nunca debieron quedar
// en producción -- no reemplaza "archivar" ni "cerrar" para expedientes reales. Por eso exige escribir
// el número exacto del expediente como confirmación (mismo patrón que "escribe el nombre del repo para
// borrarlo"), es solo para rol admin, y borra en cascada TODO lo relacionado (pedidos, piezas,
// incidencias, comunicaciones, órdenes de trabajo y sus operaciones, retrabajos, tareas, hitos,
// mensajes de IA, evidencias, checklist de calidad, complementos, archivos adjuntos, etc.) dentro de
// una sola transacción, para no dejar huérfanos.
router.delete('/:id', requireAuth, requireRole('admin'), (req, res)=>{
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(req.params.id);
  if(!s) return res.status(404).json({ error:'Siniestro no encontrado.' });
  const confirmacion = String(req.body && req.body.confirmar_numero || '').trim();
  if(confirmacion !== s.numero){
    return res.status(400).json({ error:'Para borrar de forma permanente escribe el número exacto del expediente como confirmación.', numero_esperado: s.numero });
  }

  // node:sqlite (DatabaseSync) no trae el helper db.transaction() de better-sqlite3 -- se maneja
  // la transacción a mano con BEGIN/COMMIT/ROLLBACK.
  db.exec('BEGIN');
  try {
    const pedidoIds = db.prepare('SELECT id FROM pedidos WHERE siniestro_id = ?').all(s.id).map(r => r.id);
    const piezaIds = pedidoIds.length ? db.prepare(`SELECT id FROM piezas WHERE pedido_id IN (${pedidoIds.map(()=>'?').join(',')})`).all(...pedidoIds).map(r => r.id) : [];
    const incidenciaIds = piezaIds.length ? db.prepare(`SELECT id FROM incidencias WHERE pieza_id IN (${piezaIds.map(()=>'?').join(',')})`).all(...piezaIds).map(r => r.id) : [];
    const otIds = db.prepare('SELECT id FROM ordenes_trabajo WHERE siniestro_id = ?').all(s.id).map(r => r.id);
    const opIds = otIds.length ? db.prepare(`SELECT id FROM ot_operaciones WHERE ot_id IN (${otIds.map(()=>'?').join(',')})`).all(...otIds).map(r => r.id) : [];

    // Archivos adjuntos de todo lo que cuelga de este expediente (incluye los ligados a operaciones de la OT).
    const entidadesArchivo = [['siniestro', [s.id]], ['pedido', pedidoIds], ['pieza', piezaIds], ['incidencia', incidenciaIds]];
    for(const [tipo, ids] of entidadesArchivo){
      if(ids.length) db.prepare(`DELETE FROM archivos WHERE entidad_tipo = ? AND entidad_id IN (${ids.map(()=>'?').join(',')})`).run(tipo, ...ids);
    }
    if(opIds.length) db.prepare(`DELETE FROM archivos WHERE ot_operacion_id IN (${opIds.map(()=>'?').join(',')})`).run(...opIds);

    if(piezaIds.length){
      db.prepare(`DELETE FROM incidencias WHERE pieza_id IN (${piezaIds.map(()=>'?').join(',')})`).run(...piezaIds);
      db.prepare(`DELETE FROM discrepancias_proveedor WHERE pieza_id IN (${piezaIds.map(()=>'?').join(',')})`).run(...piezaIds);
    }
    if(pedidoIds.length){
      db.prepare(`DELETE FROM comunicaciones WHERE pedido_id IN (${pedidoIds.map(()=>'?').join(',')})`).run(...pedidoIds);
      db.prepare(`DELETE FROM exclusiones_envio WHERE pedido_id IN (${pedidoIds.map(()=>'?').join(',')})`).run(...pedidoIds);
      db.prepare(`DELETE FROM piezas WHERE pedido_id IN (${pedidoIds.map(()=>'?').join(',')})`).run(...pedidoIds);
    }
    db.prepare('DELETE FROM pedidos WHERE siniestro_id = ?').run(s.id);

    if(opIds.length){
      db.prepare(`DELETE FROM retrabajos WHERE ot_operacion_id IN (${opIds.map(()=>'?').join(',')})`).run(...opIds);
      db.prepare(`DELETE FROM ot_operaciones WHERE id IN (${opIds.map(()=>'?').join(',')})`).run(...opIds);
    }
    db.prepare('DELETE FROM retrabajos WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM ordenes_trabajo WHERE siniestro_id = ?').run(s.id);

    db.prepare('DELETE FROM mensajes_ia WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM siniestro_hitos WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM eventos_cliente WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM tareas WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM danos_evidencia WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM documentos_expediente WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM complementos WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM checklist_calidad WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM discrepancias_proveedor WHERE siniestro_id = ?').run(s.id);
    db.prepare('DELETE FROM vales_pendientes WHERE siniestro_id = ?').run(s.id);

    registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'borrado_permanente', usuario:req.session.user,
      valor_anterior:`${s.numero} (${s.aseguradora||'—'}) — ${pedidoIds.length} pedido(s), ${piezaIds.length} pieza(s)` });
    db.prepare('DELETE FROM siniestros WHERE id = ?').run(s.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ ok: true, borrado: { id: s.id, numero: s.numero } });
});

module.exports = router;
