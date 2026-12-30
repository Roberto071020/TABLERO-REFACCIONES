// ===================== "Descargar mis pendientes" (30-dic-2026) =====================
// Solicitud del equipo ("un botón para reporte en donde me permita exportar a Excel los siniestros con temas pendientes que
// me conciernan"), aprobada por Roberto para todos: cada quien baja SOLO lo suyo. Junta lo mismo que cada persona ve en su
// inicio (sus listas) y sus "Mis pendientes"; una fila por unidad, y en ESTATUS todo lo que le falta.
// Los de patio (rol tecnico) no entran: no ven expedientes.
const { partes } = require('./vehiculoPartes');
const COLUMNAS = [['UBICACIÓN', 13], ['COMPAÑÍA DE SEGUROS', 25], ['NÚMERO DE SINIESTRO', 24], ['MARCA', 14], ['TIPO', 20], ['MODELO', 10], ['COLOR', 14], ['PLACA', 13], ['VIN', 21], ['ESTATUS', 60]];

function ubicacionTexto(u){ return /^piso/i.test(u || '') ? 'En piso' : /^tr[aá]nsito/i.test(u || '') ? 'Circulando' : ''; }

function pendientesDe(db, usuario){
  const m = new Map();
  const add = (id, texto) => { if(!id || !texto) return; if(!m.has(id)) m.set(id, []); const l = m.get(id); if(!l.includes(texto)) l.push(texto); };
  const T = require('./taller');
  const orlando = (conValuacion = true) => {
    const d = require('./inicioOrlando').calcularInicioOrlando(db);
    d.reautorizar.filter(c => !c.con_daniela).forEach(c => add(c.siniestro_id, 'Fotos editadas para reautorizar: ' + (c.pieza_operacion || '')));
    d.revisar.forEach(x => add(x.siniestro_id, x.estado_revision_tecnica === 'en_revision' ? 'Terminar revisión' : 'Por revisar'));
    d.desarme.forEach(x => add(x.siniestro_id, 'Esperando desarme para terminar la revisión'));
    d.complementos.forEach(c => add(c.siniestro_id, 'Complemento por enviar: ' + (c.pieza_operacion || c.causa || '')));
    capturas(d, conValuacion);
    if(conValuacion){
      d.esperando.forEach(x => add(x.siniestro_id, 'Esperando respuesta de la aseguradora'));
      d.arrancar.forEach(x => add(x.siniestro_id, 'Autorizada: enviar expediente completo'));
    }
  };
  // Zurich ya capturada: el paso que falta (valuar) es de Orlando, no de Vanessa.
  const capturas = (d, valua = true) => d.captura.filter(x => valua || x.paso !== 'enviar' || x.valua_orlando !== true).forEach(x => add(x.siniestro_id, { excel:'Capturar en Excel', fotos:'Completar fotos y carpeta', enviar:'Enviar a valuación' }[x.paso]));
  const daniela = () => {
    const d = require('./inicioDaniela').calcularInicioDaniela(db);
    const n = new Map(), suma = (id, clase) => { const k = id + '|' + clase; n.set(k, (n.get(k) || 0) + 1); };
    d.recibir.forEach(u => u.piezas.forEach(() => suma(u.siniestro_id, 'por recibir')));
    d.vencidas.forEach(g => g.piezas.forEach(z => suma(z.siniestro_id, 'con fecha vencida')));
    d.viejas.forEach(z => suma(z.siniestro_id, 'con fecha vencida'));
    d.confirmar.forEach(g => g.piezas.forEach(z => suma(z.siniestro_id, 'con fecha por confirmar')));
    d.mal.forEach(z => suma(z.siniestro_id, 'mal surtida(s)'));
    n.forEach((c, k) => { const [id, clase] = k.split('|'); add(Number(id), `${c} pieza(s) ${clase}`); });
    d.pedidos_sin_piezas.forEach(p => add(p.siniestro_id, `Pedido ${p.pedido_numero} sin piezas capturadas`));
    d.reautorizaciones.forEach(c => add(c.siniestro_id, 'Orlando espera respuesta: ' + (c.con_daniela_nota || '')));
    d.autosurtido.forEach(a => add(a.siniestro_id, 'Autosurtido por cotizar'));
    d.correos.forEach(c => add(c.siniestro_id, 'Correo a proveedor por aprobar'));
  };
  const beto = () => {
    const ETAPA = { programado:'Sin iniciar', mecanica:'Mecánica', en_laminado:'Hojalatería', preparacion:'Preparación', pintura:'Pintura', armado:'Armado', pulido:'Pulido', lavado:'Lavado', detenido:'Detenida' };
    require('./panoramaBeto').calcularPanoramaBeto(db).forEach(x => add(x.id, x.reingreso_citado ? 'Reingreso citado: todavía no llega'
      : `${ETAPA[x.estado_produccion] || 'Sin iniciar'}: ${String(x.motivo || '').replace(/\.$/, '')}${x.fecha_entrega_prevista ? ' (entrega ' + String(x.fecha_entrega_prevista).slice(0, 10).split('-').reverse().join('/') + ')' : x.en_transito ? '' : ' (sin fecha de entrega)'}`));
    require('./calidadPendiente').unidadesPorRevisarCalidad(db).forEach(x => add(x.id, 'Terminada: falta revisar calidad'));
  };
  const alejandra = () => {
    require('./inicioAlejandra').calcularInicioAlejandra(db).tarjetas.forEach(t => add(t.id, t.motivo));
    if(T.rolesArmadoExtra.includes('atencion_cliente')) capturas(require('./inicioOrlando').calcularInicioOrlando(db));
  };
  const roberto = () => {
    const d = require('./inicioRoberto').calcularInicioRoberto(db, { alertas:false });
    d.devueltos.forEach(x => add(x.id, 'Expediente devuelto por Orlando: regresarlo a la aseguradora'));
    d.por_valuar.forEach(x => add(x.id, 'Por valuar'));
    d.esperando.forEach(x => add(x.id, x.vencida ? 'Esperando a la aseguradora (más de 3 días hábiles)' : 'Esperando a la aseguradora'));
    d.por_arrancar.forEach(x => add(x.id, 'Autorizada: enviar expediente completo'));
    d.complementos.forEach(x => add(x.id, 'Complemento por autorizar: ' + (x.pieza_operacion || x.causa || '')));
  };

  // Lo que se le cargó a mano o automático ("Mis pendientes") va primero.
  db.prepare(`SELECT siniestro_id, descripcion, fecha_limite FROM tareas WHERE responsable_id = ? AND siniestro_id IS NOT NULL AND estado IN ('pendiente','en_proceso')
    ORDER BY COALESCE(NULLIF(fecha_limite,''),'9999')`).all(usuario.id)
    .forEach(t => add(t.siniestro_id, String(t.descripcion || '').trim() + (t.fecha_limite ? ` (para el ${String(t.fecha_limite).slice(0, 10).split('-').reverse().join('/')})` : '')));
  const rol = usuario.rol_base || usuario.rol, pantallas = (T.pantallasJefe || {})[String(usuario.email || '').split('@')[0]];
  if(pantallas){ // Carolina en Pits Boca: revisión, patio y refacciones
    if(pantallas.includes('revision')) orlando(false);
    if(pantallas.includes('patio')) beto();
    if(pantallas.includes('refacciones')) daniela();
  } else if(rol === 'orlando') orlando();
  else if(rol === 'vanessa'){
    orlando(false); // las valuaciones de Zurich y ANA son solo de Orlando
    require('./mensajesClientes').listar(db).tarjetas.forEach(t => add(t.id, 'Mensaje al cliente: ' + (t.motivo || '')));
    require('./agendaRevisiones').porReprogramar(db).filter(a => !a.sin_marcar).forEach(a => add(a.siniestro_id, 'No llegó a su cita: reprogramar'));
  } else if(rol === 'operativo') daniela();
  else if(rol === 'beto') beto();
  else if(rol === 'atencion_cliente') alejandra();
  else if(['admin', 'jefe'].includes(rol)) roberto();
  return m;
}

function filas(db, usuario){
  const una = db.prepare('SELECT numero, aseguradora, vehiculo, anio_modelo, placas, vin, ubicacion FROM siniestros WHERE id = ?');
  const orden = { 'En piso':0, 'Circulando':1, '':2 };
  return [...pendientesDe(db, usuario)].map(([id, textos]) => {
    const s = una.get(id); if(!s) return null;
    const p = partes(s.vehiculo, s.anio_modelo);
    return [ubicacionTexto(s.ubicacion), s.aseguradora || '', s.numero || '', p.marca, p.tipo, p.modelo, p.color, String(s.placas || '').trim(), String(s.vin || '').trim(), textos.join('\n')];
  }).filter(Boolean).sort((a, b) => (orden[a[0]] - orden[b[0]]) || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
}
module.exports = { COLUMNAS, ubicacionTexto, pendientesDe, filas };
