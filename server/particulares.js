// ===================== Particulares (24-nov-2026) =====================
// Roberto: "sería bueno tener en SC Control un apartado para las unidades particulares ... algo sencillo y que tenga su
// proceso independiente solo para particulares". Su proceso real (24-nov-2026):
//   - Beto sale con el cliente, revisa daños, le da un costo y le explica el trabajo. "Muchas veces se pierde el
//     seguimiento y en muchos casos no recuerda Beto el monto ni lo autorizado a reparar" -> Beto lo captura en su
//     celular en ese momento (cliente, vehículo, qué se va a hacer, monto).
//   - Si acepta y lo deja: pasa con Ale para el inventario (ya conoce su fecha de entrega).
//   - Si lo programa para otro día: "lo traigo tal día y me lo entregas tal día" -> queda citado.
//   - Con refacciones: "se cotizan y se pide tiempo de surtido" (Daniela "o directo Beto al momento"); si autoriza,
//     anticipo del costo de las piezas para pedirlas y fecha de reingreso según el surtido. A veces lo dejan aunque
//     no estén las piezas.
//   - Cobra Angélica y si no está, Ale ("de momento que lo registre Ale").
// Tabla propia: no se mezcla con las listas, indicadores ni reportes de aseguradoras.

const DIAS_SEGUIMIENTO = 2; // "lo va a pensar" -> Alejandra le da seguimiento a los 2 días

function asegurarTabla(db){
  db.exec(`CREATE TABLE IF NOT EXISTS particulares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_nombre TEXT NOT NULL,
    cliente_telefono TEXT,
    vehiculo TEXT NOT NULL,
    placas TEXT,
    trabajo TEXT NOT NULL,
    monto REAL,
    decision TEXT NOT NULL DEFAULT 'pensando',      -- acepta | pensando | rechaza
    motivo_rechazo TEXT,
    en_taller INTEGER NOT NULL DEFAULT 0,             -- 1 = la unidad está en el taller
    fecha_cita TEXT,                                  -- día en que el cliente la trae
    fecha_entrega TEXT,
    lleva_piezas INTEGER NOT NULL DEFAULT 0,
    piezas TEXT,
    piezas_costo REAL,
    piezas_dias INTEGER,
    anticipo_monto REAL,
    anticipo_en TEXT,
    piezas_llegaron_en TEXT,
    recibido_en TEXT,
    terminado_en TEXT,
    pagado_monto REAL,
    pagado_en TEXT,
    entregado_en TEXT,
    notas TEXT,
    creado_por INTEGER,
    creado_en TEXT NOT NULL DEFAULT (datetime('now')),
    actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  // 24-nov-2026: fotos del daño (la tabla archivos solo acepta siniestros/pedidos/piezas/incidencias).
  db.exec(`CREATE TABLE IF NOT EXISTS particulares_fotos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    particular_id INTEGER NOT NULL,
    nombre_almacenado TEXT NOT NULL,
    miniatura TEXT,
    mime TEXT,
    tamano INTEGER,
    subido_por INTEGER,
    creado_en TEXT NOT NULL DEFAULT (datetime('now')),
    eliminado INTEGER NOT NULL DEFAULT 0
  )`);
  // 3-dic-2026: confirmación del pago por Roberto (ver pagosPorConfirmar).
  const cols = db.prepare('PRAGMA table_info(particulares)').all().map(c => c.name);
  // 3-dic-2026 (Roberto: "los anticipos en caso de que existan sí debo confirmarlo"): mismas columnas para el anticipo.
  for(const [c, t] of [['pago_forma','TEXT'], ['pago_confirmado_en','TEXT'], ['pago_confirmado_por','TEXT'], ['pago_no_cuadra_nota','TEXT'], ['pago_no_cuadra_en','TEXT'],
    ['anticipo_forma','TEXT'], ['anticipo_confirmado_en','TEXT'], ['anticipo_confirmado_por','TEXT'], ['anticipo_no_cuadra_nota','TEXT'], ['anticipo_no_cuadra_en','TEXT']])
    if(!cols.includes(c)) db.exec(`ALTER TABLE particulares ADD COLUMN ${c} ${t}`);
  // 9-dic-2026: autorización del cliente por WhatsApp (ver textoAutorizacion).
  for(const [c, t] of [['aut_enviado_en','TEXT'], ['aut_enviado_por','TEXT'], ['aut_cliente_en','TEXT'], ['aut_marcado_por','TEXT'], ['aut_captura_id','INTEGER']])
    if(!cols.includes(c)) db.exec(`ALTER TABLE particulares ADD COLUMN ${c} ${t}`);
  const colsF = db.prepare('PRAGMA table_info(particulares_fotos)').all().map(c => c.name);
  if(!colsF.includes('tipo')) db.exec(`ALTER TABLE particulares_fotos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'dano'`); // dano | autorizacion
  db.exec(`CREATE TABLE IF NOT EXISTS particulares_adicionales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    particular_id INTEGER NOT NULL,
    trabajo TEXT NOT NULL,
    monto REAL NOT NULL,
    enviado_en TEXT,
    autorizado_en TEXT,
    captura_id INTEGER,
    cancelado_en TEXT,
    creado_por TEXT,
    creado_en TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

// ===================== Autorización del cliente por WhatsApp (9-dic-2026) =====================
// Roberto, tras el problema con el cliente de la Sorento ("dice que él también pidió trabajar la fascia delantera y mi
// jefe de taller asegura que no"): sin firma en pantalla ("pueden decir que no es su firma"); se le manda al cliente por
// WhatsApp la lista de trabajos y el total, contesta AUTORIZO y se guarda la captura. "Que ambos tengan la opción" (Beto
// y Alejandra). Sin autorización no se marca terminada; un trabajo adicional lleva su propia autorización.
// Solo aplica a los particulares dados de alta desde esta fecha (los que ya estaban en proceso siguen igual).
const LINEA_BASE_AUTORIZACION = process.env.LINEA_BASE_AUT_PARTICULAR || '2026-12-10';
const requiereAutorizacion = p => p.decision === 'acepta' && String(p.creado_en || '').slice(0, 10) >= LINEA_BASE_AUTORIZACION;
function renglonesTrabajo(t){
  const l = String(t || '').split(/\r?\n|;/).map(x => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
  return l.length ? l : [String(t || '').trim()];
}
function textoAutorizacion(p, adicional){
  const unidad = [p.vehiculo, p.placas].filter(Boolean).join(' · ');
  const nombre = String(p.cliente_nombre || '').split(/\s+/)[0];
  if(adicional) return `Servicio Cristian · ${unidad}\n\nHola${nombre ? ' ' + nombre : ''}, este es el trabajo ADICIONAL que nos pidió:\n• ${renglonesTrabajo(adicional.trabajo).join('\n• ')}\nCosto adicional: ${dinero(adicional.monto)}\n\nPor favor responda AUTORIZO para realizarlo.`;
  return `Servicio Cristian · ${unidad}\n\nHola${nombre ? ' ' + nombre : ''}, estos son los trabajos que nos autoriza:\n• ${renglonesTrabajo(p.trabajo).join('\n• ')}\nTotal: ${dinero(p.monto)}\n\nCualquier trabajo que no esté en esta lista no se realiza sin su autorización.\nPor favor responda AUTORIZO para iniciar.`;
}
function telWhatsApp(t){
  const d = String(t || '').replace(/\D/g, '');
  if(d.length === 10) return '52' + d;
  if(d.length === 12 && d.startsWith('52')) return d;
  if(d.length === 13 && d.startsWith('521')) return '52' + d.slice(3);
  return d.length >= 10 ? d : '';
}
function adicionalesDe(db, id){
  try{ return db.prepare(`SELECT * FROM particulares_adicionales WHERE particular_id=? AND cancelado_en IS NULL ORDER BY id`).all(id); }catch(e){ return []; }
}
function enriquecer(db, p, hoy){
  const adicionales = adicionalesDe(db, p.id);
  const extra = adicionales.filter(a => a.autorizado_en).reduce((s, a) => s + Number(a.monto || 0), 0);
  const q = { ...p, adicionales, monto_adicionales: extra };
  return { ...q, saldo: saldo(q), fotos: fotosDe(db, p.id), requiere_autorizacion: requiereAutorizacion(p),
    aut_mensaje: textoAutorizacion(p), wa_tel: telWhatsApp(p.cliente_telefono),
    adicionales: adicionales.map(a => ({ ...a, mensaje: textoAutorizacion(p, a) })), ...siguientePaso(q, hoy) };
}

const hoyMx = (f = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone:'America/Mexico_City', year:'numeric', month:'2-digit', day:'2-digit' }).format(f);
const diasDesde = v => { const t = Date.parse(String(v || '').replace(' ', 'T') + (/[zZ]$/.test(String(v)) ? '' : 'Z')); return isNaN(t) ? 0 : Math.floor((Date.now() - t) / 86400000); };
const dinero = n => n == null || n === '' ? '' : '$' + Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 });

// Siguiente paso de cada unidad: qué falta, a quién le toca y qué botón ve.
function siguientePaso(p, hoy = hoyMx()){
  if(p.decision === 'rechaza') return { paso:'rechazado', texto:'No aceptó', quien:null };
  if(p.entregado_en) return { paso:'entregado', texto:'Entregada', quien:null };
  if(p.decision === 'pensando'){
    const d = diasDesde(p.creado_en);
    return { paso:'seguimiento', texto: d >= DIAS_SEGUIMIENTO ? `Lo iba a pensar: llámale (hace ${d} días)` : 'Lo va a pensar', quien:'alejandra', urgente: d >= DIAS_SEGUIMIENTO };
  }
  // Si la dejó en el taller, el inventario va primero (aunque esté esperando piezas).
  if(p.en_taller && !p.recibido_en) return { paso:'recibir', texto:'La dejó en el taller: hacer su inventario', quien:'alejandra', urgente:true };
  // 9-dic-2026: autorización del cliente por WhatsApp (Beto o Alejandra).
  if(requiereAutorizacion(p) && !p.aut_cliente_en)
    return { paso:'autorizar', texto: p.aut_enviado_en ? `Esperando que el cliente responda AUTORIZO (enviado ${String(p.aut_enviado_en).slice(0, 10).split('-').reverse().join('/')}). No empezar sin su respuesta` : 'Mandar al cliente por WhatsApp los trabajos y el total. No empezar sin su AUTORIZO', quien:'beto_ale', urgente:true };
  if(p.lleva_piezas && (p.piezas_costo == null || p.piezas_costo === '')) return { paso:'cotizar', texto:'Cotizar piezas (costo y días de surtido)', quien:'daniela' };
  if(p.lleva_piezas && !p.anticipo_en) return { paso:'anticipo', texto:`Pasarle la cotización y cobrar anticipo (${dinero(p.piezas_costo)})`, quien:'alejandra' };
  if(p.lleva_piezas && !p.piezas_llegaron_en) return { paso:'piezas', texto:'Anticipo pagado: pedir piezas y marcar cuando lleguen', quien:'daniela' };
  if(!p.en_taller){
    const cita = p.fecha_cita ? String(p.fecha_cita).slice(0, 10) : '';
    const noLlego = cita && cita < hoy;
    return { paso:'recibir', texto: !cita ? 'Darle cita para que traiga la unidad' : noLlego ? `No llegó a su cita del ${cita.split('-').reverse().join('/')}: llámale` : cita === hoy ? 'La trae hoy: recibirla e inventario' : `Cita el ${cita.split('-').reverse().join('/')}`, quien:'alejandra', urgente: !!noLlego || cita === hoy };
  }
  const adPend = (p.adicionales || []).find(a => !a.autorizado_en && !a.cancelado_en);
  if(!p.terminado_en && adPend) return { paso:'adicional', adicional_id: adPend.id, texto: adPend.enviado_en ? `Adicional esperando AUTORIZO del cliente: ${adPend.trabajo}. No trabajarlo todavía` : `Adicional sin autorizar: ${adPend.trabajo}. Mandarlo al cliente por WhatsApp`, quien:'beto_ale', urgente:true };
  if(!p.terminado_en) return { paso:'reparar', texto: p.fecha_entrega ? `En reparación · entrega ${String(p.fecha_entrega).slice(0, 10).split('-').reverse().join('/')}` : 'En reparación · falta fecha de entrega', quien:'beto', urgente: !p.fecha_entrega || String(p.fecha_entrega).slice(0, 10) <= hoy };
  if(!p.pagado_en) return { paso:'cobrar', texto:`Terminada: cobrar saldo (${dinero(saldo(p))})`, quien:'alejandra', urgente:true };
  return { paso:'entregar', texto:'Pagada: entregar al cliente', quien:'alejandra', urgente:true };
}
function saldo(p){ return Math.max(0, Number(p.monto || 0) + Number(p.monto_adicionales || 0) - Number(p.anticipo_monto || 0)); }

function listar(db, { historial = false } = {}){
  asegurarTabla(db);
  const filas = db.prepare(`SELECT * FROM particulares WHERE ${historial ? "(decision = 'rechaza' OR entregado_en IS NOT NULL)" : "decision != 'rechaza' AND entregado_en IS NULL"} ORDER BY ${historial ? 'actualizado_en DESC LIMIT 100' : 'creado_en ASC'}`).all();
  const hoy = hoyMx();
  return filas.map(p => enriquecer(db, p, hoy));
}

const TEXTO = v => (v == null ? '' : String(v).trim());
const FECHA = v => { const t = TEXTO(v); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null; };
const NUM = v => { if(v == null || v === '') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return isNaN(n) ? NaN : n; };

function crear(db, b, usuario){
  asegurarTabla(db);
  const f = { cliente_nombre: TEXTO(b.cliente_nombre), cliente_telefono: TEXTO(b.cliente_telefono), vehiculo: TEXTO(b.vehiculo),
    placas: TEXTO(b.placas).toUpperCase(), trabajo: TEXTO(b.trabajo), monto: NUM(b.monto), lleva_piezas: b.lleva_piezas ? 1 : 0,
    piezas: TEXTO(b.piezas), piezas_costo: NUM(b.piezas_costo), piezas_dias: NUM(b.piezas_dias), notas: TEXTO(b.notas) };
  const faltan = [];
  if(!f.cliente_nombre) faltan.push('nombre del cliente');
  if(!f.vehiculo) faltan.push('vehículo');
  if(!f.trabajo) faltan.push('qué se va a hacer');
  if(f.monto == null || isNaN(f.monto) || f.monto <= 0) faltan.push('monto');
  if(f.lleva_piezas && !f.piezas) faltan.push('qué piezas lleva');
  if(faltan.length) throw Object.assign(new Error('Falta: ' + faltan.join(', ') + '.'), { status:400 });
  if(isNaN(f.piezas_costo) || isNaN(f.piezas_dias)) throw Object.assign(new Error('El costo o los días de las piezas no son un número.'), { status:400 });
  const decision = ['acepta','pensando','rechaza'].includes(b.decision) ? b.decision : 'pensando';
  const enTaller = decision === 'acepta' && (b.en_taller === 1 || b.en_taller === true || b.en_taller === '1') ? 1 : 0;
  const info = db.prepare(`INSERT INTO particulares (cliente_nombre, cliente_telefono, vehiculo, placas, trabajo, monto, decision, motivo_rechazo, en_taller,
      fecha_cita, fecha_entrega, lleva_piezas, piezas, piezas_costo, piezas_dias, notas, creado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(f.cliente_nombre, f.cliente_telefono, f.vehiculo, f.placas, f.trabajo, f.monto, decision, decision === 'rechaza' ? TEXTO(b.motivo_rechazo) : null, enTaller,
      decision === 'acepta' && !enTaller ? FECHA(b.fecha_cita) : null, decision === 'acepta' ? FECHA(b.fecha_entrega) : null,
      f.lleva_piezas, f.piezas || null, f.lleva_piezas ? f.piezas_costo : null, f.lleva_piezas ? f.piezas_dias : null, f.notas || null, usuario ? usuario.id : null);
  return obtener(db, info.lastInsertRowid);
}

// 24-nov-2026: fotos del daño (Beto al presupuestar; Ale las compara al recibir la unidad).
function fotosDe(db, id){
  try{ return db.prepare(`SELECT id FROM particulares_fotos WHERE particular_id=? AND eliminado=0 AND COALESCE(tipo,'dano')='dano' ORDER BY id`).all(id).map(f => f.id); }catch(e){ return []; }
}
function obtener(db, id){
  asegurarTabla(db);
  const p = db.prepare('SELECT * FROM particulares WHERE id = ?').get(id);
  return p ? enriquecer(db, p, hoyMx()) : null;
}

// Cada botón de la pantalla es una acción. Regresa los campos que cambian.
function accion(db, p, a, b, usuario){
  const ahora = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const err = m => Object.assign(new Error(m), { status:400 });
  switch(a){
    case 'decision': {
      const d = b.decision;
      if(!['acepta','pensando','rechaza'].includes(d)) throw err('Respuesta no válida.');
      if(d === 'rechaza') return { decision:'rechaza', motivo_rechazo: TEXTO(b.motivo_rechazo) || null };
      if(d === 'pensando') return { decision:'pensando' };
      const enTaller = b.en_taller === 1 || b.en_taller === true || b.en_taller === '1' ? 1 : 0;
      if(!enTaller && !FECHA(b.fecha_cita) && !p.lleva_piezas) throw err('Pon el día en que trae la unidad.');
      return { decision:'acepta', en_taller: enTaller, fecha_cita: enTaller ? null : FECHA(b.fecha_cita), fecha_entrega: FECHA(b.fecha_entrega) || p.fecha_entrega || null };
    }
    case 'cotizar': {
      const c = NUM(b.piezas_costo), d = NUM(b.piezas_dias);
      if(c == null || isNaN(c) || c <= 0) throw err('Pon el costo de las piezas.');
      if(d == null || isNaN(d) || d < 0) throw err('Pon los días de surtido.');
      return { piezas_costo: c, piezas_dias: Math.round(d) };
    }
    case 'anticipo': {
      if(p.anticipo_confirmado_en) throw err('Roberto ya confirmó este anticipo.');
      const m = NUM(b.monto);
      if(m == null || isNaN(m) || m <= 0) throw err('Pon el monto del anticipo.');
      // 3-dic-2026: el anticipo también lo confirma Roberto, así que lleva forma de pago.
      if(!FORMAS_PAGO.includes(b.forma)) throw err('Indica si pagó en efectivo o por transferencia.');
      return { anticipo_monto: m, anticipo_en: ahora, anticipo_forma: b.forma, anticipo_no_cuadra_nota: null, anticipo_no_cuadra_en: null };
    }
    case 'piezas_llegaron': {
      const c = {};
      if(!p.anticipo_en) throw err('Primero se registra el anticipo.');
      c.piezas_llegaron_en = ahora;
      if(!p.en_taller && FECHA(b.fecha_cita)) c.fecha_cita = FECHA(b.fecha_cita);
      return c;
    }
    case 'cita': {
      if(!FECHA(b.fecha_cita)) throw err('Pon el día de la cita.');
      return { fecha_cita: FECHA(b.fecha_cita), ...(FECHA(b.fecha_entrega) ? { fecha_entrega: FECHA(b.fecha_entrega) } : {}) };
    }
    case 'recibir': return { en_taller: 1, recibido_en: ahora, ...(FECHA(b.fecha_entrega) ? { fecha_entrega: FECHA(b.fecha_entrega) } : {}) };
    case 'fecha_entrega': {
      if(!FECHA(b.fecha_entrega)) throw err('Pon la fecha de entrega.');
      return { fecha_entrega: FECHA(b.fecha_entrega) };
    }
    // 9-dic-2026: autorización del cliente por WhatsApp.
    case 'aut_enviado': {
      const quien = (usuario && usuario.nombre) || null;
      if(b.adicional_id){
        const a = db.prepare('SELECT * FROM particulares_adicionales WHERE id=? AND particular_id=? AND cancelado_en IS NULL').get(b.adicional_id, p.id);
        if(!a) throw err('Ese adicional ya no existe.');
        db.prepare('UPDATE particulares_adicionales SET enviado_en=? WHERE id=?').run(ahora, a.id);
        return {};
      }
      return { aut_enviado_en: ahora, aut_enviado_por: quien };
    }
    case 'adicional': {
      const t = TEXTO(b.trabajo), m = NUM(b.monto);
      if(!t) throw err('Escribe qué trabajo adicional pidió.');
      if(m == null || isNaN(m) || m < 0) throw err('Pon el costo del adicional.');
      if(p.terminado_en) throw err('La unidad ya está terminada.');
      db.prepare('INSERT INTO particulares_adicionales (particular_id, trabajo, monto, creado_por) VALUES (?,?,?,?)').run(p.id, t, m, (usuario && usuario.nombre) || null);
      return {};
    }
    case 'adicional_cancelar': {
      const a = db.prepare('SELECT * FROM particulares_adicionales WHERE id=? AND particular_id=? AND cancelado_en IS NULL').get(b.adicional_id, p.id);
      if(!a) throw err('Ese adicional ya no existe.');
      if(a.autorizado_en) throw err('El cliente ya lo autorizó.');
      db.prepare('UPDATE particulares_adicionales SET cancelado_en=? WHERE id=?').run(ahora, a.id);
      return {};
    }
    case 'terminado': {
      if(!p.recibido_en) throw err('La unidad no se ha recibido en el taller.');
      if(requiereAutorizacion(p) && !p.aut_cliente_en) throw err('Falta la autorización del cliente por WhatsApp (su AUTORIZO).');
      if(adicionalesDe(db, p.id).some(a => !a.autorizado_en)) throw err('Hay un trabajo adicional sin autorizar: que el cliente responda AUTORIZO o cancélalo.');
      return { terminado_en: ahora };
    }
    // 18-dic-2026 (Roberto, Costco: "va a estar difícil que Mario autorice, por lo regular él me dice trabájalo y luego
    // me dices"): cuando el trabajo lo autoriza Roberto (o alguien que le habló a él), lo marca él sin captura.
    case 'autoriza_roberto': {
      if(p.aut_cliente_en) throw err('Ya está autorizado.');
      const quien = TEXTO(b.nota) || 'de palabra';
      return { aut_cliente_en: ahora, aut_captura_id: null, aut_marcado_por: `Roberto (${quien})` };
    }
    case 'pago': {
      if(!p.terminado_en) throw err('Primero Beto la marca como terminada.');
      if(p.pago_confirmado_en) throw err('Roberto ya confirmó este pago.');
      const m = NUM(b.monto);
      if(m == null || isNaN(m) || m < 0) throw err('Pon el monto que pagó.');
      // 3-dic-2026 (Roberto: "que yo pueda confirmarte que recibí el pago ... ya sea mediante transferencia o efectivo").
      if(![...FORMAS_PAGO, FORMA_CREDITO].includes(b.forma)) throw err('Indica si pagó en efectivo, por transferencia o si es a crédito con factura.');
      // Si Roberto marcó "No cuadra", Alejandra lo vuelve a registrar corregido y le vuelve a llegar para confirmar.
      return { pagado_monto: m, pagado_en: ahora, pago_forma: b.forma, pago_no_cuadra_nota: null, pago_no_cuadra_en: null };
    }
    // 3-dic-2026. Roberto: "llevar un control de que se entregó y yo debo ya tener el pago". Solo él confirma.
    // b.concepto = 'pago' (saldo, por defecto) o 'anticipo'.
    case 'confirmar_pago': {
      const c = CONCEPTOS[b.concepto || 'pago']; if(!c) throw err('Concepto no válido.');
      if(!p[c.en]) throw err(`Todavía no se registra el ${c.nombre}.`);
      if(p[c.conf]) throw err(`Este ${c.nombre} ya está confirmado.`);
      return { [c.conf]: ahora, [c.por]: (usuario && usuario.nombre) || 'Roberto', [c.nc]: null, [c.ncEn]: null };
    }
    case 'pago_no_cuadra': {
      const c = CONCEPTOS[b.concepto || 'pago']; if(!c) throw err('Concepto no válido.');
      if(!p[c.en]) throw err(`Todavía no se registra el ${c.nombre}.`);
      if(p[c.conf]) throw err(`Este ${c.nombre} ya está confirmado.`);
      const nota = TEXTO(b.nota);
      if(!nota) throw err('Escribe qué no cuadra.');
      return { [c.nc]: nota, [c.ncEn]: ahora };
    }
    case 'entregar': {
      if(!p.pagado_en) throw err('No se puede entregar sin registrar el pago.');
      return { entregado_en: ahora };
    }
    default: throw err('Acción no válida.');
  }
}

// 9-dic-2026: el cliente respondió AUTORIZO -> se guarda la captura de su respuesta (Beto o Alejandra).
function registrarAutorizacion(db, p, fotoId, adicionalId, usuario){
  const ahora = new Date().toISOString().slice(0, 19).replace('T', ' ');
  if(adicionalId){
    const a = db.prepare('SELECT * FROM particulares_adicionales WHERE id=? AND particular_id=? AND cancelado_en IS NULL').get(adicionalId, p.id);
    if(!a) throw Object.assign(new Error('Ese adicional ya no existe.'), { status:400 });
    db.prepare('UPDATE particulares_adicionales SET autorizado_en=?, captura_id=? WHERE id=?').run(ahora, fotoId, a.id);
    return { campo:'adicional_autorizado', valor:`${a.trabajo} · ${dinero(a.monto)}` };
  }
  db.prepare(`UPDATE particulares SET aut_cliente_en=?, aut_captura_id=?, aut_marcado_por=?, actualizado_en=datetime('now') WHERE id=?`).run(ahora, fotoId, (usuario && usuario.nombre) || null, p.id);
  return { campo:'aut_cliente_en', valor: ahora };
}

// Quién puede tocar cada acción (admin y jefe, todas).
const QUIEN_ACCION = {
  decision: ['beto','atencion_cliente'], cotizar: ['operativo','beto'], anticipo: ['atencion_cliente'], piezas_llegaron: ['operativo'],
  cita: ['atencion_cliente','beto'], recibir: ['atencion_cliente'], fecha_entrega: ['beto','atencion_cliente','operativo'],
  terminado: ['beto'], pago: ['atencion_cliente'], entregar: ['atencion_cliente'],
  aut_enviado: ['beto','atencion_cliente'], adicional: ['beto','atencion_cliente'], adicional_cancelar: ['beto','atencion_cliente'], // 9-dic-2026
};
// 3-dic-2026 (Roberto: "solo yo confirmaría"): confirmar el pago es solo del admin, ni siquiera del jefe.
const SOLO_ADMIN = ['confirmar_pago', 'pago_no_cuadra', 'autoriza_roberto'];
function puede(rol, a){
  if(SOLO_ADMIN.includes(a)) return rol === 'admin';
  return ['admin','jefe'].includes(rol) || (QUIEN_ACCION[a] || []).includes(rol);
}

// ===================== Pagos por confirmar (3-dic-2026) =====================
// Roberto: "agreguemos donde yo pueda confirmarte que recibí el pago de algún trabajo (por lo regular sería en los
// particulares) como para llevar un control de que se entregó y yo debo ya tener el pago ya sea mediante transferencia
// o efectivo". Alejandra registra el cobro (monto + forma); a Roberto le queda "por confirmar" hasta que toca "Ya lo
// recibí". "Creo que después de un día debería estar en rojo". Los deducibles no entran ("es un proceso distinto").
const FORMAS_PAGO = ['efectivo', 'transferencia'];
const DIAS_PAGO_ROJO = 1;
// 18-dic-2026 (Roberto, por el Virtus de Costco: la empresa paga después contra factura, y no se podía entregar sin
// registrar el pago): "A crédito / con factura". Solo para el saldo (no para anticipos). Deja entregar la unidad y el
// cobro queda pendiente para que Roberto lo confirme cuando llegue el depósito; se pone en rojo a los 30 días, no a 1.
const FORMA_CREDITO = 'credito';
const DIAS_CREDITO_ROJO = 30;
const CONCEPTOS = {
  pago:     { nombre:'pago', etiqueta:'Pago del saldo', monto:'pagado_monto', en:'pagado_en', forma:'pago_forma', conf:'pago_confirmado_en', por:'pago_confirmado_por', nc:'pago_no_cuadra_nota', ncEn:'pago_no_cuadra_en' },
  anticipo: { nombre:'anticipo', etiqueta:'Anticipo de piezas', monto:'anticipo_monto', en:'anticipo_en', forma:'anticipo_forma', conf:'anticipo_confirmado_en', por:'anticipo_confirmado_por', nc:'anticipo_no_cuadra_nota', ncEn:'anticipo_no_cuadra_en' },
};
// Un renglón por cobro sin confirmar (anticipo y/o saldo). Los campos pagado_monto/pago_forma/pagado_en/pago_no_cuadra_nota
// describen ESE cobro (sea anticipo o saldo); `concepto` dice cuál es.
function pagosPorConfirmar(db){
  asegurarTabla(db);
  const filas = [];
  for(const [clave, c] of Object.entries(CONCEPTOS)){
    db.prepare(`SELECT * FROM particulares WHERE ${c.en} IS NOT NULL AND ${c.conf} IS NULL`).all().forEach(p => {
      let cobro = null;
      try{ cobro = db.prepare(`SELECT usuario_nombre FROM auditoria WHERE entidad_tipo='particular' AND entidad_id=? AND campo=? ORDER BY id DESC LIMIT 1`).get(p.id, c.en); }catch(e){}
      const dias = diasDesde(p[c.en]);
      filas.push({ id:p.id, concepto:clave, etiqueta:c.etiqueta, cliente_nombre:p.cliente_nombre, vehiculo:p.vehiculo, placas:p.placas, monto:p.monto,
        pagado_monto:p[c.monto], pago_forma:p[c.forma], pagado_en:p[c.en], entregado_en:p.entregado_en,
        cobro: (cobro && cobro.usuario_nombre) || null, dias, rojo: dias >= (p[c.forma] === FORMA_CREDITO ? DIAS_CREDITO_ROJO : DIAS_PAGO_ROJO), credito: p[c.forma] === FORMA_CREDITO,
        no_cuadra: !!p[c.ncEn], pago_no_cuadra_nota:p[c.nc], no_cuadra_en:p[c.ncEn] });
    });
  }
  return filas.sort((a, b) => String(a.pagado_en).localeCompare(String(b.pagado_en)));
}
// Avisos al celular de Roberto: al registrarse el cobro y cuando se pone en rojo.
function pushRoberto(db){
  return pagosPorConfirmar(db).filter(p => !p.no_cuadra).map(p => ({
    clave:`pagoc-${p.id}-${p.concepto}-${p.pagado_en}${p.rojo ? '-rojo' : ''}`,
    titulo: p.rojo ? `🔴 ${p.concepto === 'anticipo' ? 'Anticipo' : 'Pago'} sin confirmar (+${p.credito ? DIAS_CREDITO_ROJO + ' días' : '1 día'})` : (p.credito ? '🧾 Cobro a crédito pendiente' : `💵 ${p.concepto === 'anticipo' ? 'Anticipo' : 'Pago'} por confirmar`),
    cuerpo:`${[p.vehiculo, p.cliente_nombre].filter(Boolean).join(' · ')}: ${dinero(p.pagado_monto)} ${p.credito ? 'a crédito (con factura)' : 'en ' + (p.pago_forma || 'forma sin indicar')}${p.cobro ? ', registró ' + p.cobro : ''}.` }));
}

// Avisos al celular (push): solo lo que le toca a cada quien.
function pendientesPush(db, quien){
  let l = [];
  try{ l = listar(db); }catch(e){ return []; }
  const avisos = l.filter(p => (p.quien === quien || (p.quien === 'beto_ale' && ['beto','alejandra'].includes(quien))) && (p.urgente || ['cotizar','anticipo','piezas','cobrar','entregar'].includes(p.paso)))
    .map(p => ({ clave:`part-${p.id}-${p.paso}${p.paso === 'seguimiento' || p.paso === 'recibir' ? '-' + hoyMx() : ''}`, titulo:'🙋 Particular: ' + p.texto.split(':')[0], cuerpo:`${[p.vehiculo, p.placas, p.cliente_nombre].filter(Boolean).join(' · ')}: ${p.texto}` }));
  // 3-dic-2026: Roberto marcó que el pago no cuadra -> le llega a Alejandra (aunque la unidad ya se haya entregado).
  if(quien === 'alejandra'){
    try{ pagosPorConfirmar(db).filter(p => p.no_cuadra).forEach(p => avisos.push({ clave:`pagonc-${p.id}-${p.concepto}-${p.no_cuadra_en}`, titulo:`⚠️ Roberto: el ${p.concepto === 'anticipo' ? 'anticipo' : 'pago'} no cuadra`,
      cuerpo:`${[p.vehiculo, p.cliente_nombre].filter(Boolean).join(' · ')}: ${p.pago_no_cuadra_nota}` })); }catch(e){}
  }
  return avisos;
}
// 3-dic-2026: lista para Alejandra en Particulares (los "no cuadra" pendientes de corregir, también ya entregados).
function pagosNoCuadra(db){ return pagosPorConfirmar(db).filter(p => p.no_cuadra); }

module.exports = { asegurarTabla, listar, obtener, crear, accion, puede, siguientePaso, saldo, pendientesPush, QUIEN_ACCION, DIAS_SEGUIMIENTO,
  pagosPorConfirmar, pagosNoCuadra, pushRoberto, FORMAS_PAGO, DIAS_PAGO_ROJO, CONCEPTOS, FORMA_CREDITO, DIAS_CREDITO_ROJO,
  textoAutorizacion, telWhatsApp, registrarAutorizacion, requiereAutorizacion, LINEA_BASE_AUTORIZACION };
