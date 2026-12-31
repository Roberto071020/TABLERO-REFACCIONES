/* ===================== HELPERS ===================== */
function esc(s){
  if(s===null||s===undefined) return '';
  return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function fmtMoney(n){ return '$'+Number(n||0).toLocaleString('es-MX',{minimumFractionDigits:2}); }
function todayISO(){ return new Date().toISOString().slice(0,10); }
// Solicitud de Daniela (7-sep-2026): "Sin proveedor" deja de mostrarse como categoría del tablero -- ya
// no hay pestaña, filtro, contador ni opción de formulario dedicados a ella (InPart siempre vincula un
// proveedor; la categoría no correspondía al flujo real y generaba confusión). El VALOR internamente
// sigue existiendo tal cual (una pieza capturada a mano sin proveedor sigue guardando ese estatus, sin
// tocar nada de lo ya capturado) -- este helper solo cambia cómo se MUESTRA ese valor puntual, donde
// todavía haga falta un indicador (p. ej. una columna de estatus), sin presentarlo como una categoría.
function etiquetaEstatusPieza(estatus){ return estatus==='Sin proveedor' ? 'Por asignar' : estatus; }
// Reporte de Roberto (3-sep-2026): la Línea de tiempo (y otras pantallas con hora) mostraban los eventos
// 6 horas adelantados -- ej. algo que pasó a las 14:01 hora de CDMX se veía como "20:01". Causa: SQLite
// guarda datetime('now') en UTC crudo, sin marca de zona, y se imprimía tal cual en el navegador. México
// ya no tiene horario de verano (se eliminó en 2022), así que Ciudad de México es UTC-6 fijo todo el año.
// Este helper interpreta el string del servidor como UTC y lo muestra en hora de CDMX.
function fmtFechaHora(s){
  if(!s) return '';
  let iso = String(s).trim();
  if(!iso) return '';
  if(iso.includes(' ') && !iso.includes('T')) iso = iso.replace(' ', 'T');
  if(!/[zZ]|[+-]\d\d:?\d\d$/.test(iso)) iso += 'Z';
  const d = new Date(iso);
  if(isNaN(d.getTime())) return esc(s);
  return d.toLocaleString('es-MX', { timeZone:'America/Mexico_City', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:false });
}
// Punto 4 del documento PORTAL SC (Orlando, 8-sep-2026): "ideal que la nomenclatura de fecha sea en el
// formato día/mes/año." Varios campos de solo FECHA (sin hora) -- fecha_borrador_captura,
// excel_capturado_fecha, etc. -- venían de un <input type="date"> y se mostraban tal cual (AAAA-MM-DD,
// el formato nativo del input), nunca pasaban por un formateador. fmtFechaHora ya usa DD/MM/AAAA para
// fecha+hora; este helper hermano hace lo mismo pero solo con la fecha, sin inventar una hora que no
// existe para estos campos.
function fmtFecha(s){
  if(!s) return '';
  const str = String(s).trim();
  if(!str) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if(!m) return esc(str);
  return `${m[3]}/${m[2]}/${m[1]}`;
}
// Bandeja de WhatsApp (rama whatsapp-bandeja-manual): "antigüedad" de un mensaje pendiente -- cuánto
// tiempo lleva detectado, en un texto corto y legible, sin saturar la pantalla con una fecha completa.
function fmtAntiguedad(s){
  if(!s) return '';
  let iso = String(s).trim();
  if(!iso) return '';
  if(iso.includes(' ') && !iso.includes('T')) iso = iso.replace(' ', 'T');
  if(!/[zZ]|[+-]\d\d:?\d\d$/.test(iso)) iso += 'Z';
  const d = new Date(iso);
  if(isNaN(d.getTime())) return '';
  const minutos = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if(minutos < 1) return 'hace un momento';
  if(minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if(horas < 24) return `hace ${horas} h`;
  const dias = Math.round(horas / 24);
  return `hace ${dias} día${dias===1?'':'s'}`;
}
function uidLocal(){ return 'tmp'+Math.random().toString(36).slice(2); }
// Punto 3 del documento PORTAL SC (Orlando, 8-sep-2026): "los siniestros de MAPFRE, manejarlos sin la
// terminación ya sea 1, 2 o 3, solo los números que vienen en la ODA -- no habría forma de confundirse ya
// que los datos adicionales del auto (marca, tipo, color, placa, VIN) serían diferentes." Deliberadamente
// NO se recorta el número que se captura de forma automática: los números reales de MAPFRE son cadenas
// largas que legítimamente pueden terminar en 1, 2 o 3 como parte del número real (ver el ejemplo del
// seed: 4264105314000171) -- recortar a ciegas el último carácter corrompería números correctos. En vez
// de eso, se muestra un recordatorio junto al campo cuando la aseguradora es Mapfre, para que quien
// captura no agregue esa terminación por su cuenta; la protección real contra duplicados (mismo número
// base, otro vehículo) sigue siendo la validación de "ya existe un siniestro con ese número" que ya existe
// tanto en el alta como en la edición.
function actualizarHintMapfre(idSelectAseguradora, idHint){
  const sel = document.getElementById(idSelectAseguradora);
  const hint = document.getElementById(idHint);
  if(!sel || !hint) return;
  hint.style.display = sel.value === 'Mapfre' ? 'block' : 'none';
}

let currentUser = null;
const ASEGURADORAS = ['GNP','ANA','Inbursa','Allianz','La Latinoamericana','Mapfre','Afirme','Zurich'];


async function api(method, url, body, opts={}){
  const res = await fetch(url, {
    method, headers: body ? {'Content-Type':'application/json'} : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  const ct = res.headers.get('content-type')||'';
  if(ct.includes('application/json')) data = await res.json().catch(()=>null);
  // Bug reportado por Daniela: un 401 del propio login (contraseña incorrecta) se mostraba como
  // "Sesión expirada", ocultando el motivo real. Ese mensaje genérico solo aplica cuando SÍ había
  // una sesión iniciada y dejó de ser válida — nunca al intentar iniciar sesión por primera vez.
  if(res.status === 401 && !opts.esLogin){
    currentUser = null;
    renderLogin();
    throw new Error('Sesión expirada. Vuelve a iniciar sesión.');
  }
  if(!res.ok){
    const msg = (data && data.error) || ('Error ' + res.status);
    if(!opts.silent) toast(msg, 'error');
    const err = new Error(msg); err.data = data; err.status = res.status;
    throw err;
  }
  return data;
}

/* ===================== TOASTS (reemplaza alert/confirm bloqueantes — F-04) ===================== */
function toast(msg, type='info', ms=4500){
  const root = document.getElementById('toastRoot');
  const el = document.createElement('div');
  el.className = 'toast ' + (type==='error'?'error':type==='success'?'success':type==='warn'?'warn':'');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(()=>{ el.remove(); }, ms);
}
function confirmDialog(mensaje, { titulo='Confirmar', textoOk='Confirmar', peligro=false } = {}){
  return new Promise(resolve=>{
    showModal(`
      <h3>${esc(titulo)}</h3>
      <p>${esc(mensaje)}</p>
      <div class="modal-actions">
        <button class="btn secondary" id="cfDlgCancel">Cancelar</button>
        <button class="btn ${peligro?'danger':''}" id="cfDlgOk">${esc(textoOk)}</button>
      </div>
    `);
    document.getElementById('cfDlgCancel').onclick = ()=>{ closeModal(); resolve(false); };
    document.getElementById('cfDlgOk').onclick = ()=>{ closeModal(); resolve(true); };
  });
}
function showModal(html, wide=false){
  document.getElementById('modalRoot').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeModal()"><div class="modal ${wide?'wide':''}">${html}</div></div>`;
}
function closeModal(){ document.getElementById('modalRoot').innerHTML=''; }

/* ===================== Recarga automática con cada versión nueva (30-nov-2026) =====================
   Roberto: "Hazlo". Quien deja la pestaña abierta días se quedaba con la versión vieja (los datos sí se actualizaban,
   los cambios no). Cada 3 minutos y al volver a la pestaña se pregunta la versión publicada; si cambió, se avisa y se
   recarga. Si hay una ventana abierta (puede estar capturando algo), espera a que la cierre. La sesión no se pierde. */
let VERSION_CARGADA = null, RECARGA_PENDIENTE = false;
async function revisarVersion(){
  try{
    const r = await fetch('/api/version', { cache:'no-store' }); if(!r.ok) return;
    const { version } = await r.json();
    if(!VERSION_CARGADA){ VERSION_CARGADA = version; return; }
    if(version !== VERSION_CARGADA) RECARGA_PENDIENTE = true;
  }catch(e){ /* sin internet: se vuelve a intentar después */ }
  if(RECARGA_PENDIENTE && !document.querySelector('#modalRoot .overlay')){
    toast('Hay una versión nueva del tablero. Actualizando…', 'success');
    setTimeout(() => location.reload(), 1500);
  }
}
// Arranca solo ya con sesión iniciada (en la pantalla de acceso no hace falta).
let REVISION_VERSION_ACTIVA = false;
function iniciarRevisionVersion(){
  if(REVISION_VERSION_ACTIVA) return; REVISION_VERSION_ACTIVA = true;
  iniciarRefrescoAutomatico(); // 16-dic-2026
  revisarVersion();
  setInterval(revisarVersion, 3 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') revisarVersion(); });
}

/* ===================== Refresco automático y arrastrar archivos (16-dic-2026) =====================
   Orlando (correo "CAMBIOS SC CONTROL", 16-dic-2026), aprobado por Roberto:
   - "Realizar un refresh automático para que, cuando se tenga visible SC CONTROL en la computadora o celular, los cambios y
     notificaciones se vean reflejados sin necesidad de actualizar la página." -> cada 2 minutos (y en cuanto llega un aviso)
     se vuelve a pintar la pantalla actual, solo si está visible, sin ventana abierta y sin nadie escribiendo; se conserva
     la posición del scroll.
   - "que al momento de dar click en subir fotos, sea posible también hacer drag de archivos sobre el pop up, tanto para
     fotos como para archivos." -> en cualquier ventana con un campo de archivo, se pueden soltar los archivos encima. */
const REFRESCO_MS = 2 * 60 * 1000;
let REFRESCANDO = false, ULTIMO_REFRESCO = Date.now();
function sePuedeRefrescar(){
  if(document.visibilityState !== 'visible' || !currentUser) return false;
  if(document.querySelector('#modalRoot .overlay')) return false;
  const a = document.activeElement;
  if(a && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !['button','submit','checkbox','radio'].includes(a.type)))) return false;
  // Algo escrito sin guardar en la pantalla (campos con texto que no venía de origen)
  for(const el of document.querySelectorAll('#app input:not([type=hidden]):not([type=checkbox]):not([type=radio]), #app textarea')){
    if(el.value && el.value !== el.defaultValue) return false;
  }
  return true;
}
async function refrescoSuave(){
  if(REFRESCANDO || !sePuedeRefrescar()) return;
  REFRESCANDO = true;
  const y = window.scrollY;
  try{ await render(); window.scrollTo(0, y); ULTIMO_REFRESCO = Date.now(); }catch(e){}
  finally{ REFRESCANDO = false; }
}
let REFRESCO_ACTIVO = false;
function iniciarRefrescoAutomatico(){
  if(REFRESCO_ACTIVO) return; REFRESCO_ACTIVO = true;
  setInterval(() => { if(Date.now() - ULTIMO_REFRESCO >= REFRESCO_MS - 1000) refrescoSuave(); }, 30 * 1000);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible' && Date.now() - ULTIMO_REFRESCO > 30 * 1000) refrescoSuave(); });
  try{ navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', ev => { if(ev.data && ev.data.tipo === 'aviso') refrescoSuave(); }); }catch(e){}
}
// Arrastrar y soltar archivos sobre cualquier ventana que tenga un campo de archivo.
function campoArchivoDeVentana(){
  const root = document.querySelector('#modalRoot .modal'); if(!root) return null;
  const campos = Array.from(root.querySelectorAll('input[type=file]'));
  return campos.find(c => c.multiple && !c.hasAttribute('capture')) || campos.find(c => !c.hasAttribute('capture')) || campos[0] || null;
}
document.addEventListener('dragover', ev => {
  const campo = campoArchivoDeVentana(); if(!campo) return;
  ev.preventDefault();
  const m = document.querySelector('#modalRoot .modal'); if(m) m.classList.add('soltar-aqui');
});
document.addEventListener('dragleave', ev => {
  if(ev.relatedTarget) return;
  const m = document.querySelector('#modalRoot .modal'); if(m) m.classList.remove('soltar-aqui');
});
document.addEventListener('drop', ev => {
  const campo = campoArchivoDeVentana();
  const m = document.querySelector('#modalRoot .modal'); if(m) m.classList.remove('soltar-aqui');
  if(!campo) return;
  ev.preventDefault();
  let archivos = Array.from((ev.dataTransfer && ev.dataTransfer.files) || []);
  if(!archivos.length) return;
  const acepta = (campo.getAttribute('accept') || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  if(acepta.length) archivos = archivos.filter(f => acepta.some(a => a === 'image/*' ? /^image\//.test(f.type) : a.startsWith('.') ? f.name.toLowerCase().endsWith(a) : f.type === a));
  if(!archivos.length){ toast('Ese tipo de archivo no se puede subir aquí.', 'error'); return; }
  if(!campo.multiple) archivos = archivos.slice(0, 1);
  const dt = new DataTransfer(); archivos.forEach(f => dt.items.add(f));
  campo.files = dt.files;
  campo.dispatchEvent(new Event('change', { bubbles: true }));
  toast(`${archivos.length} archivo${archivos.length === 1 ? '' : 's'} agregado${archivos.length === 1 ? '' : 's'}.`, 'success');
});

/* ===================== LOGIN ===================== */
function renderLogin(){
  document.getElementById('topHeader').classList.add('hidden');
  document.getElementById('footerNote').classList.add('hidden');
  document.getElementById('app').innerHTML = '';
  document.getElementById('loginRoot').innerHTML = `
  <div class="login-wrap">
    <div class="login-card">
      <img class="login-logo" src="/img/logo.png" alt="Servicio Cristian">
      <h2>Servicio Cristian</h2>
      <p class="subtle">Tablero de Seguimiento de Refacciones</p>
      <div class="field"><label>Usuario o correo</label><input id="loginEmail" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ej. marco.cobos"></div>
      <div class="field"><label>Contraseña</label><input id="loginPass" type="password" onkeydown="if(event.key==='Enter')hacerLogin()"></div>
      <div class="field errmsg" id="loginError"></div>
      <button class="btn" style="width:100%" onclick="hacerLogin()">Entrar</button>
    </div>
  </div>`;
}
async function hacerLogin(){
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPass').value;
  try{
    const r = await api('POST','/api/auth/login', { email, password }, { silent:true, esLogin:true });
    currentUser = r.user;
    document.getElementById('loginRoot').innerHTML = '';
    document.getElementById('topHeader').classList.remove('hidden');
    document.getElementById('footerNote').classList.remove('hidden');
    document.getElementById('userChip').textContent = currentUser.nombre;
    aplicarMiPantalla(); // 27-nov-2026
    iniciarRevisionVersion(); // 30-nov-2026
    goTo('inicio');
  }catch(e){
    document.getElementById('loginError').textContent = e.message;
  }
}
async function hacerLogout(){
  await api('POST','/api/auth/logout');
  currentUser = null;
  document.body.removeAttribute('data-tema'); document.body.removeAttribute('data-letra'); MIPANT = null; // 27-nov-2026
  renderLogin();
}
/* ===================== Mi pantalla (27-nov-2026) =====================
   Roberto: "¿Podríamos agregar algunos fondos o temas?" y "no van a identificar que desde [un engrane] pueden personalizar
   su pantalla" -> botón con texto "🎨 Mi pantalla" en el encabezado y una tarjeta en el inicio hasta que elijan o digan
   "Ahora no". Solo personal de oficina (el de patio no). Tema y letra se guardan por persona (server/routes/miPantalla.js). */
let MIPANT = null;
const MP_TEMAS = [
  { k:'claro', n:'Claro', fondo:'#f8fafc', boton:'#2563eb', texto:'#1e293b' },
  { k:'oscuro', n:'Oscuro', fondo:'#0b1220', boton:'#3b82f6', texto:'#e5e7eb' },
  { k:'cristian', n:'Servicio Cristian', fondo:'#fdf2f2', boton:'#b91c1c', texto:'#3b0d0d' },
  { k:'mar', n:'Mar', fondo:'#eef6fb', boton:'#0369a1', texto:'#0c2d48' },
  { k:'bosque', n:'Bosque', fondo:'#eff7f1', boton:'#15803d', texto:'#0f2e1a' },
  { k:'lavanda', n:'Lavanda', fondo:'#f5f1fb', boton:'#6d28d9', texto:'#2a1650' },
];
const MP_LETRAS = [['normal','Normal'], ['grande','Grande'], ['muy_grande','Muy grande']];
function puedePersonalizar(){ return !!(currentUser && currentUser.rol !== 'tecnico'); }
function ponerMiPantalla(p){
  document.body.setAttribute('data-tema', p.tema || 'claro');
  document.body.setAttribute('data-letra', p.letra || 'normal');
}
async function aplicarMiPantalla(){
  const b = document.getElementById('btnMiPantalla');
  if(b) b.classList.toggle('hidden', !puedePersonalizar());
  if(!puedePersonalizar()){ ponerMiPantalla({}); return; }
  try{ MIPANT = await api('GET', '/api/mi-pantalla', null, { silent:true }); ponerMiPantalla(MIPANT); }catch(e){}
  if(MIPANT && !MIPANT.elegida && state.view === 'inicio') render();
}
// 30-dic-2026 (solicitud del equipo; Roberto lo quiso para todos): Excel con las unidades donde tengo algo pendiente.
function botonExcelPendientes(){
  if(!currentUser || ['tecnico','consulta'].includes(currentUser.rol)) return '';
  return `<a class="btn secondary" style="display:block;text-align:center;text-decoration:none;margin:10px 0 14px;" href="/api/mis-pendientes/excel" download>📊 Descargar mis pendientes (Excel)</a>`;
}
function tarjetaMiPantalla(){
  if(!puedePersonalizar() || !MIPANT || MIPANT.elegida) return '';
  return `<div class="section" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;border:2px dashed var(--azul-claro);">
    <div style="font-size:28px;">🎨</div>
    <div style="flex:1;min-width:180px;"><b>Nuevo: elige el color de tu pantalla</b><div class="subtle">Puedes cambiar el tema y el tamaño de la letra. Lo encuentras siempre arriba en "🎨 Mi pantalla".</div></div>
    <div style="display:flex;gap:6px;"><button class="btn" onclick="abrirMiPantalla()">Elegir</button><button class="btn ghost" onclick="guardarMiPantalla({}, true)">Ahora no</button></div>
  </div>`;
}
function abrirMiPantalla(){
  const p = MIPANT || { tema:'claro', letra:'normal' };
  showModal(`<h3 style="margin-top:0;">🎨 Mi pantalla</h3>
    <p class="subtle" style="margin-top:-4px;">Toca un tema para probarlo. Los avisos rojo, ámbar y verde se ven igual en todos.</p>
    <div class="mp-temas">${MP_TEMAS.map(t => `<button class="mp-tema ${p.tema === t.k ? 'sel' : ''}" onclick="guardarMiPantalla({ tema:'${t.k}' })">
      <div class="mp-muestra" style="background:${t.fondo};color:${t.texto};"><b style="font-size:12px;">Hola 👋</b><span style="background:${t.boton};">Botón</span></div>
      <div style="margin-top:6px;font-weight:600;font-size:13px;">${p.tema === t.k ? '✔ ' : ''}${esc(t.n)}</div></button>`).join('')}</div>
    <p style="margin:14px 0 6px;"><b>Tamaño de letra</b></p>
    <div class="mp-letras">${MP_LETRAS.map(([k, n]) => `<button class="btn ${p.letra === k ? '' : 'secondary'}" onclick="guardarMiPantalla({ letra:'${k}' })">${p.letra === k ? '✔ ' : ''}${n}</button>`).join('')}</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal(); render();">Listo</button></div>`);
}
async function guardarMiPantalla(cambio, ahoraNo){
  try{
    MIPANT = await api('PATCH', '/api/mi-pantalla', cambio);
    ponerMiPantalla(MIPANT);
    if(ahoraNo){ toast('Cuando quieras, está arriba en "🎨 Mi pantalla".', 'success'); render(); }
    else abrirMiPantalla();
  }catch(e){}
}
function abrirCambiarPassword(){
  showModal(`
    <h3>Cambiar contraseña</h3>
    <div class="field"><label>Contraseña actual</label><input id="pwActual" type="password"></div>
    <div class="field"><label>Contraseña nueva (mínimo 8 caracteres)</label><input id="pwNueva" type="password"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarPassword()">Guardar</button></div>
  `);
}
async function guardarPassword(){
  const actual = document.getElementById('pwActual').value;
  const nueva = document.getElementById('pwNueva').value;
  try{
    await api('PATCH','/api/auth/password', { actual, nueva });
    toast('Contraseña actualizada.', 'success');
    closeModal();
  }catch(e){}
}

/* ===================== ESTADO / NAV ===================== */
let state = { view:'inicio', siniestroId:null, proveedorId:null, subtabSiniestro:'pedidos', filtros:{}, filtrosHistorial:{}, whatsappSubview:'pendientes', whatsappQ:'' };

// Triage documento de Daniela (DEF-023/REQ-022): traducir los códigos internos de auditoría a texto
// legible en la línea de tiempo, en vez de mostrar el nombre técnico crudo (alta_carga_masiva, etc.).
const LABEL_ACCION = {
  alta: 'Alta', edicion: 'Edición', eliminacion: 'Eliminación', restauracion: 'Restaurado desde papelera',
  sustitucion: 'Archivo sustituido', cierre: 'Cierre', cierre_automatico: 'Cierre automático',
  alta_carga_masiva: 'Alta por carga masiva (Inpart)', actualizacion_carga_masiva: 'Actualizado por carga masiva (Inpart)',
  archivado_automatico: 'Archivado automático (90 días sin movimiento)', desarchivado_manual: 'Reactivado manualmente',
  completado_desde_libreta: 'Datos completados desde la libreta', automatico: 'Cambio automático del sistema',
  cambio_por_incidencia: 'Cambio por incidencia registrada', entrega_proveedor: 'Marcada como entregada por el proveedor',
  recepcion_fisica: 'Recepción física confirmada', entrega_registrada: 'Entrega al cliente registrada',
  incidencia_registrada: 'Incidencia registrada', respuesta_registrada: 'Respuesta del proveedor registrada',
  correo_aprobado: 'Correo aprobado (borrador/sandbox)', correo_descartado: 'Correo descartado',
  exclusion_temporal: 'Proveedor excluido de un envío puntual', reversion: 'Carga masiva revertida',
  login: 'Inicio de sesión', logout: 'Cierre de sesión', password_reseteada_por_admin: 'Contraseña reseteada por administrador',
  fusion: 'Unidades duplicadas juntadas', no_reparar: 'Unidad marcada como "No reparar"', retirada_taller: 'Unidad retirada del taller', archivado_con_motivo: 'Unidad archivada' // 27-nov-2026
};
const LABEL_CAMPO = {
  estatus_operativo: 'Estatus operativo', estatus_inpart: 'Estatus Inpart', fecha_prevista: 'Fecha promesa',
  vehiculo: 'Vehículo', placas: 'Placas', vin: 'VIN', proveedor_id: 'Proveedor', precio: 'Precio', estatus: 'Estatus'
};
// Triage documento de Daniela (DEF-024/REQ-020): semáforo visual de completitud por sección.
function renderSemaforo(sem){
  if(!sem) return '';
  const COLOR = { completo:'verde', en_proceso:'ambar', pendiente:'gris' };
  const LABEL = { admision:'Admisión', expediente:'Expediente', valuacion:'Valuación', produccion:'Producción', calidad:'Calidad' };
  return Object.entries(sem).map(([k,v])=>`<span class="badge ${COLOR[v]||'gris'}" title="${LABEL[k]}: ${v.replace('_',' ')}">${LABEL[k]}</span>`).join(' ');
}
// Hallazgo M-05 (Informe Daniela): las bandejas propias de refacciones (Kanban, Incidencias, Lista
// maestra, Piezas recibidas) se veían en el menú de TODOS los roles, aunque Orlando/Vanessa/Beto/Alejandra
// tienen sus propias pestañas dedicadas y nunca las usan -- se acotan a quien realmente las opera.
const TABS = [
  {k:'inicio', label:'Inicio'},
  {k:'clientes', label:'Clientes', roles:['atencion_cliente','admin']},
  {k:'pendientes-hoy', label:'Pendientes de hoy', roles:['atencion_cliente','admin','jefe']},
  // 18-nov-2026 (Roberto): unidades entregadas con algo pendiente (vale). Toda la oficina y Beto las pueden cerrar.
  {k:'particulares', label:'Particulares', roles:['beto','atencion_cliente','operativo','admin','jefe']}, // 24-nov-2026
  {k:'agenda', label:'📅 Agenda de revisiones', roles:['orlando','atencion_cliente','admin','jefe','vanessa','operativo']}, // 12-dic-2026; Vanessa y Dani desde el 23-dic (reprogramar)
  {k:'vales', label:'Entregadas con pendiente', roles:['atencion_cliente','operativo','orlando','vanessa','beto','admin','jefe']},
  {k:'kanban', label:'Kanban', roles:['operativo','admin','jefe']},
  {k:'autosurtidos', label:'Autosurtidos', roles:['operativo','admin','jefe']},
  {k:'incidencias', label:'Incidencias', roles:['operativo','admin','jefe']},
  {k:'correos', label:'Correos pendientes', roles:['operativo','admin']},
  {k:'lista', label:'Lista maestra', roles:['operativo','admin','jefe']},
  // Depuración SC Control (31-ago-2026, autorizado por Roberto): expedientes Cerrados salen de
  // inmediato de las bandejas operativas (ver PATCH /:id y /:id/cerrar); esta pantalla es el punto de
  // acceso explícito a ese historial completo, sin límite de 90 días, para consultas de garantía o
  // quejas posteriores que pida la aseguradora.
  {k:'historial', label:'Historial / Terminados', roles:['atencion_cliente','operativo','admin','jefe']},
  {k:'recibidas', label:'Piezas recibidas', roles:['operativo','admin','jefe']},
  {k:'proveedores', label:'Proveedores', roles:['operativo','admin','jefe']},
  {k:'carga', label:'Carga masiva', roles:['operativo','admin']},
  {k:'tecnica', label:'Revisión técnica', roles:['orlando','vanessa','admin','jefe']},
  {k:'expediente', label:'Armado de expediente', roles:['vanessa','orlando','admin','jefe']},
  {k:'valuacion', label:'Valuación / autorización', roles:['orlando','admin','jefe'], sinSupervisa:true}, // 3-dic-2026: valuar es de Roberto
  {k:'produccion', label:'Producción', roles:['beto','admin','jefe']},
  // 16-dic-2026 (Orlando, aprobado por Roberto): agenda de citas a reparación, visible para todos.
  {k:'citas', label:'Citas a reparación', roles:['admin','jefe','operativo','atencion_cliente','orlando','vanessa','beto']},
  {k:'calidad', label:'Calidad / entrega', roles:['beto','orlando','vanessa','atencion_cliente','admin','jefe']},
  {k:'reglas', label:'Reglas', roles:['admin','jefe']},
  {k:'respaldos', label:'Respaldos', roles:['admin']},
  // Bandeja manual asistida de WhatsApp (rama whatsapp-bandeja-manual, 14-sep-2026): abierta a TODOS los
  // usuarios autenticados para consultar pendientes/historial -- el envío/confirmación en sí ya se acota
  // por rol dentro de la propia vista (whatsappBandeja.ROLES_ENVIO en el backend), no aquí en el menú.
  // 3-dic-2026. Roberto vio "cero mensajes pendientes" aquí mientras Alejandra tenía 38 avisos por mandar: esta bandeja es
  // el piloto de septiembre (apagado, sin mensajes). Los avisos reales viven en el inicio de Alejandra y en las alertas
  // de Roberto. Se oculta del menú (roles vacío); el código se queda por si se retoma.
  {k:'whatsapp', label:'WhatsApp', roles:[]}
];
// Contador discreto de pendientes junto al acceso de "WhatsApp" en el menú general -- se actualiza en
// segundo plano (no bloquea el render de las pestañas) y se vuelve a pedir cada vez que se navega.
let whatsappPendientesBadge = null;
async function actualizarBadgeWhatsapp(){
  if(!currentUser) return;
  try{
    const r = await api('GET','/api/whatsapp-manual/resumen', null, { silent:true });
    whatsappPendientesBadge = r.pendientes;
  }catch(e){ /* silencioso: un contador que no cargó no debe interrumpir el resto del tablero */ }
  const nav = document.getElementById('mainTabs');
  if(nav) renderTabs();
}
function renderTabs(){
  // Personal de patio (rol 'tecnico', 9-nov-2026): por ahora solo registra su entrada -- sin menú, búsqueda ni "+ Nuevo".
  const esTecnico = !!(currentUser && currentUser.rol === 'tecnico');
  document.querySelectorAll('.search-box, button[onclick="openNuevoMenu()"]').forEach(el => { el.style.display = esTecnico ? 'none' : ''; });
  // 3-dic-2026: la supervisora (Daniela) ve lo de 'jefe' y también lo de su rol de base ('operativo').
  // 16-dic-2026: Orlando cubre el área de proveedores de Dani hasta el 31-dic (server/periodoRemoto.js, cubreProveedores).
  const CUBRE_PROV = ['proveedores','recibidas','incidencias','correos','carga'];
  const visibles = esTecnico ? [] : TABS.filter(t=> !(t.sinSupervisa && currentUser && currentUser.supervisa) && (!t.roles || (currentUser && (t.roles.includes(currentUser.rol) || (currentUser.rol_base && t.roles.includes(currentUser.rol_base)) || (currentUser.cubre_proveedores && CUBRE_PROV.includes(t.k))))));
  document.getElementById('mainTabs').innerHTML = visibles.map(t=>
    `<button class="${state.view===t.k?'active':''}" onclick="goTo('${t.k}')">${t.label}${t.k==='whatsapp' && whatsappPendientesBadge?` <span class="badge-count">${whatsappPendientesBadge}</span>`:''}</button>`).join('') +
    `<button onclick="abrirCambiarPassword()" title="Cambiar contraseña">🔒</button>`;
}
// 25-nov-2026. Roberto: "¿Porque tarda tanto cuando selecciono menú?" -> no tardaba: en el celular el menú se quedaba
// abierto (renderTabs() cambia el contenido del <nav> pero NO le quita la clase "open") y, como el encabezado es fijo,
// la lista tapaba la pantalla que ya había cargado. Al elegir una opción se cierra el menú y se sube al inicio.
function cerrarMenuMovil(){
  const nav = document.getElementById('mainTabs');
  if(nav) nav.classList.remove('open');
}
function goTo(view){ if(view==='inicio'){ state.resumenCompleto=false; BETO_FILTRO=null; } cerrarMenuMovil(); window.scrollTo(0, 0); state.view=view; state.siniestroId=null; state.proveedorId=null; render(); }
// Hallazgo de Daniela (26-ago-2026): el menu ocupaba casi toda la pantalla en movil. Se colapsa
// detras de un boton "Menu" (ver CSS .nav-toggle / nav.tabs.open) y se cierra solo al navegar, porque
// renderTabs() reconstruye el <nav> desde cero sin la clase "open" en cada render().
function toggleMenuMovil(){
  const nav = document.getElementById('mainTabs');
  if(nav) nav.classList.toggle('open');
}
function goSiniestro(id){
  cerrarMenuMovil();
  if(state.view !== 'siniestro') state.origenSiniestro = state.view;
  state.view='siniestro'; state.siniestroId=id; state.subtabSiniestro='pedidos'; render();
}
function goProveedor(id){ cerrarMenuMovil(); state.view='proveedor'; state.proveedorId=id; render(); }
function setSubtabSiniestro(tab){ state.subtabSiniestro = tab; render(); }
function setFiltroListaMaestra(campo, valor){ state.filtros[campo] = valor; state.filtros.page = 1; render(); }
function setFiltroQLive(valor){ state.filtros.q = valor; }


async function doGlobalSearch(){
  const q = document.getElementById('globalSearch').value.trim();
  if(!q) return;
  const r = await api('GET','/api/reportes/buscar?q='+encodeURIComponent(q));
  // F-20: se muestra una LISTA agrupada de coincidencias, nunca se abre automáticamente la primera.
  showModal(`
    <h3>Resultados para "${esc(q)}"</h3>
    <p class="subtle">Tipo detectado si fuera número: ${esc(r.tipoDetectado)} (regla R-02)</p>
    <div class="results-group"><h4>Siniestros (${r.siniestros.length})</h4>
      ${r.siniestros.length===0?'<div class="empty">Sin coincidencias.</div>':r.siniestros.map(s=>`<div class="result-item" onclick="closeModal();goSiniestro(${s.id})"><b>${esc(s.numero)}</b> · ${esc(s.aseguradora)} · ${esc(s.vehiculo||'')} · ${esc(s.placas||'')}${s.vin?' · VIN '+esc(s.vin):''}</div>`).join('')}
    </div>
    <div class="results-group"><h4>Pedidos (${r.pedidos.length})</h4>
      ${r.pedidos.length===0?'<div class="empty">Sin coincidencias.</div>':r.pedidos.map(p=>`<div class="result-item" onclick="closeModal();goSiniestro(${p.siniestro_id})"><b>${esc(p.numero)}</b> · siniestro ${esc(p.siniestro_numero)}</div>`).join('')}
    </div>
    <div class="results-group"><h4>Proveedores (${r.proveedores.length})</h4>
      ${r.proveedores.length===0?'<div class="empty">Sin coincidencias.</div>':r.proveedores.map(pv=>`<div class="result-item" onclick="closeModal();goProveedor(${pv.id})"><b>${esc(pv.razon_social)}</b> · ${esc(pv.correo||'')}${pv.contacto?' · '+esc(pv.contacto):''}</div>`).join('')}
    </div>
    <div class="results-group"><h4>Piezas (${r.piezas.length})</h4>
      ${r.piezas.length===0?'<div class="empty">Sin coincidencias.</div>':r.piezas.map(z=>`<div class="result-item" onclick="closeModal();goSiniestro(${z.siniestro_id})"><b>${esc(z.descripcion)}</b>${z.numero_parte?' · N.P. '+esc(z.numero_parte):''} · siniestro ${esc(z.siniestro_numero)} · pedido ${esc(z.pedido_numero)} · ${esc(etiquetaEstatusPieza(z.estatus))}</div>`).join('')}
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `, true);
}

/* ===================== RENDER PRINCIPAL ===================== */
// 23-nov-2026. Roberto: "¿porque despues de marcar algún cambio en el tablero me regresa a la parte superior de la
// pantalla?" -> render() ponía "Cargando…" (página corta) y el navegador perdía la posición. Si se vuelve a dibujar la
// MISMA pantalla (después de guardar algo), se deja lo anterior mientras carga y se regresa al mismo lugar, con las
// secciones que estaban abiertas. Al cambiar de pantalla sigue empezando arriba.
let RENDER_CLAVE = null;
async function render(){
  renderTabs();
  const app = document.getElementById('app');
  const clave = [state.view, state.siniestroId || '', state.proveedorId || ''].join('|');
  const mismaPantalla = clave === RENDER_CLAVE && app.innerHTML.trim() !== '';
  RENDER_CLAVE = clave;
  const scrollPrevio = mismaPantalla ? window.scrollY : 0;
  const abiertas = mismaPantalla ? [...app.querySelectorAll('details[id][open]')].map(d => d.id) : [];
  if(!mismaPantalla) app.innerHTML = '<div class="empty">Cargando…</div>';
  if(await bloqueoEntrada(app)){ RENDER_CLAVE = null; return; }
  try{
    if(['inicio','clientes-ale','refacciones-dani','mensajes-clientes'].includes(state.view)) await cargarUbicaciones(); // 30-dic-2026
    if(state.view==='inicio') app.innerHTML = tarjetaMiPantalla() + await bloqueMisPendientes() + botonExcelPendientes() + await viewInicio(); // 27-nov-2026: tarjeta "elige tu pantalla"; 9-dic-2026: mis pendientes
    else if(state.view==='clientes') app.innerHTML = await viewClientes();
    else if(state.view==='pendientes-hoy') app.innerHTML = await viewPendientesHoy();
    else if(state.view==='vales') app.innerHTML = await viewVales();
    else if(state.view==='particulares') app.innerHTML = await viewParticulares();
    else if(state.view==='agenda') app.innerHTML = await viewAgenda(); // 12-dic-2026
    // 3-dic-2026: Daniela desde casa (15-31 dic): Beto y Ale revisan piezas; Dani atiende los avisos a clientes.
    else if(state.view==='revision-piezas') app.innerHTML = `<button class="btn ghost small" onclick="goTo('inicio')">← Volver a mi inicio</button>` + await viewRevisionPiezas(null);
    else if(state.view==='citas') app.innerHTML = await viewCitasReparacion(); // 16-dic-2026
    else if(state.view==='refacciones-dani') app.innerHTML = `<button class="btn ghost small" onclick="goTo('inicio')">← Volver a mi inicio</button>${ayudaRefaccionesInpart()}` + await viewInicioDaniela(); // 16-dic-2026
    else if(state.view==='mensajes-clientes') app.innerHTML = `<button class="btn ghost small" onclick="goTo('inicio')">← Volver a mi inicio</button>` + await viewMensajesClientes(); // 16-dic-2026
    else if(state.view==='clientes-ale') app.innerHTML = `<button class="btn ghost small" onclick="goTo('inicio')">← Volver a mi inicio</button>` + await viewInicioAlejandra();
    else if(state.view==='kanban') app.innerHTML = await viewKanban();
    else if(state.view==='autosurtidos') app.innerHTML = await viewAutosurtidos();
    else if(state.view==='ov-pendientes-revision') app.innerHTML = await viewOvPendientesRevision();
    else if(state.view==='incidencias') app.innerHTML = await viewIncidencias();
    else if(state.view==='lista') app.innerHTML = await viewLista();
    else if(state.view==='historial') app.innerHTML = await viewHistorial();
    else if(state.view==='recibidas') app.innerHTML = await viewPiezasRecibidas();
    else if(state.view==='proveedores') app.innerHTML = await viewProveedores();
    else if(state.view==='proveedor') app.innerHTML = await viewProveedorDetalle(state.proveedorId);
    else if(state.view==='correos') app.innerHTML = await viewCorreos();
    else if(state.view==='carga') app.innerHTML = await viewCargaMasiva();
    else if(state.view==='tecnica') app.innerHTML = await viewTecnica();
    else if(state.view==='expediente') app.innerHTML = await viewExpediente();
    else if(state.view==='valuacion') app.innerHTML = await viewValuacion();
    else if(state.view==='produccion') app.innerHTML = await viewProduccion();
    else if(state.view==='calidad') app.innerHTML = await viewCalidad();
    else if(state.view==='reglas') app.innerHTML = viewReglas();
    else if(state.view==='respaldos') app.innerHTML = await viewRespaldos();
    else if(state.view==='whatsapp') app.innerHTML = await viewWhatsapp();
    else if(state.view==='siniestro') app.innerHTML = await viewSiniestro(state.siniestroId);
  }catch(e){
    if(e.message !== 'Sesión expirada. Vuelve a iniciar sesión.') app.innerHTML = `<div class="empty">No se pudo cargar la vista: ${esc(e.message)}</div>`;
  }
  if(mismaPantalla){
    for(const id of abiertas){ const d = document.getElementById(id); if(d && d.tagName === 'DETAILS') d.open = true; }
    window.scrollTo(0, scrollPrevio);
  }
  actualizarBadgeWhatsapp(); // en segundo plano, no bloquea el render ya mostrado.
}

/* ===================== REGISTRO DE ENTRADA (9-nov-2026) =====================
   Roberto: "que el personal registre su entrada en SC Control; con esto los obligo a abrirlo desde que llegan".
   Mientras la persona no registre su entrada del día, el tablero solo le muestra esta pantalla (en celular y
   en computadora). Se registra desde el celular: foto en ese momento + ubicación dentro del taller. */
let ENTRADA = { fecha: null, ok: false, info: null };
async function bloqueoEntrada(app){
  // 3-dic-2026: la supervisora (Daniela) cuenta como 'jefe' para permisos pero sí registra su entrada.
  // 14-dic-2026: 'jefe' ya no se exenta aquí; decide el servidor (en Pits Boca Carolina y Juan José sí registran, Roberto:
  // "necesito que aquí todos registren su entrada menos yo"; en Servicio Cristian el servidor sigue exentando a 'jefe').
  if(!currentUser || (currentUser.rol === 'admin' && !currentUser.supervisa)) return false;
  const hoy = hoyLocalISO();
  if(ENTRADA.fecha === hoy && ENTRADA.ok) return false;
  let e;
  try{ e = await api('GET', '/api/asistencia/estado', null, { silent: true }); }catch(err){ return false; } // si falla, no se bloquea el trabajo
  ENTRADA = { fecha: hoy, ok: !e.requiere || e.registrado, info: e };
  if(ENTRADA.ok) return false;
  document.getElementById('mainTabs').innerHTML = '';
  app.innerHTML = vistaRegistroEntrada(e);
  return true;
}
function vistaRegistroEntrada(e){
  const nombre = esc(((currentUser && currentUser.nombre) || '').split(' ')[0]);
  const saludo = new Date().getHours() < 12 ? 'Buenos días' : 'Buenas tardes';
  if(!esCelular()) return `<div class="section" style="max-width:520px;margin:30px auto;text-align:center;padding:26px;">
      <h2 style="margin-top:0;">${saludo}, ${nombre} 👋</h2>
      <p style="font-size:17px;">Primero registra tu entrada <b>desde tu celular</b>:</p>
      <ol style="text-align:left;font-size:16px;line-height:1.6;max-width:380px;margin:0 auto 18px;">
        <li>Abre SC Control en tu celular.</li><li>Presiona <b>"Registrar mi entrada"</b> y tómate la foto.</li><li>Regresa aquí y presiona el botón de abajo.</li></ol>
      <button class="btn" style="font-size:17px;padding:12px 22px;" onclick="ENTRADA.fecha=null;render();">Ya me registré</button>
    </div>`;
  return `<div class="section" style="max-width:520px;margin:24px auto;text-align:center;padding:26px;">
      <h2 style="margin-top:0;">${saludo}, ${nombre} 👋</h2>
      <p style="font-size:17px;margin-bottom:20px;">Registra tu entrada para empezar el día.</p>
      <button id="btnEntrada" class="btn" style="font-size:20px;padding:16px 26px;width:100%;" onclick="document.getElementById('fotoEntrada').click()">📸 Registrar mi entrada</button>
      <input id="fotoEntrada" type="file" accept="image/*" capture="user" style="display:none;" onchange="enviarEntrada(this)">
      <p class="subtle" style="margin-top:14px;">${e.remoto ? '🏠 Estos días registras tu entrada desde casa: solo se toma la foto.' : 'Se toma una foto y se revisa que estés en el taller.'}<br>La entrada es a las ${esc(e.hora_entrada || '9:00')}${e.tolerancia ? ` (tolerancia hasta las ${esc(e.tolerancia)})` : ''}.</p>
      <div id="msgEntrada" style="margin-top:10px;"></div>
    </div>`;
}
function ubicacionActual(){
  return new Promise((ok, mal) => {
    if(!navigator.geolocation) return mal(new Error('Tu celular no permite compartir la ubicación.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }),
      err => mal(new Error(err.code === 1 ? 'Necesitas permitir la ubicación para SC Control (en los ajustes del navegador) y volver a intentar.' : 'No se pudo obtener tu ubicación. Revisa que la ubicación esté activada y vuelve a intentar.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}
function fotoReducida(archivo){
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la foto. Vuelve a tomarla.')); };
    img.src = url;
  });
}
async function enviarEntrada(input){
  const archivo = input.files && input.files[0]; input.value = '';
  if(!archivo) return;
  const msg = document.getElementById('msgEntrada'), btn = document.getElementById('btnEntrada');
  const aviso = (t, color) => { msg.innerHTML = `<div class="badge ${color}" style="white-space:normal;font-size:15px;padding:8px 12px;">${esc(t)}</div>`; };
  // 3-dic-2026: Daniela desde casa (15-31 dic): sin ubicación, solo la foto.
  const remoto = !!(ENTRADA && ENTRADA.info && ENTRADA.info.remoto);
  btn.disabled = true; aviso(remoto ? 'Registrando…' : 'Revisando tu ubicación…', 'azul');
  try{
    const [foto, ubi] = await Promise.all([fotoReducida(archivo), remoto ? Promise.resolve({}) : ubicacionActual()]);
    const r = await api('POST', '/api/asistencia/entrada', { ...ubi, foto }, { silent: true });
    ENTRADA = { fecha: hoyLocalISO(), ok: true, info: null };
    if(r.retardo){ toast(`Entrada registrada a las ${r.hora}.`, 'info'); render(); }
    else mostrarFestejoEntrada(r); // al cerrar el festejo se abre su pantalla normal

  }catch(e){
    aviso(e.message, 'rojo'); btn.disabled = false;
  }
}
// Festejo al llegar a tiempo (9-nov-2026, Roberto: "todo lo que motive al personal"). Reconocer al que llega
// temprano en lugar de regañar al que llega tarde: confeti, su hora, su racha de días a tiempo y una frase del día.
const FRASES_ENTRADA = [
  'El primero en llegar marca el ritmo del taller.',
  'Un buen día de trabajo empieza a tiempo.',
  'La puntualidad también es calidad.',
  'Los clientes notan cuando un equipo llega listo.',
  'Hoy es un buen día para entregar a tiempo.',
  'Constancia hoy, resultados mañana.',
  'Un equipo puntual es un equipo confiable.',
  'Llegar a tiempo es la primera tarea bien hecha del día.',
  'Las grandes reparaciones empiezan con un buen arranque.',
  'Tu ejemplo cuenta: gracias por llegar a tiempo.',
];
function mensajeRacha(n){
  if(n >= 30) return `🏆 ${n} días seguidos a tiempo. ¡Eres ejemplo para todo el taller!`;
  if(n >= 20) return `🔥 ${n} días seguidos a tiempo. ¡Imparable!`;
  if(n >= 10) return `🔥 ${n} días seguidos a tiempo. ¡Dos semanas completas!`;
  if(n >= 5) return `🔥 ${n} días seguidos a tiempo. ¡Semana completa!`;
  if(n >= 2) return `🔥 ${n} días seguidos a tiempo. ¡No la rompas!`;
  return '🔥 Hoy empieza tu racha. ¡Mañana van 2!';
}
/* ---- Más festejo al llegar a tiempo (12-nov-2026) ----
   Roberto: "les agradó el tema del confeti cuando llegan a tiempo y lo comentaron" -> "Ármalo si es que no tiene
   contras": medallas por racha, sonido, voz que los saluda por su nombre, festejo especial al primero del día y
   confeti que crece con la racha. Todo se genera en el celular (sin archivos de audio). En iPhone en modo
   silencio no suena; la voz y el sonido siguen el volumen del celular. */
const MEDALLAS = [
  { dias:5, icono:'🥉', nombre:'medalla de bronce' },
  { dias:10, icono:'🥈', nombre:'medalla de plata' },
  { dias:20, icono:'🥇', nombre:'medalla de oro' },
  { dias:30, icono:'🏆', nombre:'trofeo' },
];
const HITOS_RACHA = [5, 10, 20, 30, 50, 75, 100];
function medallaDe(racha){ let m = null; for(const x of MEDALLAS) if(racha >= x.dias) m = x; return m; }
// El sonido y la voz solo se permiten después de un toque de la persona: se "despiertan" con su primer toque
// (el botón "Registrar mi entrada") y quedan listos para cuando llegue la respuesta del servidor.
let AUDIO_FESTEJO = null;
function despertarAudio(){
  try{
    if(!AUDIO_FESTEJO){ const C = window.AudioContext || window.webkitAudioContext; if(C) AUDIO_FESTEJO = new C(); }
    if(AUDIO_FESTEJO && AUDIO_FESTEJO.state === 'suspended') AUDIO_FESTEJO.resume();
    if(window.speechSynthesis && !despertarAudio.voz){ const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); despertarAudio.voz = true; }
  }catch(e){}
}
document.addEventListener('pointerdown', despertarAudio, { passive:true });
function sonarFestejo(tipo){
  try{
    const ctx = AUDIO_FESTEJO; if(!ctx) return;
    if(ctx.state === 'suspended') ctx.resume();
    // Notas (Hz, inicio en s, duración en s): arpegio alegre; más largo para medalla y primero del día.
    const N = { C5:523.25, E5:659.25, G5:783.99, C6:1046.5, E6:1318.5, G6:1568 };
    const melodias = {
      normal:   [[N.C5,0,.14],[N.E5,.12,.14],[N.G5,.24,.14],[N.C6,.36,.35]],
      primero:  [[N.G5,0,.12],[N.G5,.12,.12],[N.C6,.24,.25],[N.E6,.5,.12],[N.C6,.62,.12],[N.E6,.74,.12],[N.G6,.86,.5]],
      medalla:  [[N.C5,0,.12],[N.E5,.1,.12],[N.G5,.2,.12],[N.C6,.3,.2],[N.G5,.52,.12],[N.C6,.64,.12],[N.E6,.76,.2],[N.C6,1.0,.12],[N.E6,1.12,.12],[N.G6,1.24,.7]],
    };
    const t0 = ctx.currentTime + 0.05;
    for(const [f, ini, dur] of melodias[tipo] || melodias.normal){
      for(const [onda, vol] of [['triangle', .22], ['sine', .1]]){
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = onda; o.frequency.value = f * (onda === 'sine' ? 2 : 1);
        g.gain.setValueAtTime(0.0001, t0 + ini); g.gain.exponentialRampToValueAtTime(vol, t0 + ini + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + ini + dur);
        o.connect(g); g.connect(ctx.destination); o.start(t0 + ini); o.stop(t0 + ini + dur + 0.05);
      }
    }
  }catch(e){}
}
function hablar(texto){
  try{
    if(!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    const voces = speechSynthesis.getVoices();
    u.voice = voces.find(v => /es[-_]MX/i.test(v.lang)) || voces.find(v => /^es/i.test(v.lang)) || null;
    u.lang = (u.voice && u.voice.lang) || 'es-MX'; u.rate = 1; u.pitch = 1.05;
    speechSynthesis.speak(u);
  }catch(e){}
}
function mostrarFestejoEntrada(r){
  const nombre = esc(((currentUser && currentUser.nombre) || '').split(' ')[0]);
  const dia = Math.floor(Date.now() / 86400000);
  const frase = FRASES_ENTRADA[dia % FRASES_ENTRADA.length];
  const racha = r.racha || 1;
  const hito = HITOS_RACHA.includes(racha) ? (MEDALLAS.find(m => m.dias === racha) || { icono:'🏆', nombre:`racha de ${racha} días` }) : null;
  const medalla = medallaDe(racha);
  const icono = hito ? hito.icono : r.primero ? '👑' : '🎉';
  const titulo = hito ? `¡Ganaste ${hito.dias ? 'la ' + hito.nombre : 'una ' + hito.nombre}!` : r.primero ? '¡Llegaste primero!' : '¡Llegaste a tiempo!';
  const nombreVoz = ((currentUser && currentUser.nombre) || '').split(' ')[0];
  const saludo = new Date().getHours() < 12 ? 'Buenos días' : 'Buenas tardes';
  const voz = hito ? `¡Felicidades, ${nombreVoz}! Ganaste ${hito.dias ? 'la ' + hito.nombre : 'una ' + hito.nombre}: ${racha} días seguidos a tiempo.`
    : `¡${saludo}, ${nombreVoz}! ${r.primero ? 'Llegaste primero.' : 'Llegaste a tiempo.'}${racha >= 2 ? ` Llevas ${racha} días seguidos.` : ''}`;
  const capa = document.createElement('div');
  capa.id = 'festejoEntrada';
  capa.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.88);display:flex;align-items:center;justify-content:center;padding:16px;';
  capa.innerHTML = `<canvas id="confetiEntrada" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>
    <div style="position:relative;background:#fff;color:#0f172a;border-radius:18px;max-width:420px;width:100%;padding:28px 22px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35);">
      <div class="festejo-icono" style="font-size:${hito ? 84 : 64}px;line-height:1;">${icono}</div>
      <h2 style="margin:12px 0 4px;font-size:26px;">${titulo}</h2>
      <p style="font-size:18px;margin:0 0 14px;">Bien, ${nombre}. Entrada a las <b>${esc(r.hora)}</b>.${hito && r.primero ? ' ¡Y llegaste primero! 👑' : ''}</p>
      <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:12px;font-size:17px;font-weight:600;margin-bottom:14px;">${esc(mensajeRacha(racha))}
        ${medalla && !hito ? `<div style="font-weight:500;font-size:15px;margin-top:6px;">Tienes tu ${medalla.icono} ${esc(medalla.nombre)}. ¡No la pierdas!</div>` : ''}
        ${siguienteMedallaTexto(racha)}</div>
      <p style="font-style:italic;color:#475569;margin:0 0 20px;">“${esc(frase)}”</p>
      <button class="btn" style="font-size:18px;padding:12px 24px;width:100%;" onclick="cerrarFestejoEntrada()">Empezar el día 💪</button>
    </div>`;
  document.body.appendChild(capa);
  // El confeti crece con la racha; medalla y primero del día llevan dorados y duran más.
  const dorado = ['#f59e0b', '#fbbf24', '#fde68a', '#d97706', '#ffffff'];
  lanzarConfeti(document.getElementById('confetiEntrada'), hito ? { cantidad: 420, duracion: 6500, colores: dorado.concat(['#2563eb', '#dc2626']) }
    : r.primero ? { cantidad: 260, duracion: 5000, colores: dorado } : { cantidad: 140 + Math.min(racha, 30) * 6 });
  sonarFestejo(hito ? 'medalla' : r.primero ? 'primero' : 'normal');
  setTimeout(() => hablar(voz), hito ? 1900 : r.primero ? 1400 : 800);
}
function siguienteMedallaTexto(racha){
  const sig = MEDALLAS.find(m => m.dias > racha);
  if(!sig) return '';
  const faltan = sig.dias - racha;
  return `<div style="font-weight:500;font-size:14px;color:#9a3412;margin-top:6px;">Te ${faltan === 1 ? 'falta 1 día' : `faltan ${faltan} días`} para tu ${sig.icono} ${esc(sig.nombre)}.</div>`;
}
function cerrarFestejoEntrada(){ const c = document.getElementById('festejoEntrada'); if(c) c.remove(); render(); }
function lanzarConfeti(canvas, op = {}){
  if(!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d'), W = canvas.width = window.innerWidth, H = canvas.height = window.innerHeight;
  const colores = op.colores || ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#9333ea', '#06b6d4'];
  const piezas = Array.from({ length: op.cantidad || 140 }, () => ({ x: Math.random() * W, y: -20 - Math.random() * H * 0.6, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
    vy: 2 + Math.random() * 3.5, vx: -1.5 + Math.random() * 3, g: Math.random() * Math.PI, vg: -0.2 + Math.random() * 0.4, c: colores[Math.floor(Math.random() * colores.length)] }));
  const fin = Date.now() + (op.duracion || 3500);
  (function cuadro(){
    if(!document.body.contains(canvas)) return;
    ctx.clearRect(0, 0, W, H);
    for(const p of piezas){
      p.y += p.vy; p.x += p.vx; p.g += p.vg;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.g); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if(Date.now() < fin) requestAnimationFrame(cuadro); else ctx.clearRect(0, 0, W, H);
  })();
}

// Inicio de Roberto: quién ya llegó hoy.
let ASIS = null; // 28-dic-2026: para "Justificar" (personas y conteo del mes)
function seccionEntradasHoy(a){
  ASIS = a;
  if(!a) return '';
  if(!a.taller_configurado) return cajaInicio(`<b>📍 Activa el registro de entrada</b>
    <p class="subtle" style="margin:4px 0 10px;">Estando en el taller, abre SC Control en tu celular y presiona este botón. Desde ese momento el equipo tendrá que registrar su entrada al abrir el tablero.</p>
    <button class="btn" onclick="marcarUbicacionTaller()">📍 Marcar ubicación del taller</button>`);
  const fila = p => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-top:1px solid var(--border);">
      <span style="font-weight:600;">${esc(p.nombre)}${p.puesto ? ` <span class="subtle" style="font-weight:400;font-size:13px;">${esc(p.puesto)}</span>` : ''}</span>
      <span style="display:flex;gap:8px;align-items:center;">
        ${p.hora ? `<span class="badge ${p.retardo ? 'rojo' : 'verde'}">${esc(p.hora)}${p.retardo ? ' · retardo' : ''}</span>` : `<span class="badge gris">${p.justificado ? 'Justificado' : 'Sin registro'}</span>`}
        ${p.racha >= 2 ? `<span title="Días seguidos a tiempo" style="font-size:13px;white-space:nowrap;">${medallaDe(p.racha) ? medallaDe(p.racha).icono : '🔥'}${p.racha}</span>` : ''}
        ${p.con_foto ? `<span class="link" style="font-size:13px;" onclick="verFotoEntrada(${p.registro_id}, '${esc(p.nombre)}', '${esc(p.hora)}')">Ver foto</span>` : ''}
        <span class="link" style="font-size:13px;" title="Darle una contraseña nueva" onclick="robNuevaPassword(${p.usuario_id}, '${esc(p.nombre)}')">🔑</span>
        ${currentUser && currentUser.rol === 'admin' ? `<span class="link" style="font-size:13px;" title="Dar de baja (ya no trabaja aquí)" onclick="robDarDeBaja(${p.usuario_id}, '${esc(p.nombre)}')">🚫</span>` : ''}
      </span></div>`;
  // 17-nov-2026 (Roberto: "las entradas de hoy me gustaría poder minimizar o expandir"): se abre o cierra tocando el
  // encabezado; el resumen siempre se ve. Se recuerda en este celular cómo la dejó (cerrada la primera vez).
  let abierta = false; try{ abierta = localStorage.getItem('sc_entradas_abiertas') === '1'; }catch(e){}
  return `<details id="sec-entradas" class="section" style="margin:14px 0 8px;padding:14px;" ${abierta ? 'open' : ''}
      ontoggle="try{ localStorage.setItem('sc_entradas_abiertas', this.open ? '1' : '0'); }catch(e){}">
    <summary style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <b style="font-size:17px;">🕘 Entradas de hoy <span class="subtle" style="font-weight:400;font-size:14px;">(toca para abrir o cerrar)</span></b>
      <span class="subtle">Entrada ${esc(a.hora_entrada)}${a.tolerancia ? ` (tolerancia ${esc(a.tolerancia)})` : ''} · ${a.resumen.a_tiempo} a tiempo · ${a.resumen.retardos ? `<b style="color:#b91c1c;">${a.resumen.retardos} retardo(s)</b>` : '0 retardos'} · ${a.cerrado ? 'Hoy el taller está cerrado' : a.festivo ? `🎉 Hoy es festivo (${esc(a.festivo)})` : a.resumen.sin_registro + ' sin registro'}</span>
    </summary>
    <div style="margin-top:6px;">${a.personas.map(fila).join('')}
    ${conteoAsistenciaHtml(a.conteo)}
    ${currentUser && currentUser.rol === 'admin' ? `<button class="btn small" style="margin-top:10px;" onclick="abrirJustificar()">📝 Justificar falta o retardo</button>` : ''}
    <div style="text-align:right;margin-top:8px;"><button class="btn ghost small" onclick="marcarUbicacionTaller()">Volver a marcar ubicación del taller</button></div></div>
  </details>`;
}
// 22-dic-2026, Roberto: "a partir de Enero necesito que lleves el conteo de las inasistencias y retardos de cada quien
// tomando en cuenta que 3 retardos equivalen a una falta y la tolerancia para el retardo es hasta las 9:15".
function conteoAsistenciaHtml(c){
  if(!c) return '';
  const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const nombreMes = m => `${MESES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
  if(!c.iniciado) return `<p class="subtle" style="margin:12px 0 0;padding-top:10px;border-top:1px solid var(--border);">📊 El conteo de faltas y retardos empieza el ${+c.desde.slice(8)} de ${nombreMes(c.desde).replace(' ', ' de ')} (${c.retardos_por_falta} retardos = 1 falta).</p>`;
  const fila = p => `<tr style="cursor:pointer;" onclick="verAsistenciaDe(${p.usuario_id})"><td class="link" style="padding:5px 4px;">${esc(p.nombre)}</td>
      <td style="text-align:center;" title="${esc(p.fechas_faltas.join(', '))}">${p.faltas}</td>
      <td style="text-align:center;" title="${esc(p.detalle_retardos.map(r => r.fecha.slice(8) + ' ' + r.hora).join(', '))}">${p.retardos}</td>
      <td style="text-align:center;font-weight:700;${p.total_faltas ? 'color:#b91c1c;' : ''}">${p.total_faltas}</td></tr>`;
  return `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
    <b>📊 Faltas y retardos de ${esc(nombreMes(c.mes))}</b> <span class="subtle" style="font-size:13px;">${c.dias_laborales} día(s) laborales · ${c.retardos_por_falta} retardos = 1 falta. Toca un nombre para ver los días.</span>
    <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:6px;">
      <thead><tr class="subtle" style="font-size:13px;"><th style="text-align:left;">Persona</th><th>Faltas</th><th>Retardos</th><th>Total faltas</th></tr></thead>
      <tbody>${c.personas.map(fila).join('')}</tbody></table></div></div>`;
}
// 28-dic-2026: "botón para justificar faltas". Roberto justifica un día o varios; ya no cuentan (server/asistencia.js).
const fechaDMA = f => String(f).slice(0, 10).split('-').reverse().join('/');
function verAsistenciaDe(id){
  const p = ASIS && ASIS.conteo && ASIS.conteo.personas.find(x => x.usuario_id === id); if(!p) return;
  const puede = currentUser && currentUser.rol === 'admin';
  const boton = f => puede ? `<button class="btn small secondary" onclick="abrirJustificar(${id}, '${f}')">Justificar</button>` : '';
  const renglon = (texto, der) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-top:1px solid var(--border);"><span>${texto}</span>${der}</div>`;
  const filas = [...p.fechas_faltas.map(f => renglon(`<span class="badge rojo">Falta</span> ${fechaDMA(f)}`, boton(f))),
    ...p.detalle_retardos.map(r => renglon(`<span class="badge ambar">Retardo</span> ${fechaDMA(r.fecha)} · ${esc(r.hora)}`, boton(r.fecha))),
    ...p.justificadas.map(j => renglon(`<span class="badge verde">Justificado</span> ${fechaDMA(j.fecha)} · ${esc(j.motivo)}`, puede ? `<span class="link" style="font-size:13px;" onclick="quitarJustificacion(${j.id})">Quitar</span>` : ''))];
  showModal(`<h3 style="margin-top:0;">${esc(p.nombre)}</h3>${filas.join('') || '<p class="subtle">Sin faltas ni retardos este mes. 👏</p>'}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`);
}
function abrirJustificar(id, fecha){
  const personas = ((ASIS && ASIS.personas) || []).slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  showModal(`<h3 style="margin-top:0;">📝 Justificar falta o retardo</h3>
    <p class="subtle" style="margin:0 0 8px;">Los días justificados no cuentan. También sirve por adelantado (permiso o vacaciones).</p>
    <div class="field"><label>Persona</label><select id="ju_persona"><option value="">Elige…</option>${personas.map(p => `<option value="${p.usuario_id}" ${p.usuario_id === id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></div>
    <div class="field"><label>Día</label><input id="ju_fecha" type="date" value="${fecha || hoyLocalISO()}"></div>
    <div class="field"><label>Hasta (solo si son varios días)</label><input id="ju_hasta" type="date"></div>
    <div class="field"><label>Motivo</label><input id="ju_motivo" maxlength="200" placeholder="Permiso, cita médica, vacaciones…"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarJustificar()">Justificar</button></div>`);
}
async function guardarJustificar(){
  const v = k => (document.getElementById('ju_' + k) || {}).value || '';
  if(!v('persona')) return toast('Elige a la persona.', 'error');
  try{
    const r = await api('POST', '/api/asistencia/justificar', { usuario_id: v('persona'), fecha: v('fecha'), hasta: v('hasta'), motivo: v('motivo') });
    closeModal(); toast(`Listo: ${r.nombre}, ${r.dias.length} día${r.dias.length === 1 ? '' : 's'} justificado${r.dias.length === 1 ? '' : 's'}.`, 'success'); render();
  }catch(e){}
}
async function quitarJustificacion(id){
  if(!confirm('¿Quitar la justificación? El día vuelve a contar.')) return;
  try{ await api('DELETE', '/api/asistencia/justificar/' + id); closeModal(); toast('Justificación quitada.', 'success'); render(); }catch(e){}
}
// Si alguien olvida su contraseña, Roberto le genera una nueva desde "Entradas de hoy" (🔑).
function robNuevaPassword(id, nombre){
  showModal(`<h3>Contraseña nueva para ${esc(nombre)}</h3>
    <p>Su contraseña actual dejará de funcionar y se le dará una nueva. ¿Continuar?</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="robConfirmarPassword(${id}, '${esc(nombre)}')">Sí, generar</button></div>`);
}
async function robConfirmarPassword(id, nombre){
  try{
    const r = await api('POST', '/api/auth/usuarios/' + id + '/reset-password');
    showModal(`<h3>Listo</h3>
      <p>Dale estos datos a ${esc(nombre)}:</p>
      <div style="font-size:18px;background:#f1f5f9;border-radius:10px;padding:12px;">Usuario: <b>${esc(r.email)}</b><br>Contraseña: <b>${esc(r.password_temporal)}</b></div>
      <p class="subtle">Puede cambiarla después con el candado 🔒 del menú.</p>
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Cerrar</button></div>`);
  }catch(e){}
}
// 23-nov-2026. Roberto: "Adrián de refacciones ya no trabaja con nosotros". 🚫 junto a la 🔑: ya no puede entrar y si
// tenía la sesión abierta se le cierra. Su historial se conserva.
function robDarDeBaja(id, nombre){
  showModal(`<h3>Dar de baja a ${esc(nombre)}</h3>
    <p>Ya no podrá entrar al tablero y, si lo tiene abierto, se le cerrará. Lo que hizo se queda en el historial.</p>
    <p><b>¿Seguro que ya no trabaja en el taller?</b></p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" style="background:#b91c1c;" onclick="robConfirmarBaja(${id}, '${esc(nombre)}')">Sí, dar de baja</button></div>`);
}
async function robConfirmarBaja(id, nombre){
  try{ await api('POST', '/api/auth/usuarios/' + id + '/baja'); closeModal(); toast(nombre + ' quedó dado de baja.', 'success'); render(); }catch(e){}
}
function verFotoEntrada(id, nombre, hora){
  showModal(`<h3>${esc(nombre)} · ${esc(hora)}</h3>
    <img src="/api/asistencia/${id}/foto" alt="Foto de entrada" style="max-width:100%;border-radius:10px;display:block;margin:0 auto;">
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`);
}
async function marcarUbicacionTaller(){
  if(!esCelular()){ toast('Hazlo desde tu celular, estando en el taller.', 'error'); return; }
  toast('Obteniendo la ubicación…', 'info', 2500);
  try{
    const u = await ubicacionActual();
    const r = await api('POST', '/api/asistencia/taller', u);
    toast(`Ubicación del taller guardada${r.precision ? ` (precisión ${r.precision} m)` : ''}. El registro de entrada ya está activo.`, 'success', 7000);
    render();
  }catch(e){ if(e.message) toast(e.message, 'error'); }
}

/* ===================== UNIDADES DETENIDAS (10-nov-2026) =====================
   Al marcar "Detenido", Beto indica por qué; a quien le toca destrabarla le aparece aquí hasta que Beto la regresa
   a una etapa de trabajo. Mismos motivos que server/detenidas.js. */
const MOTIVOS_DETENIDO = {
  falta_pieza: { etiqueta:'Falta pieza', quien:'Daniela' },
  pieza_mal: { etiqueta:'Pieza llegó mal', quien:'Daniela' },
  dano_oculto: { etiqueta:'Daño oculto', quien:'Orlando' },
  espera_autorizacion: { etiqueta:'Espera autorización', quien:'Roberto' },
  falta_material: { etiqueta:'Falta material', quien:'Roberto' },
  otro: { etiqueta:'Otro', quien:'Roberto' },
  no_terminada: { etiqueta:'No estaba terminada', quien:'Beto' }, // 13-nov-2026
};
// 12-nov-2026: foto de evidencia que tomó el técnico de patio al detenerse (pieza mal surtida / daño oculto).
function verFotoEvidencia(id){
  showModal(`<h3 style="margin-top:0;">Evidencia de patio</h3><img alt="Evidencia" src="/api/fotos/${Number(id)}/imagen" style="width:100%;border-radius:8px;">
    <div class="modal-actions"><a class="btn secondary" href="/api/particulares/fotos/${Number(id)}?descargar=1">⬇ Descargar</a><button class="btn" onclick="closeModal()">Cerrar</button></div>`);
}
const diasTexto = n => n === 0 ? 'desde hoy' : n === 1 ? 'hace 1 día' : `hace ${n} días`;
// 18-dic-2026 (Roberto): refacciones libera la detenida por pieza con "Pieza resuelta" (regresa a su etapa y avisa a Beto).
async function detenidaResuelta(id, vehiculo){
  const nota = prompt(`¿Qué se resolvió de la pieza del ${vehiculo}? (opcional)`, '');
  if(nota === null) return;
  try{
    const r = await api('POST', `/api/detenidas/${Number(id)}/resuelta`, { nota });
    toast(`Listo: la unidad regresó a ${(typeof LABEL_PROD !== "undefined" && LABEL_PROD[r.etapa]) || r.etapa} y Beto ya tiene el aviso.`);
    render();
  }catch(e){}
}
function seccionDetenidas(lista, ayuda, conResolver){
  if(!lista || !lista.length) return '';
  return `<div id="sec-detenidas" style="margin-top:18px;"><h3 style="margin:0 0 2px;">⛔ Unidades detenidas que esperan algo de ti <span class="badge rojo">${lista.length}</span></h3>
    <p class="subtle" style="margin:0 0 6px;">${ayuda}</p>
    ${lista.map(d => cajaInicio(`${encabezadoUnidad(d.id, d.vehiculo, d.numero, [d.placas, d.aseguradora].filter(Boolean).map(esc).join(' · '))}
      <span class="badge rojo" style="white-space:normal;">${esc(d.motivo_etiqueta)}${d.nota ? ': ' + esc(d.nota) : ''} · ${diasTexto(d.dias)}</span>
      ${d.fotos && d.fotos.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${d.fotos.map(f => `<img src="/api/fotos/${Number(f)}/imagen?mini=1" alt="Evidencia" onclick="verFotoEvidencia(${Number(f)})" style="width:72px;height:72px;object-fit:cover;border-radius:8px;cursor:pointer;">`).join('')}</div>` : ''}
      ${conResolver && (d.motivo === 'falta_pieza' || d.motivo === 'pieza_mal') ? `<div style="margin-top:8px;"><button class="btn" style="background:#16a34a;" onclick="detenidaResuelta(${Number(d.id)}, '${esc(d.vehiculo || d.numero).replace(/'/g, '&#39;')}')">✅ Pieza resuelta</button></div>` : ''}`)).join('')}</div>`;
}

/* ===================== INICIO DEL PERSONAL DE PATIO (9-nov-2026; trabajos 12-nov-2026) =====================
   Roberto (12-nov-2026): "necesito que para el personal en patio sea muy sencillo de utilizar". Una sola pantalla:
   sus unidades (las que le asignó Beto) en tarjetas grandes, cada una con UN botón grande según cómo va:
   ▶ Empecé · ✅ Terminé (con foto) · ⏸ Me detuve (elige la razón con un toque) · ▶ Seguir. Lógica en server/patio.js. */
let PATIO = { motivos: {}, fotos: [], subiendo: 0 };
const PT_BTN = 'width:100%;font-size:19px;padding:15px 12px;border-radius:12px;font-weight:700;';
function horaLocal(utc){ if(!utc) return ''; const d = new Date(String(utc).replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit' }); }
function fechaBonita(f){
  if(!f) return '';
  const d = new Date(String(f).slice(0, 10) + 'T12:00:00');
  return isNaN(d) ? f : d.toLocaleDateString('es-MX', { weekday:'short', day:'numeric', month:'short' }).replace('.', '');
}
async function viewInicioTecnico(){
  const nombre = esc(((currentUser && currentUser.nombre) || '').split(' ')[0]);
  const [e, r] = await Promise.all([
    api('GET', '/api/asistencia/estado', null, { silent: true }).catch(() => null),
    api('GET', '/api/patio/mis-trabajos', null, { silent: true }).catch(() => ({ trabajos: [], motivos: {} }))]);
  PATIO.motivos = r.motivos || {};
  if(r.puesto === 'Auxiliar de refacciones') return viewRevisionPiezas(e);
  const hoy = hoyLocalISO();
  const med = e && e.registrado && !e.retardo ? medallaDe(e.racha || 0) : null;
  const entrada = e && e.registrado ? `<span class="badge verde" style="font-size:14px;">✅ Entrada ${esc(e.hora)}</span>${med ? `<span title="${esc(med.nombre)}" style="font-size:26px;">${med.icono}</span>` : ''}
      ${!e.retardo && e.racha ? `<span class="subtle" style="margin-left:6px;">${esc(mensajeRacha(e.racha))}</span>` : ''}` : '';
  const tarjetas = (r.trabajos || []).map(t => {
    const fecha = !t.fecha_entrega ? '<span class="badge gris">Sin fecha de entrega</span>'
      : t.vencida ? `<span class="badge rojo" style="font-size:14px;">⚠️ Vencida: ${esc(fechaBonita(t.fecha_entrega))}</span>`
      : t.fecha_entrega === hoy ? '<span class="badge rojo" style="font-size:14px;">Se entrega HOY</span>'
      : `<span class="badge ${t.fecha_entrega <= sumarDiasISO(hoy, 1) ? 'ambar' : 'verde'}" style="font-size:14px;">Entrega ${esc(fechaBonita(t.fecha_entrega))}</span>`;
    const nom = esc(t.vehiculo).replace(/'/g, '&#39;');
    let estado = '', botones = '';
    if(t.accion === 'empezar'){
      estado = `<div style="font-size:16px;margin:8px 0;">${esc(t.texto)}</div>`;
      botones = `<button class="btn" style="${PT_BTN}background:#16a34a;" onclick="patioEmpece(${t.siniestro_id})">▶ Empecé</button>`;
    } else if(t.accion === 'trabajando'){
      estado = `<div style="font-size:16px;margin:8px 0;color:#15803d;font-weight:700;">🔧 Trabajando ${esc(t.etapa_etiqueta)}${t.desde ? ' desde las ' + esc(horaLocal(t.desde)) : ''}</div>`;
      botones = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="btn" style="${PT_BTN}background:#2563eb;" onclick="patioTermine(${t.siniestro_id}, '${nom}')">✅ Terminé</button>
        <button class="btn" style="${PT_BTN}background:#d97706;" onclick="patioMeDetuve(${t.siniestro_id}, '${nom}')">⏸ Me detuve</button></div>`;
    } else if(t.accion === 'seguir'){
      estado = `<div style="font-size:16px;margin:8px 0;color:#b45309;font-weight:700;">⏸ ${esc(t.texto)}</div>`;
      botones = `<button class="btn" style="${PT_BTN}background:#16a34a;" onclick="patioSeguir(${t.siniestro_id})">▶ Seguir</button>`;
    } else {
      const color = t.accion === 'detenida' ? '#b91c1c' : t.accion === 'espera_beto' ? '#1d4ed8' : '#6b7280';
      const icono = t.accion === 'detenida' ? '⛔' : t.accion === 'espera_beto' ? '👀' : '⏳';
      estado = `<div style="font-size:16px;margin:8px 0;color:${color};font-weight:600;">${icono} ${esc(t.texto)}</div>`;
    }
    return `<div class="section" style="margin:12px 0;padding:16px;${t.vencida ? 'border:2px solid #dc2626;' : ''}">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
        <b style="font-size:19px;">${esc(t.vehiculo)}</b>${fecha}</div>
      <div style="font-size:15px;margin-top:2px;"><b>${esc(t.placas || 'Sin placas')}</b> · ${esc(t.area_etiqueta)}</div>
      ${estado}
      ${botones}
      ${t.tiene_ot ? `<a class="btn secondary" style="display:block;text-align:center;margin-top:8px;font-size:16px;padding:10px;" href="/api/patio/${t.siniestro_id}/ot" target="_blank">📄 Ver orden de trabajo</a>` : ''}
    </div>`;
  }).join('');
  return `<div style="max-width:520px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <h2 style="margin:0;">Hola, ${nombre} 👋</h2>${entrada}</div>
      <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
      <h3 style="margin:16px 0 0;">Mis trabajos <span class="badge gris">${(r.trabajos || []).length}</span></h3>
      ${tarjetas || `<div class="section" style="text-align:center;padding:24px;font-size:17px;">Todavía no tienes unidades asignadas.<br><span class="subtle">Cuando Beto te asigne una, aparece aquí.</span></div>`}
      <button class="btn secondary" style="width:100%;margin-top:6px;" onclick="render()">🔄 Actualizar</button>
    </div>`;
}
/* ---- Auxiliar de refacciones (12-nov-2026) ----
   Roberto: él "apoya a Dani para revisar los componentes que van llegando" y le indica "cuando alguno llega roto o
   equivocado". Ve todas las piezas pendientes por unidad, con buscador, y dos botones por pieza. "Llegó bien" la deja
   en "Recibir piezas" de Daniela marcada como revisada (Daniela confirma). Lógica en server/revisionPiezas.js. */
let REV = { unidades: [], tipos: {}, filtro: '' };
async function viewRevisionPiezas(e){
  const nombre = esc(((currentUser && currentUser.nombre) || '').split(' ')[0]);
  const r = await api('GET', '/api/revision-piezas', null, { silent: true }).catch(() => ({ unidades: [], tipos: {} }));
  REV.unidades = r.unidades || []; REV.tipos = r.tipos || {};
  const med = e && e.registrado && !e.retardo ? medallaDe(e.racha || 0) : null;
  const entrada = e && e.registrado ? `<span class="badge verde" style="font-size:14px;">✅ Entrada ${esc(e.hora)}</span>${med ? `<span style="font-size:26px;">${med.icono}</span>` : ''}` : '';
  const total = REV.unidades.reduce((n, u) => n + u.piezas.length, 0);
  return `<div style="max-width:560px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <h2 style="margin:0;">Hola, ${nombre} 👋</h2>${entrada}</div>
      <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
      <h3 style="margin:16px 0 6px;">📦 Piezas por revisar <span class="badge gris">${total}</span></h3>
      <p class="subtle" style="margin:0 0 8px;">Cuando llegue el proveedor, busca la pieza y dile a Daniela cómo llegó.</p>
      <input id="revBuscar" type="search" placeholder="🔍 Buscar placas, vehículo o pieza" value="${esc(REV.filtro)}" oninput="REV.filtro=this.value;pintarRevision()"
        style="font-size:17px;padding:12px;width:100%;box-sizing:border-box;border-radius:12px;border:1px solid var(--border);">
      <div id="revLista">${listaRevisionHtml()}</div>
      <button class="btn secondary" style="width:100%;margin-top:6px;" onclick="render()">🔄 Actualizar</button>
    </div>`;
}
function pintarRevision(){ const el = document.getElementById('revLista'); if(el) el.innerHTML = listaRevisionHtml(); }
function listaRevisionHtml(){
  const q = REV.filtro.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const unidades = REV.unidades.map(u => {
    if(!q) return u;
    const unidadCoincide = norm(u.placas + ' ' + u.vehiculo + ' ' + u.numero).includes(q);
    const piezas = unidadCoincide ? u.piezas : u.piezas.filter(z => norm(z.descripcion + ' ' + (z.numero_parte || '') + ' ' + (z.proveedor || '')).includes(q));
    return piezas.length ? { ...u, piezas } : null;
  }).filter(Boolean);
  if(!unidades.length) return `<div class="section" style="text-align:center;padding:22px;font-size:17px;">${q ? 'No encontré esa pieza o unidad.' : 'No hay piezas pendientes. 🎉'}</div>`;
  const MAX = q ? 60 : 25;
  return unidades.slice(0, MAX).map(u => `<div class="section" style="margin:12px 0;padding:14px;">
      <b style="font-size:18px;">${esc(u.vehiculo || u.numero)}</b>
      <div style="font-size:15px;margin-bottom:4px;"><b>${esc(u.placas || 'Sin placas')}</b> · ${esc(u.numero)}</div>
      ${/piso/i.test(u.ubicacion) ? '<div style="margin:4px 0 6px;"><span class="badge verde" style="font-size:14px;white-space:normal;">🟢 En piso: puedes comparar las piezas</span></div>'
        : /tr[aá]nsito/i.test(u.ubicacion) ? '<div style="margin:4px 0 6px;"><span class="badge ambar" style="font-size:14px;white-space:normal;">🚚 En tránsito: la unidad no está, guarda la pieza</span></div>' : ''}
      ${u.piezas.map(z => `<div style="border-top:1px solid var(--border);padding:10px 0;">
        <div style="font-size:17px;font-weight:700;">${esc(z.descripcion)}</div>
        <div class="subtle">${esc(z.proveedor || 'Proveedor sin capturar')}${z.numero_parte ? ' · N.P. ' + esc(z.numero_parte) : ''}${z.estatus === 'Entregada por proveedor' && !z.revisada && !z.no_llego ? ' · <b style="color:#1d4ed8;">el proveedor ya la entregó</b>' : ''}</div>
        ${z.no_llego ? `<div style="margin-top:6px;color:#b91c1c;font-weight:700;">🚫 Reportada: no ha llegado${z.no_llego_en ? ' (' + esc(fechaCorta(String(z.no_llego_en).slice(0, 10))) + ')' : ''}. Daniela ya está enterada.</div>` : ''}
        ${z.revisada ? `<div style="margin-top:6px;color:#15803d;font-weight:700;">✅ Revisada${z.revisada_por ? ' por ' + esc(z.revisada_por) : ''}: falta que Daniela la confirme</div>`
          : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
          <button class="btn" style="${PT_BTN}font-size:17px;background:#16a34a;" onclick="revBien(${z.id}, this)">✅ Llegó bien</button>
          <button class="btn" style="${PT_BTN}font-size:17px;background:#dc2626;" onclick="revMal(${z.id}, '${esc(z.descripcion).replace(/'/g, '&#39;')}')">⚠️ Llegó mal</button>
          ${z.estatus === 'Entregada por proveedor' && !z.no_llego ? `<button class="btn secondary" style="${PT_BTN}font-size:17px;grid-column:1 / -1;" onclick="revNoLlego(${z.id}, '${esc(z.descripcion).replace(/'/g, '&#39;')}', this)">🚫 No ha llegado</button>` : ''}</div>`}
      </div>`).join('')}
    </div>`).join('') + (unidades.length > MAX ? `<p class="subtle" style="text-align:center;">Hay ${unidades.length - MAX} unidades más: búscalas por placas.</p>` : '');
}
async function revBien(id, boton){
  if(boton) boton.disabled = true;
  try{ await api('POST', `/api/revision-piezas/${id}/bien`); toast('Listo, Daniela la verá como revisada.', 'success'); render(); }
  catch(e){ if(boton) boton.disabled = false; }
}
// 13-nov-2026 (Roberto): el proveedor la dio por entregada antes de tiempo -> discrepancia para Daniela.
async function revNoLlego(id, nombre, boton){
  const ok = await confirmDialog(`¿${nombre} todavía no llega al taller aunque el proveedor la marcó como entregada? Le avisamos a Daniela.`, { titulo:'🚫 No ha llegado', textoOk:'Sí, no ha llegado' });
  if(!ok) return;
  if(boton) boton.disabled = true;
  try{ await api('POST', `/api/revision-piezas/${id}/no-llego`); toast('Listo, Daniela ya sabe que no ha llegado.', 'success'); render(); }
  catch(e){ if(boton) boton.disabled = false; }
}
function revMal(id, nombre){
  REV.pieza = id; REV.nombre = nombre;
  showModal(`<h3 style="margin-top:0;">⚠️ ¿Qué pasó con la pieza?</h3>
    <p style="font-size:16px;margin:4px 0 10px;"><b>${esc(nombre)}</b></p>
    ${Object.entries(REV.tipos).map(([k, t]) => `<button class="btn secondary" style="${PT_BTN}display:block;text-align:left;margin:8px 0;" onclick="revMalTipo('${k}')">${t.icono} ${esc(t.etiqueta)}</button>`).join('')}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>`);
}
function revMalTipo(k){
  const t = REV.tipos[k];
  REV.tipo = k;
  PATIO.fotos = []; PATIO.subiendo = 0; PATIO.para = 'pieza'; PATIO.urlFoto = `/api/revision-piezas/${REV.pieza}/foto`;
  showModal(`<h3 style="margin-top:0;">${t.icono} ${esc(t.etiqueta)}</h3>
    <p style="font-size:16px;margin:4px 0;"><b>${esc(REV.nombre)}</b></p>
    <p style="font-size:16px;">Le avisamos a <b>Daniela</b> para que haga el reclamo.</p>
    <input id="revNota" maxlength="200" placeholder="¿Qué tiene? (opcional)" style="font-size:17px;padding:12px;width:100%;box-sizing:border-box;">
    <p style="font-size:16px;margin:12px 0 0;"><b>Toma foto de la pieza</b> para que Daniela la vea.</p>
    ${patioCamaraHtml('Tomar foto')}
    <div class="modal-actions"><button class="btn secondary" onclick="revMal(REV.pieza, REV.nombre)">← Atrás</button>
      <button class="btn" id="ptEnviar" data-foto-obligatoria="1" disabled onclick="revEnviarMal()">Enviar aviso</button></div>`);
}
async function revEnviarMal(){
  if(PATIO.subiendo) return toast('Espera a que termine de subir la foto.', 'error');
  try{
    await api('POST', `/api/revision-piezas/${REV.pieza}/mal`, { tipo: REV.tipo, nota: (document.getElementById('revNota') || {}).value || '', fotos: PATIO.fotos });
    closeModal(); toast('Listo, ya le avisamos a Daniela.', 'success'); render();
  }catch(e){}
}
function sumarDiasISO(iso, n){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
async function patioPost(url, body, ok){
  try{ await api('POST', url, body || {}); closeModal(); if(ok) toast(ok, 'success'); render(); return true; }catch(e){ return false; }
}
const patioEmpece = id => patioPost(`/api/patio/${id}/empece`, null, '¡Listo! Empezaste.');
const patioSeguir = id => patioPost(`/api/patio/${id}/seguir`, null, 'Listo, sigues trabajando.');

// Fotos: se suben en cuanto se toman (comprimidas en el celular) y se guardan sus ids para el aviso.
function patioCamaraHtml(texto){
  return `<label class="btn" style="${PT_BTN}display:block;text-align:center;background:#0f766e;margin:10px 0 6px;">📷 ${texto}
      <input type="file" accept="image/*" capture="environment" hidden onchange="patioFotoTomada(this)"></label>
    <div id="ptFotos" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
    <div id="ptFotosTxt" class="subtle" style="margin-top:4px;"></div>`;
}
function patioPintarFotos(){
  const n = PATIO.fotos.length;
  const txt = document.getElementById('ptFotosTxt');
  if(txt) txt.textContent = PATIO.subiendo ? 'Subiendo foto…' : n ? `${n} foto${n === 1 ? '' : 's'} lista${n === 1 ? '' : 's'}. Puedes tomar otra.` : '';
  const b = document.getElementById('ptEnviar');
  if(b && b.dataset.fotoObligatoria === '1') b.disabled = !n || PATIO.subiendo > 0;
}
async function patioFotoTomada(input){
  const file = input.files && input.files[0]; input.value = '';
  if(!file) return;
  const cont = document.getElementById('ptFotos');
  const img = document.createElement('img');
  img.src = URL.createObjectURL(file); img.style.cssText = 'width:72px;height:72px;object-fit:cover;border-radius:8px;opacity:.5;';
  if(cont) cont.appendChild(img);
  PATIO.subiendo++; patioPintarFotos();
  try{
    const c = await FotosSC.comprimir(file);
    const fd = new FormData();
    fd.append('para', PATIO.para); fd.append('foto', c.foto, c.nombre);
    if(c.miniatura) fd.append('miniatura', c.miniatura, 'mini.jpg');
    const res = await fetch(PATIO.urlFoto || `/api/patio/${PATIO.siniestro}/foto`, { method:'POST', body: fd });
    const d = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(d.error || 'No se pudo subir la foto.');
    PATIO.fotos.push(d.id); img.style.opacity = '1';
  }catch(e){ img.remove(); toast(e.message + ' Vuelve a tomarla.', 'error', 6000); }
  PATIO.subiendo--; patioPintarFotos();
}

function patioTermine(id, nombre){
  PATIO.urlFoto = null; PATIO.fotos = []; PATIO.subiendo = 0; PATIO.siniestro = id; PATIO.para = 'trabajo';
  showModal(`<h3 style="margin-top:0;">✅ Terminé</h3>
    <p style="font-size:17px;margin:4px 0;"><b>${esc(nombre)}</b></p>
    <p style="font-size:16px;">Toma una foto del trabajo terminado. Beto la revisa y la pasa a la siguiente etapa.</p>
    ${patioCamaraHtml('Tomar foto')}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" id="ptEnviar" data-foto-obligatoria="1" disabled onclick="patioEnviarTermine()">✅ Listo, terminé</button></div>`);
}
function patioEnviarTermine(){
  if(PATIO.subiendo) return toast('Espera a que termine de subir la foto.', 'error');
  patioPost(`/api/patio/${PATIO.siniestro}/termine`, { fotos: PATIO.fotos }, '¡Bien! Ya le avisamos a Beto.');
}

function patioMeDetuve(id, nombre){
  PATIO.siniestro = id; PATIO.nombre = nombre;
  showModal(`<h3 style="margin-top:0;">⏸ ¿Por qué te detuviste?</h3>
    <p style="font-size:16px;margin:4px 0 10px;"><b>${esc(nombre)}</b></p>
    ${Object.entries(PATIO.motivos).map(([k, m]) => `<button class="btn secondary" style="${PT_BTN}display:block;text-align:left;margin:8px 0;" onclick="patioMotivo('${k}')">${m.icono} ${esc(m.etiqueta)}</button>`).join('')}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>`);
}
const PATIO_PREGUNTA = { falta_pieza:'¿Qué pieza falta?', pieza_mal:'¿Qué pieza llegó mal?', dano_oculto:'¿Qué encontraste?', falta_material:'¿Qué material falta?' };
function patioMotivo(k){
  const m = PATIO.motivos[k];
  PATIO.urlFoto = null; PATIO.fotos = []; PATIO.subiendo = 0; PATIO.para = 'paro'; PATIO.motivo = k;
  showModal(`<h3 style="margin-top:0;">${m.icono} ${esc(m.etiqueta)}</h3>
    <p style="font-size:16px;margin:4px 0;"><b>${esc(PATIO.nombre)}</b></p>
    ${m.avisa ? `<p style="font-size:16px;">Le avisamos a <b>${esc(m.avisa)}</b>.</p>` : '<p style="font-size:16px;">Queda en pausa. Cuando regreses a ella, toca "Seguir".</p>'}
    ${PATIO_PREGUNTA[k] ? `<input id="ptNota" maxlength="160" placeholder="${PATIO_PREGUNTA[k]} (opcional)" style="font-size:17px;padding:12px;width:100%;box-sizing:border-box;">` : ''}
    ${m.foto ? `<p style="font-size:16px;margin:12px 0 0;"><b>Toma foto del problema</b> para que ${esc(m.avisa)} lo vea.</p>${patioCamaraHtml('Tomar foto')}` : ''}
    <div class="modal-actions"><button class="btn secondary" onclick="patioMeDetuve(PATIO.siniestro, PATIO.nombre)">← Atrás</button>
      <button class="btn" id="ptEnviar" data-foto-obligatoria="${m.foto ? 1 : 0}" ${m.foto ? 'disabled' : ''} onclick="patioEnviarParo()">${m.avisa ? 'Enviar aviso' : 'Listo'}</button></div>`);
}
function patioEnviarParo(){
  if(PATIO.subiendo) return toast('Espera a que termine de subir la foto.', 'error');
  const nota = (document.getElementById('ptNota') || {}).value || '';
  const m = PATIO.motivos[PATIO.motivo];
  patioPost(`/api/patio/${PATIO.siniestro}/me-detuve`, { motivo: PATIO.motivo, nota, fotos: PATIO.fotos }, m.avisa ? `Listo, ya le avisamos a ${m.avisa}.` : 'Listo, queda en pausa.');
}

/* ===================== VISTA: INICIO DE BETO (5-nov-2026) =====================
   Roberto: "todo lo de Beto, lo más sencillo posible". Al entrar ve UNA sola pantalla pensada para el
   celular: 4 números grandes y sus unidades como tarjetas, en el orden sugerido de trabajo, cada una con
   el motivo y los botones que usa (Ver OT, WhatsApp, siguiente etapa, capturar fecha). Sin tablas anchas
   ni textos técnicos. Usa exactamente los mismos cálculos que el reporte de la mañana (panorama-beto). */
async function viewInicioBeto(){
  // 6-nov-2026: las unidades que Beto marca como Terminadas ya no desaparecen sin más -- le quedan en
  // "Revisar calidad" (él es el responsable; los demás pueden apoyar).
  const [cola, calidad, patio] = await Promise.all([api('GET','/api/reportes/panorama-beto'), api('GET','/api/inicio-orlando/calidad-pendiente').catch(()=>[]),
    api('GET','/api/patio/beto', null, { silent:true }).catch(() => null)]); // 12-nov-2026: personal de patio
  PATIO_BETO = patio;
  const hoy = new Date().toISOString().slice(0,10);
  const LABEL = { programado:'Sin iniciar', mecanica:'Mecánica', en_laminado:'Hojalatería', preparacion:'Preparación', pintura:'Pintura', armado:'Armado', pulido:'Pulido', lavado:'Lavado', detenido:'Detenido', terminado:'Terminado' };
  const vencidas = cola.filter(x => x.fecha_entrega_prevista && x.fecha_entrega_prevista < hoy).length;
  const porVencer = cola.filter(x => x.prioridad === 1 && !(x.fecha_entrega_prevista < hoy)).length;
  const listas = cola.filter(x => x.prioridad === 3 || x.prioridad === 3.5).length;
  const reingresos = cola.filter(x => x.reingreso_citado).length;
  // 9-nov-2026 (Roberto): los cuadros de arriba ahora se pueden tocar -- muestran solo esas unidades.
  const FILTROS = {
    vencidas: { titulo:'Vencidas', f: x => x.fecha_entrega_prevista && x.fecha_entrega_prevista < hoy },
    porVencer: { titulo:'Vencen hoy o mañana', f: x => x.prioridad === 1 && !(x.fecha_entrega_prevista < hoy) },
    listas: { titulo:'Listas para iniciar', f: x => x.prioridad === 3 || x.prioridad === 3.5 },
    reingresos: { titulo:'Reingresos por llegar', f: x => x.reingreso_citado },
  };
  const filtro = FILTROS[BETO_FILTRO] ? BETO_FILTRO : null;
  const tarjeta = (n, texto, color, clave) => `<div class="card ${color}" onclick="betoFiltrar('${clave}')" style="${filtro === clave ? 'outline:3px solid var(--primary, #2563eb);outline-offset:2px;' : ''}"><div class="num">${n}</div><div class="label">${texto}</div></div>`;
  const fechaBadge = x => !x.fecha_entrega_prevista ? '<span class="badge gris">Sin fecha</span>'
    : x.fecha_entrega_prevista < hoy ? `<span class="badge rojo">Vencida · ${esc(x.fecha_entrega_prevista)}</span>`
    : x.prioridad === 1 ? `<span class="badge ambar">Entrega ${esc(x.fecha_entrega_prevista)}</span>`
    : `<span class="badge verde">Entrega ${esc(x.fecha_entrega_prevista)}</span>`;
  const colorMotivo = x => x.prioridad === 1 ? 'rojo' : x.prioridad === 2 ? 'ambar' : (x.prioridad === 3 || x.prioridad === 3.5) ? 'verde' : 'gris';
  const visibles = filtro ? cola.filter(FILTROS[filtro].f) : cola;
  const unidades = visibles.map(x => {
    const sig = siguienteEtapaProduccion(x.estado_produccion);
    const motivo = x.reingreso_citado ? 'Reingreso citado: todavía no llega' : x.en_transito ? 'Circulando'
      : x.prioridad === 3 ? 'Lista para iniciar' : x.prioridad === 3.5 ? 'Lista para iniciar (piezas suficientes)'
      : x.prioridad === 2 ? 'Reparación rápida sin tocar' : x.prioridad === 4 ? 'En tiempo' : String(x.motivo || '').replace(/\.$/, '');
    const sinIniciar = !x.estado_produccion || x.estado_produccion === 'programado';
    return `<div class="section" style="margin:10px 0;padding:14px;">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
        <span class="link" style="font-weight:700;font-size:16px;" onclick="goSiniestro(${x.id})">${esc(x.vehiculo || x.numero)}</span>${fechaBadge(x)}
      </div>
      <div class="subtle" style="margin:2px 0 6px;">${etiquetaUbicacion(x.id)} ${esc(x.placas || '')}${x.placas ? ' · ' : ''}${esc(x.numero)} · ${esc(x.aseguradora || '')}${x.es_autosurtido ? ' · Autosurtido' : ''}</div>
      ${x.estado_produccion === 'detenido' ? (() => {
        const m = MOTIVOS_DETENIDO[x.detenido_motivo];
        const dias = x.detenido_desde ? Math.max(0, Math.floor((Date.now() - Date.parse(String(x.detenido_desde).replace(' ', 'T') + 'Z')) / 86400000)) : null;
        return m ? `<div style="margin-bottom:10px;"><span class="badge rojo" style="white-space:normal;">⛔ Detenida: ${esc(m.etiqueta)}${x.detenido_nota ? ' — ' + esc(x.detenido_nota) : ''}${dias !== null ? ' · ' + diasTexto(dias) : ''} · ya le avisó a ${esc(m.quien)}</span></div>`
          : `<div style="margin-bottom:10px;"><span class="badge rojo" style="white-space:normal;">⛔ Detenida sin motivo: toca "Resolver" e indica por qué</span></div>`;
      })() : `<div style="margin-bottom:10px;"><span class="badge ${colorMotivo(x)}">${esc(motivo)}</span> <b style="margin-left:4px;">${esc(LABEL[x.estado_produccion] || 'Sin iniciar')}</b></div>`}
      ${patioLineaBeto(x.id)}
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn small secondary" onclick="abrirAvisoCliente(${x.id}, ${esc(JSON.stringify(x.vehiculo || x.numero))})">📣 Aviso al cliente</button>
        ${patio ? `<button class="btn small secondary" onclick="betoAsignar(${x.id}, '${esc(x.vehiculo || x.numero).replace(/'/g, '&#39;')}')">👷 Asignar</button>` : ''}
        ${x.ot_archivo_id ? `<a class="btn small secondary" href="/api/archivos/${x.ot_archivo_id}/descargar?ver=1" target="_blank">📄 Ver OT</a><button class="btn small secondary" onclick="FotosSC.compartirOt(${x.ot_archivo_id}, '${esc(x.numero)}')">📤 WhatsApp</button>` : '<span class="badge gris">Sin OT</span>'}
        ${!x.fecha_entrega_prevista && !x.en_transito ? `<button class="btn small secondary" onclick="abrirFormFechaEntrega(${x.id})">📅 Poner fecha</button>` : ''}
        ${x.en_transito || x.reingreso_citado ? `<button class="btn small" onclick="betoYaLlego(${x.id}, '${esc(x.vehiculo || x.numero)}')">🚗 Ya llegó</button>` : sinIniciar ? `<button class="btn small" onclick="abrirFormEtapaProduccion(${x.id})">▶ Iniciar reparación</button>` : sig ? `<button class="btn small" onclick="avanzarEtapaProduccion(${x.id},'${x.estado_produccion || ''}')">→ ${esc(LABEL[sig])}</button>` : `<button class="btn small ghost" onclick="abrirFormEtapaProduccion(${x.id})">Resolver</button>`}
      </div></div>`;
  }).join('');
  return `
  <h2 style="margin-bottom:4px;">Hola, ${esc((currentUser && currentUser.nombre) || 'Beto')} 👋</h2>
  <p class="subtle" style="margin-top:0;">Tus unidades en el orden en que conviene trabajarlas.</p>
  ${currentUser && currentUser.cubre_piezas ? `<button class="btn" style="width:100%;margin:6px 0 8px;background:#2563eb;" onclick="goTo('revision-piezas')">📦 Revisar piezas que llegan</button>` : ''}
  <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
  <div class="grid-cards">
    ${tarjeta(vencidas, 'Vencidas', vencidas ? 'rojo' : 'verde', 'vencidas')}
    ${tarjeta(porVencer, 'Vencen hoy o mañana', porVencer ? 'ambar' : 'verde', 'porVencer')}
    ${tarjeta(listas, 'Listas para iniciar', 'verde', 'listas')}
    ${tarjeta(reingresos, 'Reingresos por llegar', 'azul', 'reingresos')}
    ${patio ? `<div class="card ${patio.llegaron < patio.total ? 'ambar' : 'verde'}" onclick="betoVerPatio()"><div class="num">${patio.llegaron} de ${patio.total}</div><div class="label">Patio hoy</div></div>` : ''}
  </div>
  <button class="btn secondary" style="width:100%;margin:4px 0 8px;" onclick="abrirAvisoCliente()">📣 Aviso al cliente (batería, llantas…)</button>
  ${filtro ? '' : seccionCalidad(calidad)}
  <div id="beto-unidades">
  ${filtro ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:14px 0 2px;">
      <h3 style="margin:0;">${esc(FILTROS[filtro].titulo)} <span class="badge gris">${visibles.length}</span></h3>
      <button class="btn small secondary" onclick="betoFiltrar(null)">Ver todas</button></div>`
    : calidad.length ? '<h3 style="margin:18px 0 2px;">Unidades en el taller</h3>' : ''}
  ${visibles.length ? unidades : `<div class="empty" style="margin-top:12px;">${filtro ? 'No hay unidades en este grupo.' : 'No hay unidades autorizadas pendientes.'}</div>`}
  </div>`;
}
let BETO_FILTRO = null;
/* ---- Personal de patio en la pantalla de Beto (12-nov-2026) ----
   Roberto: Beto asigna hojalatero/pintor/mecánico y ve cómo va cada uno ("Terminé" lo confirma él pasando la
   unidad a la siguiente etapa). Ve quién llegó HOY (solo el día: el historial de retardos sigue siendo de Roberto). */
let PATIO_BETO = null;
function patioLineaBeto(sid){
  const lista = PATIO_BETO && PATIO_BETO.por_siniestro[sid];
  if(!lista || !lista.length) return '';
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:-4px 0 10px;">${lista.map(a => {
    const t = a.trabajo;
    if(!t) return `<span class="badge gris" style="white-space:normal;">👷 ${esc(a.corto)} · ${esc(a.area_etiqueta)}</span>`;
    if(t.estado === 'en_curso') return `<span class="badge verde" style="white-space:normal;">🔧 ${esc(a.corto)} trabajando ${esc(t.etapa_etiqueta)}</span>`;
    if(t.estado === 'terminado') return `<span class="badge azul" style="white-space:normal;">✅ ${esc(a.corto)} terminó ${esc(t.etapa_etiqueta)}: revísala y pásala</span>`;
    return `<span class="badge ambar" style="white-space:normal;">⏸ ${esc(a.corto)}: ${esc(t.motivo_etiqueta || 'en pausa')}${t.nota ? ' — ' + esc(t.nota) : ''}</span>`;
  }).join('')}</div>`;
}
const PATIO_AREAS = [['hojalateria','Hojalatero'], ['pintura','Pintor'], ['mecanica','Mecánico']];
function betoAsignar(sid, nombre){
  const actuales = (PATIO_BETO.por_siniestro[sid] || []);
  const opciones = area => {
    const actual = (actuales.find(a => a.area === area) || {}).usuario_id;
    const gente = PATIO_BETO.personal.filter(p => p.area === area).sort((a, b) => (b.llego - a.llego) || a.nombre.localeCompare(b.nombre));
    return `<option value="">— Nadie —</option>` + gente.map(p => `<option value="${p.id}" ${p.id === actual ? 'selected' : ''}>${esc(p.nombre)}${p.llego ? '' : ' · no ha llegado'}</option>`).join('');
  };
  showModal(`<h3 style="margin-top:0;">👷 ¿Quién la trabaja?</h3>
    <p style="margin:0 0 10px;"><b>${esc(nombre)}</b></p>
    ${PATIO_AREAS.map(([area, puesto]) => `<div class="field"><label>${puesto}</label><select id="asig_${area}" style="font-size:16px;">${opciones(area)}</select></div>`).join('')}
    <p class="subtle">El hojalatero también hace el armado y el pintor la preparación y el pulido. Les llega en su celular.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="betoGuardarAsignacion(${sid})">Guardar</button></div>`);
}
async function betoGuardarAsignacion(sid){
  const actuales = (PATIO_BETO.por_siniestro[sid] || []);
  try{
    for(const [area] of PATIO_AREAS){
      const nuevo = Number(document.getElementById('asig_' + area).value) || null;
      const antes = (actuales.find(a => a.area === area) || {}).usuario_id || null;
      if(nuevo !== antes) await api('POST', '/api/patio/asignar', { siniestro_id: sid, area, usuario_id: nuevo });
    }
    closeModal(); toast('Listo, quedó asignada.', 'success'); render();
  }catch(e){}
}
function betoVerPatio(){
  const p = PATIO_BETO.personal;
  const fila = x => `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border);font-size:16px;"><span>${esc(x.nombre)} <span class="subtle">${esc(x.puesto || '')}</span></span><b>${x.hora ? esc(x.hora) : ''}</b></div>`;
  const llegaron = p.filter(x => x.llego).sort((a, b) => a.hora.localeCompare(b.hora)), faltan = p.filter(x => !x.llego);
  showModal(`<h3 style="margin-top:0;">Patio hoy: ${llegaron.length} de ${p.length}</h3>
    ${faltan.length ? `<h4 style="margin:10px 0 2px;color:#b91c1c;">No han llegado (${faltan.length})</h4>${faltan.map(fila).join('')}` : '<p>✅ Ya llegaron todos.</p>'}
    ${llegaron.length ? `<h4 style="margin:14px 0 2px;color:#15803d;">Llegaron (${llegaron.length})</h4>${llegaron.map(fila).join('')}` : ''}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cerrar</button></div>`);
}
// "Ya llegó" (10-nov-2026): Beto registra que una unidad circulando o citada ya está en el patio, para poder trabajarla.
function betoYaLlego(id, nombre){
  showModal(`<h3>¿Ya llegó al taller?</h3>
    <p>${esc(nombre)}</p>
    <p class="subtle">Se registra que llegó hoy y pasa a <b>Piso</b>, para que puedas iniciarla.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="betoConfirmarLlegada(${id})">🚗 Sí, ya está aquí</button></div>`);
}
async function betoConfirmarLlegada(id){
  try{ await api('POST', '/api/llegada/' + id); closeModal(); toast('Listo: la unidad ya está en piso.', 'success'); render(); }catch(e){}
}
async function betoFiltrar(clave){
  BETO_FILTRO = clave && BETO_FILTRO !== clave ? clave : null;
  await render();
  const el = document.getElementById('beto-unidades');
  if(el && BETO_FILTRO) el.scrollIntoView({ behavior:'smooth', block:'start' });
}

/* ===================== VISTA: INICIO DE ALEJANDRA (5-nov-2026) =====================
   Proceso confirmado por Roberto: la pantalla le dice a Alejandra QUÉ hacer hoy, EN QUÉ ORDEN y CON QUÉ
   BOTÓN -- 1) Entregar, 2) Recibir unidades, 3) Agendar reingresos, 4) Avisar al cliente, 5) Dar
   seguimiento (+3 días sin aviso). Una tarjeta por unidad con un solo botón principal; cada botón la
   guía paso a paso. Los cálculos viven en server/inicioAlejandra.js (GET /api/inicio-alejandra). */
let ALE = { tarjetas: [], verTodo: {} };
const ALE_SECCIONES = [
  { k:'entregar', titulo:'1. Entregar', ayuda:'El cliente viene por su unidad, o se le prometió para hoy.', tipos:['entrega','retraso'] },
  { k:'recibir', titulo:'2. Recibir unidades', ayuda:'Citas de hoy que todavía no se registran.', tipos:['cita'] },
  // 27-nov-2026: lo que registró otra persona del equipo porque Ale no estaba; ella la recibe.
  { k:'alta_otro', titulo:'🆕 Registradas por otra persona', ayuda:'Alguien del equipo dio de alta la unidad porque no estabas. Recíbela tú para completar inventario y datos del cliente.', tipos:['alta_otro'] },
  { k:'reingreso', titulo:'3. Agendar reingresos', ayuda:'Ya llegó el 90% de las piezas: dale fecha al cliente.', tipos:['reingreso'] },
  // 19-nov-2026 (Roberto: "que de alguna manera se le explique brevemente qué quiere decir alta por volante").
  { k:'volante', titulo:'📄 Asignadas por volante (aún no llegan)', ayuda:'La aseguradora nos asignó la unidad y la dimos de alta con los datos del volante del ajustador, antes de que llegue. Contacta al cliente para que la traiga antes de que venza el volante; cuando llegue, confirma sus datos al recibirla.', tipos:['volante'] },
  { k:'avisar', titulo:'4. Avisar al cliente', ayuda:'Su unidad avanzó: mándale el mensaje por WhatsApp.', tipos:['aviso'] },
  // 17-nov-2026 (Roberto: el mensaje al cliente "es de los puntos más importantes"): sin teléfono el aviso no se puede
  // mandar, así que esta sección sube aquí, con número arriba y el teléfono se captura en la misma tarjeta.
  { k:'datos', titulo:'⚠️ Falta el teléfono: no le llega su aviso', ayuda:'El mensaje ya está listo pero no tenemos su teléfono. Búscalo en el grupo de WhatsApp o en la orden de admisión, escríbelo aquí y la unidad pasa sola a "Avisar al cliente".', tipos:['sin_datos'] },
  { k:'seguimiento', titulo:'5. Dar seguimiento', ayuda:'Más de 3 días sin saber nada: mándale el mensaje de seguimiento (máximo 10 al día).', tipos:['seguimiento'] },
  // Ajustes 6-nov-2026: lo que no se puede hacer hoy con un botón queda al final, aparte y sin contar.
  { k:'confirmar', titulo:'Revisa: citas viejas', ayuda:'Tenían cita hace más de una semana y nunca se registró su llegada. Pregúntale al cliente si todavía viene.', tipos:['cita_vieja'] },
];
const ALE_MAX_POR_SECCION = 10;
// Fecha del día en el celular (hora de Veracruz). todayISO() usa UTC y después de las 6 pm ya marca mañana.
function hoyLocalISO(){ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

// En celular abre la app de WhatsApp (wa.me); en computadora, WhatsApp Web (decisión de Roberto, 5-nov-2026).
function esCelular(){ return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || ''); }
function linkWhatsapp(telefono10, texto){
  const t = texto ? encodeURIComponent(texto) : '';
  return esCelular() ? `https://wa.me/52${telefono10}${t ? '?text=' + t : ''}`
    : `https://web.whatsapp.com/send?phone=52${telefono10}${t ? '&text=' + t : ''}`;
}
// Mismo criterio para la bandeja de WhatsApp (sus enlaces vienen armados del servidor para WhatsApp Web).
function linkWhatsappSegunDispositivo(link){
  if(!link || !esCelular()) return link;
  const m = String(link).match(/^https:\/\/web\.whatsapp\.com\/send\?phone=(\d+)(?:&text=(.*))?$/);
  return m ? `https://wa.me/${m[1]}${m[2] ? '?text=' + m[2] : ''}` : link;
}

/* 16-dic-2026. Orlando: "necesitaré una explicación breve de cómo funciona el módulo de Daniela y si hay que hacer algo para
   poder alimentar SC Control con información de INPART". */
function ayudaRefaccionesInpart(){
  return `<details class="section" style="margin:8px 0;padding:10px;"><summary><b>ℹ️ Cómo funciona este módulo y cómo se alimenta de Inpart</b></summary>
  <ul style="margin:8px 0 0;padding-left:18px;line-height:1.5;">
    <li>El tablero lleva <b>cada pieza</b> de cada unidad: proveedor, fecha promesa, si ya llegó, si llegó mal y devoluciones.</li>
    <li>Aquí arriba salen, en orden, las piezas que hay que revisar hoy: vencidas, por confirmar, llegadas sin recibir y mal surtidas.</li>
    <li><b>Inpart no se conecta solo.</b> La información entra de dos formas: con <b>Carga masiva</b> (menú) subiendo el reporte que se descarga de Inpart, o mandándole a Roberto las capturas de Inpart para que se comparen y se cargue lo que falte.</li>
    <li>Cuando una pieza llegue físicamente, márcala como recibida; si llegó mal, repórtala como incidencia para reclamarla.</li>
    <li>Cuando una unidad ya tenga sus piezas (o las suficientes para empezar), márcala como <b>Lista para reparar</b>: a Ale le llega para darle cita al cliente.</li>
  </ul></details>`;
}
/* ===================== Lista para reparar + Citas a reparación (16-dic-2026) =====================
   Orlando: "un módulo visible para todos de AGENDA REINGRESO REPARACION o CITAS A REPARACION, la forma de alimentarse venga
   precedido de un check previo por parte del área de refacciones". Roberto: "ponle 4 pero con opción a agregar uno más
   (les pedirías comentarios del porqué se agrega o quién lo autorizó) y las citas a reparación deberían tener horarios fijos
   para no duplicar (si fuera necesario igual duplicar algún horario se tiene que explicar la razón)". */
const DIAS_SEM = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const fechaLarga = f => { const d = new Date(f + 'T12:00:00Z'); return `${DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const puedeAgendarReparacion = () => !!currentUser && (['atencion_cliente','operativo','admin','jefe','vanessa'].includes(currentUser.rol) || currentUser.rol_base === 'operativo');

async function pintarListaReparar(){
  const el = document.getElementById('listaReparar'); if(!el) return;
  try{
    const d = await api('GET', '/api/citas-reparacion/por-revisar', null, { silent:true });
    if(!d.unidades.length){ el.innerHTML = ''; return; }
    el.innerHTML = `<div class="section" style="margin:8px 0;padding:12px;border-left:4px solid #16a34a;">
      <h3 style="margin:0 0 4px;">✅ ¿Ya se puede reparar? <span class="badge gris">${d.unidades.length}</span></h3>
      <p class="subtle" style="margin:0 0 8px;">Unidades con 60% o más de sus piezas. Revísalas y márcalas: si está circulando, a Ale le llega para darle cita.</p>
      ${d.unidades.map(u => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #e5e7eb;">
        <div><b>${esc(u.vehiculo || u.numero)}</b> <span class="subtle">${esc(u.placas || '')} · ${esc(u.aseguradora || '')} · ${esc(u.numero || '')}</span><br>
        <span class="badge ${u.pct >= 90 ? 'verde' : 'ambar'}">${u.recibidas}/${u.total} piezas (${u.pct}%)</span> <span class="subtle">${u.circulando ? 'Circulando' : esc(u.ubicacion || '')}</span></div>
        <button class="btn small" onclick="abrirListaReparar(${u.id}, '${esc(String(u.vehiculo || u.numero).replace(/'/g, ''))}')">Lista para reparar</button></div>`).join('')}
    </div>`;
  }catch(e){ el.innerHTML = ''; }
}
function abrirListaReparar(id, nombre){
  showModal(`<h3>Lista para reparar</h3><p class="subtle" style="margin-top:0;">${esc(nombre)}</p>
    <label style="display:block;margin:8px 0;"><input type="radio" name="lr_tipo" value="completas"> Ya están <b>todas</b> las piezas</label>
    <label style="display:block;margin:8px 0;"><input type="radio" name="lr_tipo" value="parcial"> <b>Puede iniciar</b>: lo que falta no detiene la reparación</label>
    <div class="field"><label>Nota (obligatoria si faltan piezas: cuáles y por qué no detienen)</label><textarea id="lr_nota" rows="3"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarListaReparar(${id})">Guardar</button></div>`);
}
async function guardarListaReparar(id){
  const sel = document.querySelector('input[name=lr_tipo]:checked');
  if(!sel){ toast('Elige una opción.', 'error'); return; }
  try{
    const r = await api('POST', `/api/citas-reparacion/lista/${id}`, { tipo: sel.value, nota: document.getElementById('lr_nota').value });
    toast(r.circulando ? 'Listo: a Ale le llegó para darle cita al cliente.' : 'Listo: marcada como lista para reparar.', 'success');
    closeModal(); render();
  }catch(e){}
}

let AGENDA_SEL = null;
function abrirAgendarReparacion(siniestroId, nombre, telefono){
  AGENDA_SEL = { siniestroId, hora: null, info: null };
  showModal(`<h3>Cita a reparación</h3><p class="subtle" style="margin-top:0;">${esc(nombre || '')}</p>
    <p><b>Paso 1.</b> Pónganse de acuerdo con el cliente.</p>
    ${telefono ? `<button class="btn secondary" onclick="window.open(linkWhatsapp('${telefono}', ''), '_blank')">📲 Abrir chat del cliente</button>` : ''}
    <p style="margin-top:14px;"><b>Paso 2.</b> Elige el día y uno de los horarios fijos.</p>
    <div class="field"><label>Día</label><input id="cr_fecha" type="date" min="${hoyLocalISO()}" onchange="cargarHorariosReparacion()"></div>
    <div id="cr_horarios"></div><div id="cr_motivos"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarCitaReparacion()">Guardar cita</button></div>`);
}
async function cargarHorariosReparacion(){
  const f = document.getElementById('cr_fecha').value; AGENDA_SEL.hora = null;
  const cont = document.getElementById('cr_horarios'); document.getElementById('cr_motivos').innerHTML = '';
  if(!f){ cont.innerHTML = ''; return; }
  const d = await api('GET', '/api/citas-reparacion/horarios?fecha=' + f);
  AGENDA_SEL.info = d;
  if(!d.horarios.length){ cont.innerHTML = '<p class="badge rojo">Ese día no hay citas.</p>'; return; }
  const dia = d.citas || { horarios: [], total: 0 };
  const ocupado = h => ((dia.horarios.find(x => x.hora === h) || {}).citas || []).filter(c => c.siniestro_id !== AGENDA_SEL.siniestroId);
  cont.innerHTML = `<p class="subtle" style="margin:4px 0;">${dia.total} de ${d.max_por_dia} citas ese día.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">${d.horarios.map(h => { const o = ocupado(h);
      return `<button type="button" class="btn ${o.length ? 'secondary' : ''} small" data-hora="${h}" onclick="elegirHoraReparacion('${h}')">${h}${o.length ? ' · ocupado' : ''}</button>`; }).join('')}</div>`;
}
function elegirHoraReparacion(h){
  AGENDA_SEL.hora = h;
  document.querySelectorAll('#cr_horarios [data-hora]').forEach(b => b.style.outline = b.dataset.hora === h ? '3px solid #16a34a' : '');
  const d = AGENDA_SEL.info, dia = d.citas || { horarios: [], total: 0 };
  const ocupados = ((dia.horarios.find(x => x.hora === h) || {}).citas || []).filter(c => c.siniestro_id !== AGENDA_SEL.siniestroId);
  const otras = dia.horarios.reduce((n, x) => n + x.citas.filter(c => c.siniestro_id !== AGENDA_SEL.siniestroId).length, 0);
  const extra = otras >= d.max_por_dia, dup = ocupados.length > 0;
  if(otras >= d.max_con_extra){ document.getElementById('cr_motivos').innerHTML = `<div class="section" style="margin:8px 0;padding:10px;border-left:4px solid #dc2626;"><b>Ese día ya está lleno</b> (${otras} citas, máximo ${d.max_con_extra} con la extra). Elige otro día.</div>`; return; }
  document.getElementById('cr_motivos').innerHTML = (extra || dup) ? `<div class="section" style="margin:8px 0;padding:10px;border-left:4px solid #d97706;">
    ${extra ? `<b>Ese día ya tiene ${otras} citas.</b> Para agregar una más explica el motivo y quién lo autorizó.<br>` : ''}
    ${dup ? `<b>El horario de las ${h} ya lo tiene ${esc(ocupados.map(c => c.vehiculo || c.numero).join(', '))}.</b> Si de verdad hay que duplicarlo, explica por qué.` : ''}
    <div class="field"><label>Motivo</label><textarea id="cr_motivo" rows="2"></textarea></div>
    ${extra ? `<div class="field"><label>¿Quién lo autorizó?</label><input id="cr_autorizo" type="text"></div>` : ''}</div>` : '';
}
async function guardarCitaReparacion(){
  const fecha = document.getElementById('cr_fecha').value;
  if(!fecha || !AGENDA_SEL.hora){ toast('Elige el día y el horario.', 'error'); return; }
  const m = document.getElementById('cr_motivo'), a = document.getElementById('cr_autorizo');
  try{
    await api('POST', '/api/citas-reparacion', { siniestro_id: AGENDA_SEL.siniestroId, fecha, hora: AGENDA_SEL.hora, motivo: m ? m.value : '', autorizo: a ? a.value : '' });
    toast('Cita guardada. Beto la verá como reingreso por llegar.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function cancelarCitaReparacion(id){
  const motivo = prompt('¿Por qué se cancela la cita?');
  if(!motivo) return;
  try{ await api('POST', `/api/citas-reparacion/${id}/cancelar`, { motivo }); toast('Cita cancelada.', 'success'); render(); }catch(e){}
}
async function viewCitasReparacion(){
  const d = await api('GET', '/api/citas-reparacion?dias=14');
  const puede = puedeAgendarReparacion();
  const citaHtml = c => `<div style="padding:6px 8px;margin:4px 0;border-radius:8px;background:#f0fdf4;">
    <b>${esc(c.vehiculo || c.numero)}</b> <span class="subtle">${esc(c.placas || '')} · ${esc(c.cliente_nombre || '')} · ${esc(c.aseguradora || '')}</span>
    ${c.lista_reparar_tipo === 'parcial' ? '<span class="badge ambar">Faltan piezas que no detienen</span>' : ''}
    ${c.extra ? `<span class="badge rojo">Extra</span>` : ''}${c.duplicada ? `<span class="badge ambar">Horario duplicado</span>` : ''}
    ${c.motivo ? `<div class="subtle">Motivo: ${esc(c.motivo)}${c.autorizo ? ` · Autorizó: ${esc(c.autorizo)}` : ''}</div>` : ''}
    <div class="subtle">Agendó ${esc(c.creado_por_nombre || '')}${puede ? ` · <a class="link" href="#" onclick="event.preventDefault();cancelarCitaReparacion(${c.id})">Cancelar</a>` : ''}</div></div>`;
  const porAgendar = d.por_agendar.length ? `<div class="section" style="margin:8px 0;padding:12px;border-left:4px solid #2563eb;">
    <h3 style="margin:0 0 4px;">Listas para reparar, sin cita <span class="badge gris">${d.por_agendar.length}</span></h3>
    ${d.por_agendar.map(u => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #e5e7eb;">
      <div><b>${esc(u.vehiculo || u.numero)}</b> <span class="subtle">${esc(u.placas || '')} · ${esc(u.cliente_nombre || '')} · ${esc(u.aseguradora || '')}</span>
      ${u.lista_reparar_tipo === 'parcial' ? `<div class="subtle">Faltan: ${esc(u.lista_reparar_nota || '')}</div>` : ''}</div>
      ${puede ? `<button class="btn small" onclick="abrirAgendarReparacion(${u.id}, '${esc(String(u.vehiculo || u.numero).replace(/'/g, ''))}', '${esc(String(u.cliente_telefono || '').replace(/\D/g, '').slice(-10))}')">Agendar</button>` : ''}</div>`).join('')}</div>` : '';
  const dias = d.dias.map(dia => `<div class="section" style="margin:10px 0;padding:12px;">
    <h3 style="margin:0 0 6px;">${fechaLarga(dia.fecha)}${dia.fecha === d.hoy ? ' · hoy' : ''} <span class="badge ${dia.total > d.max_por_dia ? 'rojo' : dia.lleno ? 'ambar' : 'gris'}">${dia.total} de ${d.max_por_dia}</span></h3>
    ${!dia.total ? `<div class="subtle">Todo libre: ${dia.horarios.map(h => h.hora).join(' · ')}</div>` : dia.horarios.map(h => `<div style="display:flex;gap:10px;align-items:flex-start;border-top:1px solid #e5e7eb;padding:4px 0;">
      <div style="width:52px;font-weight:700;padding-top:8px;">${h.hora}</div>
      <div style="flex:1;">${h.citas.length ? h.citas.map(citaHtml).join('') : '<div class="subtle" style="padding:8px 0;">Libre</div>'}</div></div>`).join('')}
    ${(dia.fuera_de_horario || []).length ? `<div class="subtle" style="margin-top:6px;">Fuera de horario: ${dia.fuera_de_horario.map(c => esc((c.vehiculo || c.numero) + ' ' + c.hora)).join(', ')}</div>` : ''}
  </div>`).join('');
  return `<h2 style="margin-bottom:4px;">📅 Citas a reparación</h2>
  <p class="subtle" style="margin-top:0;">Unidades que refacciones marcó como listas para reparar. Horarios fijos, máximo ${d.max_por_dia} por día; una más solo con motivo y quién la autorizó. Un horario ocupado solo se duplica explicando por qué.</p>
  ${porAgendar}${dias}`;
}

/* ===================== Mensajes a clientes (16-dic-2026) =====================
   Roberto: "que la indicación sea para Vanessa pero también la puedan ver Ale y Dani (prefiero tener más personas vigilando
   esto)". Misma lista y mismos botones que "Avisar al cliente" del inicio de Ale; quien lo manda queda registrado y sale
   de la lista de las tres. Con 2 h sin salir les llega aviso a las tres; con 4 h, a Roberto (server/mensajesClientes.js). */
function puedeMensajesClientes(){
  return !!currentUser && (['vanessa','atencion_cliente','operativo','admin','jefe'].includes(currentUser.rol) || currentUser.rol_base === 'operativo');
}
function botonMensajesClientes(){
  if(!puedeMensajesClientes()) return '';
  setTimeout(pintarConteoMensajes, 0);
  return `<button class="btn" style="width:100%;margin-bottom:8px;background:#16a34a;" onclick="goTo('mensajes-clientes')">💬 Mensajes a clientes <span id="conteoMensajes"></span></button>`;
}
async function pintarConteoMensajes(){
  const el = document.getElementById('conteoMensajes'); if(!el) return;
  try{
    const d = await api('GET', '/api/mensajes-clientes', null, { silent:true });
    const n = d.tarjetas.length, atrasados = d.tarjetas.filter(t => t.horas_pendiente >= 2).length;
    el.innerHTML = n ? `(${n}${atrasados ? ` · ${atrasados} atrasado${atrasados === 1 ? '' : 's'}` : ''})` : '✅';
  }catch(e){}
}
const MSG_SECCIONES = [
  { k:'retraso', titulo:'Se pasó su fecha', ayuda:'Se le prometió para hoy o antes y no está lista. Escríbele y dale la nueva fecha que confirme Beto.', tipos:['retraso'] },
  { k:'aviso', titulo:'Avisos de su unidad', ayuda:'Su unidad avanzó: mándale el mensaje (ya va escrito).', tipos:['aviso'] },
  { k:'seguimiento', titulo:'Seguimiento', ayuda:'Más de 3 días sin saber nada de su unidad.', tipos:['seguimiento'] },
  { k:'datos', titulo:'Falta el teléfono', ayuda:'El mensaje está listo pero no tenemos su teléfono. Búscalo y escríbelo aquí.', tipos:['sin_datos'] },
];
async function viewMensajesClientes(){
  const d = await api('GET', '/api/mensajes-clientes');
  ALE.tarjetas = d.tarjetas; // mismos botones que el inicio de Ale (aleEnviarWhatsapp, aleYaAvisado, aleAvisarRetraso...)
  const atrasados = d.tarjetas.filter(t => t.horas_pendiente >= 2).length;
  const tarjeta = (t, i) => {
    const h = t.horas_pendiente || 0;
    const reloj = `<div style="margin:-4px 0 8px;"><span class="badge ${h >= 4 ? 'rojo' : h >= 2 ? 'ambar' : 'gris'}">⏱ ${h < 1 ? 'Recién salió' : `Lleva ${Math.floor(h)} h sin enviarse`}</span></div>`;
    return aleTarjetaHtml(t, i).replace('<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">', reloj + '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">');
  };
  const secciones = MSG_SECCIONES.map(sec => {
    const items = d.tarjetas.map((t, i) => ({ t, i })).filter(x => sec.tipos.includes(x.t.tipo));
    if(!items.length) return '';
    return `<div style="margin-top:18px;"><h3 style="margin:0 0 2px;">${sec.titulo} <span class="badge gris">${items.length}</span></h3>
      <p class="subtle" style="margin:0 0 6px;">${sec.ayuda}</p>${items.map(x => tarjeta(x.t, x.i)).join('')}</div>`;
  }).join('');
  const esVane = currentUser && currentUser.rol === 'vanessa';
  return `<h2 style="margin-bottom:4px;">💬 Mensajes a clientes</h2>
  <p class="subtle" style="margin-top:0;">${esVane ? 'Tú eres la responsable de que cada cliente reciba su mensaje.' : 'Vane es la responsable; si ves uno pendiente, también lo puedes mandar.'}
    Toca <b>Enviar WhatsApp</b>: se abre con el mensaje ya escrito, solo dale enviar y confirma aquí. Si pasan 2 horas sin enviarse les llega un aviso a Vane, Ale y Dani; a las 4 horas le llega a Roberto.</p>
  ${atrasados ? `<div class="section" style="margin:8px 0;padding:10px;border-left:4px solid #dc2626;">⚠️ <b>${atrasados} mensaje${atrasados === 1 ? '' : 's'} con más de 2 horas sin enviarse.</b> Empieza por esos.</div>` : ''}
  ${d.perdidos && (d.perdidos.no_enviados || d.perdidos.no_aplica) ? `<p class="subtle" style="margin:6px 0;">Este mes: <b>${d.perdidos.no_enviados}</b> no se enviaron a tiempo · <b>${d.perdidos.no_aplica}</b> marcados "ya no aplica".</p>` : ''}
  ${secciones || '<div class="empty" style="margin-top:12px;">🎉 Todos los clientes tienen su mensaje al día.</div>'}
  ${(d.pausadas || []).length ? `<details style="margin-top:18px;"><summary style="cursor:pointer;font-weight:700;">🔕 No mandar por ahora (${d.pausadas.length})</summary>${d.pausadas.map(p => `<div class="section" style="margin:8px 0;padding:12px;">
    <b>${esc(p.vehiculo || p.numero)}</b> <span class="subtle">(${esc(p.numero)})${p.cliente_nombre ? ' · ' + esc(p.cliente_nombre) : ''}</span><div style="margin:4px 0;">${esc(p.motivo)}</div>
    <div class="subtle" style="font-size:13px;margin-bottom:6px;">Regresa a la lista el ${fechaDMA(p.hasta)}${p.por ? ' · ' + esc(p.por) : ''}</div><button class="btn small secondary" onclick="msgReanudar(${p.id})">Volver a avisarle ya</button></div>`).join('')}</details>` : ''}`;
}
async function viewInicioAlejandra(){
  // 4-dic-2026 (Pits Boca, Roberto: "tú revisas los daños y tomas las fotos ... y Melany arma el expediente y me lo manda
  // para valuar"): si el servidor le permite a este usuario la captura (solo en Pits Boca), le sale la sección de
  // "Armar expediente y enviar a Roberto". En Servicio Cristian la petición responde 403 y no aparece nada.
  const [d, apoyoCalidad, orlCap] = await Promise.all([api('GET', '/api/inicio-alejandra'), api('GET', '/api/inicio-orlando/calidad-pendiente?apoyo=1').catch(() => []),
    api('GET', '/api/inicio-orlando', null, { silent:true }).catch(() => null)]);
  ALE.tarjetas = d.tarjetas;
  const n = d.numeros;
  const tarjetaNum = (num, texto, color, sec) => `<div class="card ${color}" onclick="aleIrA('${sec}')"><div class="num">${num}</div><div class="label">${texto}</div></div>`;
  const secciones = ALE_SECCIONES.map(sec => {
    const items = ALE.tarjetas.map((t, i) => ({ t, i })).filter(x => sec.tipos.includes(x.t.tipo));
    if(!items.length) return '';
    const visibles = ALE.verTodo[sec.k] ? items : items.slice(0, ALE_MAX_POR_SECCION);
    return `<div id="ale-${sec.k}" style="margin-top:18px;">
      <h3 style="margin:0 0 2px;">${sec.titulo} <span class="badge gris">${items.length}</span></h3>
      <p class="subtle" style="margin:0 0 6px;">${sec.ayuda}</p>
      ${visibles.map(x => aleTarjetaHtml(x.t, x.i)).join('')}
      ${items.length > visibles.length ? `<button class="btn secondary" style="width:100%;" onclick="ALE.verTodo['${sec.k}']=true;render();">Ver ${items.length - visibles.length} más</button>` : ''}
    </div>`;
  }).join('');
  return `
  <h2 style="margin-bottom:4px;">Hola, ${esc((currentUser && currentUser.nombre) || 'Alejandra')} 👋</h2>
  <p class="subtle" style="margin-top:0;">Esto es lo que tienes que hacer hoy, en este orden. Toca el botón de cada unidad y sigue los pasos.</p>
  <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
  ${state.view === 'inicio' ? botonMensajesClientes() : '' /* 16-dic-2026 */}
  ${/* 3-dic-2026: 15-31 dic, Ale y Beto revisan las piezas (Daniela desde casa) */ currentUser && currentUser.cubre_piezas ? `<button class="btn" style="width:100%;margin:6px 0 8px;background:#2563eb;" onclick="goTo('revision-piezas')">📦 Revisar piezas que llegan</button>` : ''}
  ${seccionPorRetirar()}
  ${seccionAvisosCliente()}
  <div class="grid-cards">
    ${tarjetaNum(n.entregas, 'Entregas de hoy', n.entregas ? 'rojo' : 'verde', 'entregar')}
    ${tarjetaNum(n.citas, 'Citas de hoy', 'azul', 'recibir')}
    ${tarjetaNum(n.avisos, 'Clientes por avisar', n.avisos ? 'ambar' : 'verde', 'avisar')}
    ${tarjetaNum(n.seguimiento, 'Seguimientos de hoy', n.seguimiento ? 'rojo' : 'verde', 'seguimiento')}
    ${n.sin_datos ? tarjetaNum(n.sin_datos, 'Sin teléfono (no les llega su aviso)', 'rojo', 'datos') : ''}
  </div>
  ${n.seguimiento === 0 && n.seguimientos_hechos_hoy >= d.max_seguimientos_dia ? `<p class="subtle" style="margin-top:-8px;">✅ Ya hiciste los ${d.max_seguimientos_dia} seguimientos de hoy. Mañana te salen los siguientes.</p>` : ''}
  ${orlCap && orlCap.captura && orlCap.captura.length ? seccionArmarExpediente(orlCap.captura) : ''}
  ${secciones || '<div class="empty" style="margin-top:12px;">🎉 Terminaste todo lo de hoy.</div>'}
  ${seccionCalidad(apoyoCalidad, { apoyo:true })}`;
}
// 4-dic-2026: misma tarjeta que "Captura y envío a Roberto" de la pantalla de revisión, para quien arma el expediente
// desde la pantalla de recepción (Melany en Pits Boca). Usa la misma ventana de 3 pasos (orlCaptura).
function seccionArmarExpediente(items){
  const sub = x => [x.placas, x.cliente_nombre, x.aseguradora].filter(Boolean).map(esc).join(' · ');
  const PASO = { excel:'Captúrala en Excel', fotos:'Completa fotos y carpeta', enviar:'Lista: envíasela a Roberto' };
  return seccionInicio('armar-exp', 'Armar expediente y enviar a Roberto', 'Ya están revisadas. Captura, completa fotos y carpeta, y envíasela a Roberto. ⚠️ Si no terminas aquí, a Roberto NO le llega para valuar.', items,
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x), x.revision_tecnica_terminada_en)}
      <div style="margin-bottom:10px;"><span class="badge ambar">${PASO[x.paso] || ''}</span> <span class="subtle">Paso ${x.paso === 'excel' ? 1 : x.paso === 'fotos' ? 2 : 3} de 3</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="orlCaptura(${x.siniestro_id})">📋 Armar y enviar</button>
      </div>`));
}
function aleIrA(sec){
  const el = document.getElementById('ale-' + sec);
  if(el) el.scrollIntoView({ behavior:'smooth', block:'start' });
  else toast('No hay pendientes de este tipo.', 'success');
}

function aleTarjetaHtml(t, i){
  const titulo = esc(t.vehiculo || ('Siniestro ' + t.numero)) + (t.vehiculo && t.numero ? ` <span style="font-weight:600;">(${esc(t.numero)})</span>` : ''); // 28-nov-2026
  const sub = [t.placas, t.cliente_nombre, t.aseguradora].filter(Boolean).map(esc).join(' · ');
  let boton = '', extra = '';
  const faltaTel = `<span class="badge rojo">Falta el teléfono del cliente</span> <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${t.id})">Capturar teléfono</button>`;
  if(t.tipo === 'aviso' || t.tipo === 'seguimiento'){
    if(t.falta_vehiculo) boton = `<span class="badge rojo">Falta capturar el vehículo</span> <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${t.id})">Capturar vehículo</button>`;
    else if(!t.telefono) boton = faltaTel;
    else boton = `<button class="btn" onclick="aleEnviarWhatsapp(${i})">📲 Enviar WhatsApp</button>`;
    extra = `<button class="btn small ghost" onclick="aleYaAvisado(${i})">${t.tipo === 'aviso' ? 'Ya se lo había avisado' : 'Ya le escribí hoy'}</button>${t.tipo === 'aviso' ? ` <button class="btn small ghost" onclick="aleNoAplica(${i})">Ya no aplica</button>` : ''} <button class="btn small ghost" onclick="msgPausar(${t.id})">🔕 No mandar</button>`;
  } else if(t.tipo === 'retraso'){
    boton = t.telefono ? `<button class="btn" onclick="aleAvisarRetraso(${i})">📲 Escribir al cliente</button>` : faltaTel;
  } else if(t.tipo === 'entrega'){
    boton = `<button class="btn" onclick="aleEntregar(${t.id})">✅ Entregar unidad</button>`;
  } else if(t.tipo === 'cita'){
    boton = `<button class="btn" onclick="aleRecibir(${t.id})">🚗 Recibir unidad</button>`;
    extra = `<button class="btn small ghost" onclick="aleCambiarCita(${t.id}, '${esc(t.cita_fecha || '')}')">Cambiar cita</button>`;
  } else if(t.tipo === 'reingreso'){
    boton = `<button class="btn" onclick="aleAgendarReingreso(${i})">📅 Agendar reingreso</button>`;
  } else if(t.tipo === 'volante'){ // 19-nov-2026
    boton = (t.telefono ? `<button class="btn secondary" onclick="window.open(linkWhatsapp('${t.telefono}', ''), '_blank')">📲 Escribirle</button> ` : '')
      + `<button class="btn" onclick="aleCambiarCita(${t.id}, '${esc(t.cita_fecha || '')}')">📅 ${t.cita_fecha ? 'Cambiar cita' : 'Agendar cita'}</button>`;
    extra = `<button class="btn small secondary" onclick="aleRecibir(${t.id})">🚗 Ya llegó: recibir</button>`;
  } else if(t.tipo === 'alta_otro'){ // 27-nov-2026
    boton = t.en_piso ? `<button class="btn" onclick="aleRecibir(${t.id})">🚗 Recibir unidad</button>`
      : (t.telefono ? `<button class="btn secondary" onclick="window.open(linkWhatsapp('${t.telefono}', ''), '_blank')">📲 Escribirle</button> ` : '')
        + `<button class="btn" onclick="aleCambiarCita(${t.id}, '')">📅 Agendar cita</button>`;
    extra = t.en_piso ? '' : `<button class="btn small secondary" onclick="aleRecibir(${t.id})">🚗 Ya llegó: recibir</button>`;
  } else if(t.tipo === 'cita_vieja'){
    boton = (t.telefono ? `<button class="btn secondary" onclick="window.open(linkWhatsapp('${t.telefono}', ''), '_blank')">📲 Escribirle</button>` : '')
      + ` <button class="btn small secondary" onclick="aleCambiarCita(${t.id}, '')">Sí viene: nueva cita</button>`
      + ` <button class="btn small secondary" onclick="aleRecibir(${t.id})">Ya está aquí</button>`
      + ` <button class="btn small ghost" onclick="aleQuitarCita(${t.id})">Ya no viene</button>`;
  } else if(t.tipo === 'sin_datos'){
    boton = t.falta === 'vehiculo'
      ? `<button class="btn secondary" onclick="abrirFormEditarSiniestro(${t.id})">✏️ Capturar vehículo</button>`
      : `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><input id="aleTel${t.id}" type="tel" inputmode="numeric" maxlength="14" placeholder="Teléfono a 10 dígitos" style="font-size:16px;padding:10px;flex:1;min-width:170px;">
          <button class="btn" onclick="aleGuardarTelefono(${t.id})">💾 Guardar</button></div>`;
  }
  return `<div class="section" style="margin:8px 0;padding:14px;">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
      <span style="font-weight:700;font-size:16px;">${titulo}</span>
      <span class="link" style="font-size:13px;white-space:nowrap;" onclick="goSiniestro(${t.id})">Ver expediente</span>
    </div>
    ${sub || UBICACIONES[t.id] ? `<div class="subtle" style="margin:2px 0 6px;">${[etiquetaUbicacion(t.id), sub].filter(Boolean).join(' · ')}</div>` : ''}
    ${t.volante && t.tipo !== 'volante' ? `<div style="margin-bottom:6px;"><span class="badge azul" title="${esc(VOLANTE_EXPLICACION)}">📄 Alta por volante · datos por confirmar</span></div>` : ''}
    <div style="margin-bottom:10px;"><span class="badge ${t.color || 'gris'}" style="white-space:normal;">${esc(t.motivo || '')}</span></div>
    ${t.telefono_repetido ? `<div style="margin-bottom:10px;"><span class="badge rojo" style="white-space:normal;">☎️ Mismo teléfono que ${esc(txtTelRepetido(t.telefono_repetido))}. Confirma de quién es antes de escribir</span> <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${t.id})">Corregir</button></div>` : ''}
    ${t.falta_deducible ? `<div style="margin-bottom:10px;"><span class="badge ambar" style="white-space:normal;">💰 Lleva deducible: que lo pague antes de la entrega</span> <button class="btn small secondary" onclick="deducibleConfirmar(${t.id})">Ya pagó</button></div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">${boton} ${extra}</div>
  </div>`;
}

/* ---------- Avisar al cliente / seguimiento ---------- */
// 31-dic-2026. Orlando: "NOS RESERVAMOS EL MENSAJE" y una unidad traía el teléfono de otra clienta (ver server/mensajesEspeciales.js).
const txtTelRepetido = l => l.slice(0, 2).map(x => [x.vehiculo || x.numero, x.cliente_nombre].filter(Boolean).join(' de ')).join(' y ') + (l.length > 2 ? ` y ${l.length - 2} más` : '');
async function avisarTelRepetido(id, telefono, nombre){
  try{ const d = await api('POST', '/api/mensajes-clientes/telefono', { id, telefono, nombre }, { silent:true });
    if(d.repetido.length) toast(`⚠️ Ese teléfono también está en ${txtTelRepetido(d.repetido)}. Revisa que sea el correcto.`, 'error'); }catch(e){}
}
const diaMas = n => { const d = new Date(hoyLocalISO() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
function msgPausar(id){
  showModal(`<h3 style="margin-top:0;">🔕 No mandarle mensajes por ahora</h3>
    <div class="field"><label>¿Por qué?</label><textarea id="mp_motivo" rows="2" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Ej. va a traer su unidad por la garantía del faro"></textarea></div>
    <div class="field"><label>¿Qué día se le vuelve a avisar?</label><input id="mp_hasta" type="date" min="${diaMas(1)}" max="${diaMas(30)}" value="${diaMas(7)}"></div>
    <p class="subtle" style="font-size:13px;">Ese día regresa solo a la lista. Si se pasa su fecha de entrega o ya está lista, sí hay que avisarle.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="msgGuardarPausa(${id})">Guardar</button></div>`);
}
async function msgGuardarPausa(id){
  const v = x => (document.getElementById(x) || {}).value || '';
  try{ await api('POST', `/api/mensajes-clientes/${id}/pausa`, { motivo: v('mp_motivo'), hasta: v('mp_hasta') }); toast('Listo, regresa a la lista ese día.', 'success'); closeModal(); render(); }catch(e){}
}
async function msgReanudar(id){ try{ await api('POST', `/api/mensajes-clientes/${id}/reanudar`, {}); toast('Ya se le puede volver a escribir.', 'success'); render(); }catch(e){} }
function aleEnviarWhatsapp(i, confirmado){
  const t = ALE.tarjetas[i]; if(!t) return;
  if(t.telefono_repetido && !confirmado) return showModal(`<h3 style="margin-top:0;">☎️ ¿Es el teléfono correcto?</h3>
    <p>El <b>${esc(t.telefono)}</b> también está en <b>${esc(txtTelRepetido(t.telefono_repetido))}</b>. El mensaje es para <b>${esc(t.cliente_nombre || 'el cliente')}</b>, ${esc(t.vehiculo || t.numero)}.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal();abrirFormEditarSiniestro(${t.id})">Corregirlo</button><button class="btn" onclick="aleEnviarWhatsapp(${i}, true)">Sí es, enviar</button></div>`);
  window.open(linkWhatsapp(t.telefono, t.texto), '_blank'); // en el mismo toque, para que el celular no lo bloquee
  showModal(`
    <h3>¿Le enviaste el mensaje?</h3>
    <p class="subtle">${esc(t.vehiculo || t.numero)} · ${esc(t.cliente_nombre || '')}</p>
    <p>Se abrió WhatsApp con el mensaje ya escrito. Solo toca <b>Enviar</b> en WhatsApp y regresa aquí.</p>
    <details style="margin:8px 0;"><summary class="subtle" style="cursor:pointer;">Ver el mensaje</summary><p style="white-space:pre-wrap;">${esc(t.texto || '')}</p></details>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">No lo envié</button>
      <button class="btn" onclick="aleConfirmarAviso(${i}, 'whatsapp')">Sí, ya lo envié</button>
    </div>`);
}
function aleYaAvisado(i){
  const t = ALE.tarjetas[i]; if(!t) return;
  showModal(`
    <h3>¿Ya le habías avisado?</h3>
    <p>Úsalo solo si <b>ya le diste este aviso</b> por otro medio (llamada, en persona o WhatsApp). La unidad sale de tu lista.</p>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="aleConfirmarAviso(${i}, 'ya_avisado')">Sí, ya le avisé</button>
    </div>`);
}
// 29-dic-2026: "Ya no aplica", con motivo (mensaje atrasado o fuera de lugar).
function modalNoAplica(accion){
  showModal(`<h3 style="margin-top:0;">¿Por qué ya no aplica?</h3><p class="subtle" style="margin-top:0;">Sale de la lista y queda anotado; lo ve Roberto.</p>
    <textarea id="na_motivo" rows="3" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Ej. el cliente ya trajo su unidad y ya está en taller"></textarea>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="${accion}">Quitar de la lista</button></div>`);
}
const aleNoAplica = i => modalNoAplica(`guardarNoAplica('/api/inicio-alejandra/${ALE.tarjetas[i].id}/aviso', { codigo:'${ALE.tarjetas[i].codigo}', tipo:'aviso', modo:'no_aplica' })`);
const pendienteNoAplica = id => modalNoAplica(`guardarNoAplica('/api/tareas/${id}/no-aplica', {})`);
async function guardarNoAplica(ruta, datos){
  try{ await api('POST', ruta, { ...datos, motivo: (document.getElementById('na_motivo') || {}).value || '' }); toast('Listo, ya no sale en la lista.', 'success'); closeModal(); render(); }catch(e){}
}
async function aleConfirmarAviso(i, modo){
  const t = ALE.tarjetas[i]; if(!t) return;
  try{
    await api('POST', `/api/inicio-alejandra/${t.id}/aviso`, { codigo: t.codigo, tipo: t.tipo, modo });
    toast('Listo, quedó registrado.', 'success');
    closeModal(); render();
  }catch(e){}
}
function aleAvisarRetraso(i){
  const t = ALE.tarjetas[i]; if(!t) return;
  window.open(linkWhatsapp(t.telefono, ''), '_blank');
  showModal(`
    <h3>Avisa que todavía no está lista</h3>
    <p>Se abrió el chat del cliente. Explícale que su unidad aún no está lista y dale la nueva fecha que te confirme Beto.</p>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Todavía no</button>
      <button class="btn" onclick="aleConfirmarRetraso(${i})">Ya le avisé</button>
    </div>`);
}
async function aleConfirmarRetraso(i){
  const t = ALE.tarjetas[i]; if(!t) return;
  try{
    await api('POST', `/api/inicio-alejandra/${t.id}/aviso`, { codigo:'retraso', modo:'whatsapp' });
    toast('Listo, quedó registrado.', 'success');
    closeModal(); render();
  }catch(e){}
}

/* ---------- Cambiar cita / agendar reingreso ---------- */
function aleCambiarCita(id, actual){
  showModal(`
    <h3>Cambiar cita</h3>
    <div class="field"><label>Nueva fecha de cita</label><input id="ale_cita" type="date" min="${hoyLocalISO()}" value="${esc(actual && actual >= hoyLocalISO() ? actual : '')}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="aleGuardarCita(${id}, null)">Guardar</button></div>`);
}
function aleQuitarCita(id){
  showModal(`
    <h3>¿El cliente ya no viene?</h3>
    <p>Se quita la cita y la unidad sale de tu lista. Úsalo solo si ya lo confirmaste con el cliente.</p>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="aleGuardarQuitarCita(${id})">Sí, quitar la cita</button>
    </div>`);
}
async function aleGuardarQuitarCita(id){
  try{
    await api('PATCH', '/api/siniestros/' + id, { cita_fecha: '' });
    toast('Cita quitada.', 'success');
    closeModal(); render();
  }catch(e){}
}
function aleAgendarReingreso(i){
  // 16-dic-2026: la cita ya es en horario fijo de "Citas a reparación" (máx. 4 por día; ver server/citasReparacion.js).
  const t = ALE.tarjetas[i]; if(!t) return;
  abrirAgendarReparacion(t.id, `${t.vehiculo || t.numero} · ${t.cliente_nombre || ''}`, t.telefono);
}

async function aleGuardarCita(id, tareaId){
  const fecha = document.getElementById('ale_cita').value;
  if(!fecha){ toast('Elige la fecha de la cita.', 'error'); return; }
  try{
    await api('PATCH', '/api/siniestros/' + id, { cita_fecha: fecha });
    if(tareaId) await api('PATCH', '/api/tareas/' + tareaId, { estado:'completada', comentario:'Cita agendada para el ' + fechaDMA(fecha) });
    toast('Cita guardada. Beto la verá como reingreso por llegar.', 'success');
    closeModal(); render();
  }catch(e){}
}

/* ---------- Recibir unidad (paso a paso) ---------- */
let ALE_REC = null;
const ALE_GASOLINA = ['Reserva', '1/4', '1/2', '3/4', 'Lleno'];
// 17-nov-2026: teléfono directo desde la tarjeta (sin abrir el expediente).
async function aleGuardarTelefono(id){
  const el = document.getElementById('aleTel' + id);
  const tel = String(el && el.value || '').replace(/\D/g, '').slice(-10);
  if(tel.length !== 10) return toast('Escribe el teléfono a 10 dígitos.', 'error');
  try{ await api('PATCH', '/api/siniestros/' + id, { cliente_telefono: tel }); toast('Listo: ya le puedes mandar su aviso.', 'success'); render(); avisarTelRepetido(id, tel, (((ALE && ALE.tarjetas) || []).find(t => t.id === id) || {}).cliente_nombre); }catch(e){}
}
async function aleRecibir(id){
  try{
    const s = await api('GET', '/api/siniestros/' + id);
    ALE_REC = { id, s, esReingreso: !!(s.fecha_admision && String(s.fecha_admision).trim()),
      datos: { ingreso_tipo: s.ingreso_tipo || '', kilometraje: '', combustible_nivel: '', llaves_entregadas: '', pertenencias: '', telefono: '' },
      // 17-nov-2026: sin teléfono no le llegan los avisos -> se pide al recibir la unidad si no lo tenemos.
      pideTelefono: String(s.cliente_telefono || '').replace(/\D/g, '').length < 10 };
    // 19-nov-2026: alta por volante -> primero se confirman los datos del volante con la unidad.
    if(s.volante_origen && !s.volante_confirmado_en) volanteConfirmar(id, () => aleRecibir(id));
    else aleRecibirPaso1();
  }catch(e){}
}
function aleRecPaso(n){ return `<p class="subtle" style="margin:0 0 8px;">Paso ${n} de 3</p>`; }
function aleRecibirPaso1(){
  const r = ALE_REC, d = r.datos;
  const opc = (campo, valor, texto) => `<button type="button" class="btn ${d[campo] === valor ? '' : 'secondary'}" onclick="aleRecSet('${campo}','${valor}')">${texto}</button>`;
  showModal(`
    <h3>Recibir unidad${r.esReingreso ? ' (reingreso)' : ''}</h3>
    <p class="subtle" style="margin-top:0;">${esc(r.s.vehiculo || '')} · ${esc(r.s.placas || '')} · ${esc(r.s.cliente_nombre || '')}</p>
    ${aleRecPaso(1)}<h4 style="margin:0 0 8px;">Datos de llegada</h4>
    ${r.esReingreso ? '' : `<div class="field"><label>¿Cómo llegó?</label><div style="display:flex;gap:6px;flex-wrap:wrap;">
      ${opc('ingreso_tipo','circulando','Manejando')} ${opc('ingreso_tipo','grua','En grúa')} ${opc('ingreso_tipo','permanece','Se queda todo el proceso')}</div></div>`}
    ${r.pideTelefono ? `<div class="field"><label>📱 Teléfono del cliente (WhatsApp)</label><input id="ale_tel" type="tel" inputmode="numeric" maxlength="14" value="${esc(d.telefono)}" placeholder="10 dígitos"></div>` : ''}
    <div class="field"><label>Kilometraje</label><input id="ale_km" inputmode="numeric" value="${esc(d.kilometraje)}" placeholder="Ej. 45230"></div>
    <div class="field"><label>Gasolina</label><div style="display:flex;gap:6px;flex-wrap:wrap;">${ALE_GASOLINA.map(g => opc('combustible_nivel', g, g)).join(' ')}</div></div>
    <div class="field"><label>¿Dejó las llaves?</label><div style="display:flex;gap:6px;">${opc('llaves_entregadas','1','Sí')} ${opc('llaves_entregadas','0','No')}</div></div>
    <div class="field"><label>Pertenencias dentro de la unidad</label><textarea id="ale_pert" placeholder="Ej. silla de bebé, gato hidráulico. Si no hay, escribe: ninguna">${esc(d.pertenencias)}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="aleRecibirIrPaso2()">Siguiente →</button></div>`);
}
function aleRecGuardarCampos(){
  const km = document.getElementById('ale_km'), pert = document.getElementById('ale_pert'), tel = document.getElementById('ale_tel');
  if(tel) ALE_REC.datos.telefono = tel.value.replace(/\D/g, '').slice(-10);
  if(km) ALE_REC.datos.kilometraje = km.value.trim();
  if(pert) ALE_REC.datos.pertenencias = pert.value.trim();
}
function aleRecSet(campo, valor){ aleRecGuardarCampos(); ALE_REC.datos[campo] = valor; aleRecibirPaso1(); }
function aleRecibirIrPaso2(){
  aleRecGuardarCampos();
  const r = ALE_REC, d = r.datos, faltan = [];
  if(r.pideTelefono && String(d.telefono || '').length !== 10) faltan.push('teléfono del cliente a 10 dígitos');
  if(!r.esReingreso && !d.ingreso_tipo) faltan.push('cómo llegó');
  if(!d.kilometraje) faltan.push('kilometraje');
  if(!d.combustible_nivel) faltan.push('gasolina');
  if(d.llaves_entregadas === '') faltan.push('si dejó las llaves');
  if(!d.pertenencias) faltan.push('pertenencias (o "ninguna")');
  if(faltan.length){ toast('Falta: ' + faltan.join(', ') + '.', 'error'); return; }
  aleRecibirPaso2();
}
async function aleRecibirPaso2(){
  const r = ALE_REC;
  let c = { fotos: 0, minimo: 4 };
  try{ c = await api('GET', `/api/inicio-alejandra/${r.id}/fotos-recepcion`); }catch(e){}
  const listas = c.fotos >= c.minimo;
  showModal(`
    <h3>Recibir unidad</h3>
    ${aleRecPaso(2)}<h4 style="margin:0 0 8px;">Fotos de recepción</h4>
    <p>Toma mínimo <b>${c.minimo} fotos</b>: frente, atrás, lado izquierdo y lado derecho. Agrega también cualquier golpe o detalle que veas.</p>
    <p style="font-size:18px;"><span class="badge ${listas ? 'verde' : 'ambar'}" style="font-size:14px;">Llevas ${c.fotos} de ${c.minimo}</span></p>
    <button class="btn ${listas ? 'secondary' : ''}" onclick="FotosSC.abrirSubirFotos(${r.id}, 'recepcion', { titulo:'Fotos de recepción', alTerminar: () => aleRecibirPaso2() })">📷 ${c.fotos ? 'Agregar más fotos' : 'Tomar fotos'}</button>
    <div class="modal-actions">
      <button class="btn secondary" onclick="aleRecibirPaso1()">← Atrás</button>
      <button class="btn" ${listas ? '' : 'disabled'} onclick="aleRecibirGuardar()">Siguiente →</button>
    </div>`);
}
async function aleRecibirGuardar(){
  const r = ALE_REC, d = r.datos, s = r.s;
  const hoy = hoyLocalISO();
  try{
    await api('POST', `/api/inicio-alejandra/${r.id}/llego`, {});
    const cambios = { kilometraje: d.kilometraje, combustible_nivel: d.combustible_nivel, llaves_entregadas: Number(d.llaves_entregadas),
      pertenencias: d.pertenencias, ubicacion: 'Piso' };
    if(r.pideTelefono && d.telefono) cambios.cliente_telefono = d.telefono;
    if(!r.esReingreso){ cambios.fecha_admision = hoy; cambios.ingreso_tipo = d.ingreso_tipo; }
    if(!s.estado_admision) cambios.estado_admision = 'admitido';
    if(s.tipo_reparacion === 'AUTO_SURTIDO' && !s.autosurtido_reingreso_en && r.esReingreso) cambios.autosurtido_reingreso_en = hoy;
    await api('PATCH', '/api/siniestros/' + r.id, cambios);
  }catch(e){ if(e.data && e.data.codigo === 'FOTOS_RECEPCION') aleRecibirPaso2(); return; }
  // Paso 3: lo que sigue (inventario y bienvenida). Se pide el inicio de nuevo para tener listo el mensaje
  // de bienvenida; el botón de WhatsApp se toca directamente (el celular bloquea ventanas abiertas solas).
  let i = -1, faltantes = [];
  try{
    const d2 = await api('GET', '/api/inicio-alejandra');
    ALE.tarjetas = d2.tarjetas;
    i = ALE.tarjetas.findIndex(t => t.id === r.id && t.tipo === 'aviso' && t.codigo === '5.1');
    const s2 = await api('GET', '/api/siniestros/' + r.id);
    faltantes = (s2.admision_faltantes || []).filter(f => f !== 'Llaves entregadas');
  }catch(e){}
  const bienvenida = ALE.tarjetas[i];
  showModal(`
    <h3>✅ Unidad recibida</h3>
    ${aleRecPaso(3)}
    <p>Beto ya la ve en el taller. Termina con estos pasos:</p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn secondary" onclick="imprimirInventarioFisico(${r.id})">🖨️ Imprimir inventario para que lo firme el cliente</button>
      ${faltantes.includes('Inventario físico/fotográfico') ? `<label class="btn secondary" style="text-align:center;">📷 Foto del inventario firmado<input type="file" accept="image/*,.pdf" hidden onchange="aleSubirDoc(this, ${r.id}, 'inventario_fisico')"></label>` : ''}
      ${faltantes.includes('Orden de admisión') ? `<label class="btn secondary" style="text-align:center;">📷 Foto de la orden de admisión<input type="file" accept="image/*,.pdf" hidden onchange="aleSubirDoc(this, ${r.id}, 'orden_admision')"></label>` : ''}
      ${bienvenida ? (bienvenida.telefono ? `<button class="btn" onclick="aleEnviarWhatsapp(${i})">📲 Enviar bienvenida por WhatsApp</button>` : `<span class="badge rojo">Falta el teléfono del cliente para mandarle la bienvenida</span>`) : ''}
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal(); render();">Terminar</button></div>`);
}
async function aleSubirDoc(input, id, tipo){
  const file = input.files && input.files[0]; if(!file) return;
  const fd = new FormData();
  fd.append('archivo', file); fd.append('entidad_tipo', 'siniestro'); fd.append('entidad_id', id); fd.append('tipo', tipo);
  const res = await fetch('/api/archivos', { method:'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ toast(data.error || 'No se pudo subir.', 'error'); return; }
  toast('Documento guardado.', 'success');
  const label = input.closest('label'); if(label){ label.classList.add('hidden'); }
}

/* ===================== ALTA POR VOLANTE (19-nov-2026) =====================
   Roberto: ANA e Inbursa mandan el volante de reparación al asignar una unidad; se da de alta antes de que llegue y
   "debe quedar por confirmar la información con Alejandra o quien reciba en taller". Ver server/volantes.js. */
const VOLANTE_EXPLICACION = 'Alta por volante: la aseguradora nos asignó esta unidad y la dimos de alta con los datos del volante del ajustador, antes de que llegue. Cuando llegue, confirma esos datos con la unidad y el cliente.';
async function volanteConfirmar(id, alTerminar){
  const s = await api('GET', '/api/siniestros/' + id);
  const campo = (k, label, extra = '') => `<div class="field"><label>${label}</label><input id="vol_${k}" value="${esc(s[k] || '')}" ${extra}></div>`;
  showModal(`
    <h3 style="margin-top:0;">📄 Confirma los datos del volante</h3>
    <div class="fg-aviso" style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:10px;">${esc(VOLANTE_EXPLICACION)} Si algo no coincide, corrígelo aquí.</div>
    <p class="subtle" style="margin-top:0;">Siniestro ${esc(s.numero)} · ${esc(s.aseguradora || '')}${s.volante_vigencia ? ' · volante vigente hasta ' + esc(String(s.volante_vigencia).slice(0, 10)) : ''}</p>
    ${campo('vehiculo', 'Vehículo (marca, modelo, año, color)')}
    ${campo('placas', 'Placas')}${campo('vin', 'VIN / No. de serie')}
    ${campo('cliente_nombre', 'Nombre del cliente')}
    ${campo('cliente_telefono', 'Teléfono del cliente', 'type="tel" inputmode="numeric"')}${campo('cliente_correo', 'Correo del cliente', 'type="email"')}
    <div class="field"><label>¿Aplica deducible?</label><select id="vol_deducible"><option value="1" ${s.deducible_aplica ? 'selected' : ''}>Sí</option><option value="0" ${s.deducible_aplica === 0 ? 'selected' : ''}>No</option></select></div>
    ${s.notas ? `<details style="margin-bottom:8px;"><summary class="subtle">Ver lo que decía el volante</summary><div class="subtle" style="white-space:pre-wrap;margin-top:6px;">${esc(s.notas)}</div></details>` : ''}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" id="vol_ok">✅ Datos confirmados</button></div>`);
  document.getElementById('vol_ok').addEventListener('click', async () => {
    const v = k => document.getElementById('vol_' + k).value.trim();
    try{
      await api('POST', `/api/siniestros/${id}/confirmar-volante`, { vehiculo: v('vehiculo'), placas: v('placas').toUpperCase(), vin: v('vin').toUpperCase(),
        cliente_nombre: v('cliente_nombre'), cliente_telefono: v('cliente_telefono'), cliente_correo: v('cliente_correo'), deducible_aplica: v('deducible') });
      toast('Datos del volante confirmados.', 'success');
      closeModal();
      if(alTerminar) alTerminar(); else render();
    }catch(e){}
  });
}
// Alta de siniestro: si placas/VIN coinciden con una unidad por volante que no ha llegado, se pregunta si es la misma.
async function crearSiniestroRevisandoVolante(body){
  try{ return await api('POST', '/api/siniestros', body, { silent: true }); }
  catch(e){
    // 27-nov-2026: también pregunta si las placas ya están en una unidad activa (ahora registra más gente).
    if(!(e.data && (e.data.coincide_volante || e.data.coincide_unidad))){ toast(e.message, 'error'); throw e; }
    const c = e.data.coincide_volante || e.data.coincide_unidad;
    const otro = await new Promise(resolve => {
      showModal(`<h3 style="margin-top:0;">${e.data.coincide_volante ? '📄' : '🚗'} ¿Es la misma unidad?</h3><p>${esc(e.message)}</p>
        ${e.data.coincide_volante ? `<p class="subtle">${esc(VOLANTE_EXPLICACION)}</p>` : '<p class="subtle">Si es la misma, te llevo a su expediente y no se crea otra. Si es otro siniestro del mismo carro, se crea aparte.</p>'}
        <div class="modal-actions"><button class="btn secondary" id="vol_no">No, es otro siniestro</button><button class="btn" id="vol_si">Sí, es la misma</button></div>`);
      document.getElementById('vol_si').addEventListener('click', () => resolve(false));
      document.getElementById('vol_no').addEventListener('click', () => resolve(true));
    });
    if(!otro){ closeModal(); goSiniestro(c.id); const err = new Error('misma_unidad'); err.data = { manejado: true }; throw err; }
    closeModal();
    return await api('POST', '/api/siniestros', { ...body, es_otro_siniestro: 1 });
  }
}

/* ---------- Entregar unidad (paso a paso) ---------- */
let ALE_ENT = null;
async function aleEntregar(id){
  try{
    const s = await api('GET', '/api/siniestros/' + id);
    // 16-dic-2026: antes de llenar la entrega, ver si falta algo (fotos de la unidad limpia, calidad por otra persona).
    const pe = await api('GET', `/api/siniestros/${id}/puede-entregar`, null, { silent: true }).catch(() => null);
    // 29-dic-2026: el deducible se contesta dentro del mismo paso a paso, no detiene aquí.
    if(pe) pe.faltan = pe.faltan.filter(f => f.codigo !== 'DEDUCIBLE');
    if(pe && pe.faltan.length){
      showModal(`<h3>Todavía no se puede entregar</h3><p class="subtle" style="margin-top:0;">${esc(s.vehiculo || '')} · ${esc(s.placas || '')}</p>
        ${pe.faltan.map(f => `<div class="section" style="margin:6px 0;padding:10px;border-left:4px solid #dc2626;">${esc(f.texto)}</div>`).join('')}
        <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button>
        ${pe.faltan.some(f => f.codigo === 'FOTOS_TERMINADO') ? `<button class="btn" onclick="closeModal();goSiniestro(${id})">📷 Subir fotos (etapa Terminado)</button>` : ''}</div>`);
      return;
    }
    // 30-nov-2026: avisos del taller que el cliente todavía no contesta (batería, llantas...).
    const hz = await api('GET', '/api/hallazgos-cliente?siniestro_id=' + id, null, { silent: true }).catch(() => ({ avisos: [] }));
    ALE_ENT = { id, s, riesgo: (pe && pe.riesgo_encuesta) || [], hallazgos: hz.avisos || [], d: { fecha: hoyLocalISO(), receptor: s.cliente_nombre || '', ine: '',
      deducible: Number(s.deducible_aplica) === 0 && s.deducible_aplica != null ? 'no_aplica' : s.deducible_pagado_confirmado_en ? 'ya' : s.deducible_excepcion_motivo ? 'excepcion' : '', km: '', gasolina: '', llaves: '', finiquito: '', encuesta: '', correo: s.cliente_correo || '', motivo: '', pendiente: '', vale: '' } };
    aleEntregarPaso();
  }catch(e){}
}
function aleEntregarPaso(){
  const { s, d } = ALE_ENT;
  const opc = (campo, valor, texto) => `<button type="button" class="btn ${d[campo] === valor ? '' : 'secondary'}" onclick="aleEntSet('${campo}','${valor}')">${texto}</button>`;
  const fila = (n, titulo, cuerpo) => `<div class="field"><label><b>${n}.</b> ${titulo}</label>${cuerpo}</div>`;
  const esGnp = String(s.aseguradora || '').toUpperCase() === 'GNP';
  const preguntaDed = d.deducible !== 'no_aplica'; // 29-dic-2026: también si nadie definió si lleva
  showModal(`
    <h3>Entregar unidad</h3>
    <p class="subtle" style="margin-top:0;">${esc(s.vehiculo || '')} · ${esc(s.placas || '')} · ${esc(s.aseguradora || '')}</p>
    ${(ALE_ENT.hallazgos || []).length ? `<div class="section" style="margin:0 0 10px;padding:10px;border-left:4px solid #f59e0b;">⚠ <b>Antes de entregar, coméntale al cliente:</b>${ALE_ENT.hallazgos.map(h => `<div>🔧 ${esc(h.descripcion)}</div>`).join('')}<div class="subtle">Todavía no está anotada su respuesta. Anótala en "Avisos del taller para el cliente".</div></div>` : ''}
    <p>Revisa cada punto con el cliente, en este orden:</p>
    <div class="field"><label>Fecha en que se entregó</label><input id="ale_ent_fecha" type="date" max="${hoyLocalISO()}" value="${esc(d.fecha)}"></div>
    ${fila(1, '¿Quién recibe la unidad?', `<input id="ale_ent_receptor" value="${esc(d.receptor)}">`)}
    ${fila(2, '¿Mostró su INE?', `<div style="display:flex;gap:6px;">${opc('ine','si','Sí')} ${opc('ine','no','No')}</div>`)}
    ${preguntaDed ? fila(3, 'Deducible: ¿ya lo pagó? (pide el comprobante)', d.deducible === 'ya' ? `<span class="badge verde">Pagado</span> confirmado el ${esc(fechaDMA(s.deducible_pagado_confirmado_en))}`
      : d.deducible === 'excepcion' ? `<span class="badge ambar">Roberto autorizó entregar sin pago</span> ${esc(s.deducible_excepcion_motivo)}`
      : `<div style="display:flex;gap:6px;flex-wrap:wrap;">${opc('deducible','pagado','Sí, ya pagó')} ${opc('deducible','pendiente','No ha pagado')}${s.deducible_aplica == null ? ' ' + opc('deducible','no_lleva','No lleva deducible') : ''}</div>
        ${d.deducible === 'pendiente' ? `<div class="section" style="margin:8px 0 0;padding:10px;border-left:4px solid #dc2626;">No se entrega hasta que lo pague.${currentUser.rol === 'admin' ? ` <button class="btn small secondary" onclick="deducibleExcepcion(${s.id})">Autorizar sin pago</button>` : ' Solo Roberto puede autorizarlo.'}</div>` : ''}`) : ''}
    ${fila(preguntaDed ? 4 : 3, 'Kilometraje al entregar', `<input id="ale_ent_km" inputmode="numeric" value="${esc(d.km)}">`)}
    ${fila(preguntaDed ? 5 : 4, 'Gasolina al entregar', `<div style="display:flex;gap:6px;flex-wrap:wrap;">${ALE_GASOLINA.map(g => opc('gasolina', g, g)).join(' ')}</div>`)}
    ${fila(preguntaDed ? 6 : 5, '¿Se le entregaron las llaves?', `<div style="display:flex;gap:6px;">${opc('llaves','1','Sí')} ${opc('llaves','0','No')}</div>`)}
    ${fila(preguntaDed ? 7 : 6, '¿Firmó el finiquito?', `<div style="display:flex;gap:6px;flex-wrap:wrap;">${opc('finiquito','firmado','Sí, firmó')} ${opc('finiquito','inconformidad_abierta','No, tiene una inconformidad')}</div>`)}
    ${esGnp && (ALE_ENT.riesgo || []).length ? `<div class="section" style="margin:0 0 10px;padding:10px;border-left:4px solid #dc2626;">⚠️ <b>Cuidado con la encuesta:</b> este cliente ${esc(ALE_ENT.riesgo.join(', '))}. Pregúntale directamente si se va contento; si algo no le gustó, marca "No" y no le menciones la encuesta.</div>` : '' /* 16-dic-2026 */}
    ${esGnp ? fila(preguntaDed ? 8 : 7, '¿Se va conforme con la reparación y la atención?', `<div style="display:flex;gap:6px;flex-wrap:wrap;">${opc('encuesta','enviada','Sí, conforme')} ${opc('encuesta','no_solicitar','No, algo no le gustó')}</div>
      ${d.encuesta === 'enviada' ? `<div class="subtle" style="margin:8px 0 4px;">Confirma su correo: ahí le llega la encuesta de GNP en 1 o 2 días. Pídele que la conteste y que revise también su correo no deseado.</div><input id="ale_ent_correo" type="email" placeholder="correo del cliente" value="${esc(d.correo)}">` : ''}
      ${d.encuesta === 'no_solicitar' ? `<div class="subtle" style="margin:8px 0 4px;"><b>No le menciones la encuesta.</b> Trata de resolverlo antes de que se vaya; a Roberto le aparece en su inicio.</div><textarea id="ale_ent_motivo" placeholder="¿Qué no le gustó?">${esc(d.motivo)}</textarea>` : ''}`) : ''}
    <div class="field" id="ale_ent_obs_wrap" style="display:${d.finiquito === 'inconformidad_abierta' ? 'block' : 'none'}"><label>¿Cuál es la inconformidad?</label><textarea id="ale_ent_obs">${esc(d.obs || '')}</textarea></div>
    ${fila('🧾', '¿Queda algo pendiente con vale? (ej. una pieza por instalar)', `<div style="display:flex;gap:6px;">${opc('pendiente','no','No, todo completo')} ${opc('pendiente','si','Sí, se le da vale')}</div>
      ${d.pendiente === 'si' ? `<input id="ale_ent_vale" style="margin-top:8px;" placeholder="¿Qué quedó pendiente?" value="${esc(d.vale)}"><div class="subtle" style="margin-top:4px;">Después puedes subir la foto del vale en "Entregadas con pendiente".</div>` : ''}`)}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="aleEntregarGuardar()">✅ Unidad entregada</button></div>`, true);
}
function aleEntGuardarCampos(){
  const g = id => document.getElementById(id);
  if(g('ale_ent_fecha')) ALE_ENT.d.fecha = g('ale_ent_fecha').value;
  if(g('ale_ent_receptor')) ALE_ENT.d.receptor = g('ale_ent_receptor').value.trim();
  if(g('ale_ent_km')) ALE_ENT.d.km = g('ale_ent_km').value.trim();
  if(g('ale_ent_obs')) ALE_ENT.d.obs = g('ale_ent_obs').value.trim();
  if(g('ale_ent_correo')) ALE_ENT.d.correo = g('ale_ent_correo').value.trim();
  if(g('ale_ent_motivo')) ALE_ENT.d.motivo = g('ale_ent_motivo').value.trim();
  if(g('ale_ent_vale')) ALE_ENT.d.vale = g('ale_ent_vale').value.trim();
}
function aleEntSet(campo, valor){ aleEntGuardarCampos(); ALE_ENT.d[campo] = valor; aleEntregarPaso(); }
async function aleEntregarGuardar(){
  aleEntGuardarCampos();
  const { id, s, d } = ALE_ENT, faltan = [];
  const esGnp = String(s.aseguradora || '').toUpperCase() === 'GNP';
  if(!d.fecha) faltan.push('fecha de entrega');
  if(!d.receptor) faltan.push('quién recibe');
  if(!d.ine) faltan.push('INE');
  if(!d.deducible) faltan.push('deducible');
  if(!d.km) faltan.push('kilometraje');
  if(!d.gasolina) faltan.push('gasolina');
  if(d.llaves === '') faltan.push('llaves');
  if(!d.finiquito) faltan.push('finiquito');
  // 11-nov-2026: la encuesta de GNP llega días después; en la entrega solo se ve si se va conforme (Roberto: "es mejor
  // sin respuesta a una mala calificación"). Conforme -> se le pide; inconforme -> no se le menciona y se anota el motivo.
  if(esGnp && !d.encuesta) faltan.push('si se va conforme');
  if(esGnp && d.encuesta === 'enviada' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.correo || '')) faltan.push('correo del cliente');
  if(esGnp && d.encuesta === 'no_solicitar' && !d.motivo) faltan.push('qué no le gustó');
  if(faltan.length){ toast('Falta: ' + faltan.join(', ') + '.', 'error'); return; }
  if(d.ine !== 'si'){ toast('Sin INE no se entrega la unidad. Pídele su identificación.', 'error'); return; }
  if(d.deducible === 'pendiente'){ toast('El deducible no está pagado: no se entrega la unidad hasta que lo pague.', 'error'); return; }
  if(d.finiquito === 'inconformidad_abierta' && !d.obs){ toast('Escribe cuál es la inconformidad.', 'error'); return; }
  if(!d.pendiente){ toast('Falta: si queda algo pendiente con vale.', 'error'); return; }
  if(d.pendiente === 'si' && !d.vale){ toast('Escribe qué quedó pendiente.', 'error'); return; }
  const hoy = d.fecha; // 29-dic-2026: puede registrarse al día siguiente con su fecha real
  try{
    await api('PATCH', '/api/siniestros/' + id, {
      entrega_receptor: d.receptor, entrega_identificacion: 'INE', entrega_kilometraje: d.km, entrega_combustible: d.gasolina,
      entrega_llaves_entregadas: Number(d.llaves), estado_entrega: d.finiquito === 'firmado' ? 'entregado' : 'entregado_con_observacion',
      ...(d.deducible === 'pagado' ? { deducible_aplica: 1, deducible_pagado_confirmado_en: hoyLocalISO() } : d.deducible === 'no_lleva' ? { deducible_aplica: 0 } : {}),
      ...(esGnp ? { entrega_encuesta_gnp_solicitada: d.encuesta === 'enviada' ? 1 : 0, encuesta_estado: d.encuesta,
        ...(d.encuesta === 'enviada' ? { cliente_correo: d.correo } : { encuesta_comentarios: 'Inconforme en la entrega: ' + d.motivo }) } : {})
    });
    await api('PATCH', `/api/siniestros/${id}/entrega`, { fecha_entrega_real: hoy });
    // El finiquito firmado exige la entrega ya registrada, por eso va al final.
    await api('PATCH', '/api/siniestros/' + id, { finiquito_estado: d.finiquito, finiquito_fecha: hoy, ...(d.obs ? { finiquito_observacion: d.obs } : {}) });
    // 18-nov-2026 (Roberto): entregada con vale -> queda en "Entregadas con pendiente" hasta instalar lo pendiente.
    if(d.pendiente === 'si') await api('POST', '/api/vales-pendientes', { siniestro_id: id, pieza_pendiente: d.vale, fecha_entrega_vehiculo: hoy });
    toast(d.pendiente === 'si' ? 'Unidad entregada con vale pendiente. Agenda la cita para instalarlo.' : 'Unidad entregada. Pasa el expediente completo a Angélica.', 'success', 6000);
    closeModal(); render();
  }catch(e){}
}

/* ===================== Piezas comunes de los inicios por persona (6-nov-2026) ===================== */
function tarjetaNumeroInicio(num, texto, color, destino){
  return `<div class="card ${color}" onclick="irASeccionInicio('${destino}')"><div class="num">${num}</div><div class="label">${texto}</div></div>`;
}
function irASeccionInicio(id){
  const el = document.getElementById('sec-' + id);
  if(el) el.scrollIntoView({ behavior:'smooth', block:'start' });
  else toast('No hay pendientes de este tipo.', 'success');
}
const INI_VER_TODO = {};
/* ===================== Agenda de revisiones (12-dic-2026) =====================
   Orlando: "me las traslapa una con otra ... a veces solo me avisa cuando ya está el carro aquí". Roberto: sábado de 9 a
   12; caben dos por hora (25-30 min) salvo daño fuerte; para tránsito no siempre hay todos los datos. Ver
   server/agendaRevisiones.js. Orlando, Alejandra (y Roberto) agendan; Orlando también las de piso (grúa). */
let AG_DESDE = null, AG_DATA = null;
const AG_DIAS = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const agFecha = f => { const d = new Date(f + 'T12:00:00Z'); return `${AG_DIAS[d.getUTCDay()]} ${f.slice(8,10)}/${f.slice(5,7)}`; };
const agHora = h => { const [a, b] = h.split(':').map(Number); return `${a > 12 ? a - 12 : a}:${String(b).padStart(2,'0')} ${a >= 12 ? 'pm' : 'am'}`; };
const AG_ESTADO = { agendada:['azul','Agendada'], llego:['verde','✅ Llegó'], no_llego:['rojo','No llegó'] };
async function bloqueRevisionesHoy(){
  if(!currentUser || !['orlando','vanessa','atencion_cliente'].includes(currentUser.rol)) return '';
  let d; try{ d = await api('GET', '/api/agenda-revisiones?dias=1', null, { silent:true }); }catch(e){ return ''; }
  const dia = (d.dias || []).find(x => x.fecha === d.hoy);
  const citas = dia ? dia.citas.filter(c => c.estado === 'agendada' || c.estado === 'llego') : [];
  return seccionInicio('rev-hoy', '📅 Revisiones de hoy', 'Toca para ver la agenda completa.', citas,
    c => `<div class="card" style="text-align:left;padding:8px 12px;margin:6px 0;cursor:pointer;" onclick="state.view='agenda';render();">
      <b>${agHora(c.hora)}</b>${c.duracion >= 60 ? ' <span class="badge ambar">Daño fuerte</span>' : ''} · ${esc(c.vehiculo || '')} ${c.cliente_nombre ? '· ' + esc(c.cliente_nombre) : ''}
      <span class="badge ${AG_ESTADO[c.estado][0]}">${AG_ESTADO[c.estado][1]}</span></div>`);
}
// 23-dic-2026. Roberto: "el sistema también debe avisar que se debe reprogramar por inasistencia". Sale en el inicio de
// Vanessa, Dani, Ale y Roberto, y arriba de la agenda, hasta que se le da nueva fecha o se cancela.
function agPorReprogramar(lista){
  return seccionInicio('rev-reprog', '📞 Citas por reprogramar', 'No llegaron a su cita: llámales para darles nueva fecha.', lista || [], c => {
    const tel = String(c.cliente_telefono || '').replace(/\D/g, '');
    const b = (txt, accion, cls) => `<button class="btn small ${cls || 'secondary'}" onclick="agAccion(${c.id}, '${accion}')">${txt}</button>`;
    return `<div class="card" style="text-align:left;padding:10px 12px;margin:6px 0;border-left:4px solid #dc2626;">
      <div><b>${esc(c.vehiculo || 'Sin vehículo')}</b> <span class="badge ${c.sin_marcar ? 'ambar' : 'rojo'}">${c.sin_marcar ? '¿Llegó? Sin marcar' : 'No llegó'}</span></div>
      <div class="subtle" style="font-size:13px;margin:2px 0 6px;">Cita: ${agFecha(c.fecha)} ${agHora(c.hora)}${[c.cliente_nombre, c.aseguradora, c.numero_siniestro].filter(Boolean).map(x => ' · ' + esc(x)).join('')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${c.sin_marcar ? b('🚗 Llegó', 'llego', ' ') + b('No llegó', 'no_llego') : ''}
        ${tel ? `<a class="btn small secondary" href="tel:${tel}">📞 ${esc(c.cliente_telefono)}</a>` : ''}
        <button class="btn small" onclick="agReprogramar(${c.id})">📅 Nueva fecha</button>
        ${b('Cancelar cita', 'cancelar', 'ghost')}
      </div></div>`;
  });
}
async function bloquePorReprogramar(){
  if(!currentUser || !['vanessa','operativo','atencion_cliente','admin','jefe'].includes(currentUser.rol)) return '';
  try{ return agPorReprogramar((await api('GET', '/api/agenda-revisiones?dias=1', null, { silent:true })).por_reprogramar); }catch(e){ return ''; }
}
async function agReprogramar(id){
  try{ AG_DATA = await api('GET', '/api/agenda-revisiones?dias=12'); }catch(e){ return; }
  agMover(id);
}
async function viewAgenda(){
  const q = AG_DESDE ? `?desde=${AG_DESDE}&dias=6` : '?dias=6';
  AG_DATA = await api('GET', '/api/agenda-revisiones' + q);
  const d = AG_DATA, dias = d.dias || [];
  const mover = n => { const base = new Date(((dias[0] && dias[0].fecha) || d.hoy) + 'T12:00:00Z'); base.setUTCDate(base.getUTCDate() + n); return base.toISOString().slice(0, 10); };
  const piso = d.piso_sin_agenda || [];
  return `<div class="section" style="padding:14px;">
    <h2 style="margin:0 0 4px;">📅 Agenda de revisiones</h2>
    <p class="subtle" style="margin:0 0 10px;">Lunes a viernes 10 a 2 y 3 a 5 · sábado 9 a 12. Dos por hora (media hora cada una); un daño fuerte ocupa la hora completa. Los horarios ocupados no se pueden usar.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
      <button class="btn small secondary" onclick="AG_DESDE='${mover(-7)}';render();">◀ Semana anterior</button>
      <button class="btn small secondary" onclick="AG_DESDE=null;render();">Hoy</button>
      <button class="btn small secondary" onclick="AG_DESDE='${mover(7)}';render();">Semana siguiente ▶</button>
      <button class="btn small" style="margin-left:auto;" onclick="agNueva('transito')">➕ Agendar revisión</button>
    </div>
    ${agPorReprogramar(d.por_reprogramar)}
    ${piso.length ? `<details id="ag-piso" ${secEstado('ag-piso') === false ? '' : 'open'} ontoggle="secGuardar('ag-piso', this.open)" style="margin:6px 0 14px;"><summary style="cursor:pointer;font-weight:700;">🏭 En piso sin revisión agendada <span class="badge gris">${piso.length}</span></summary>
      ${piso.map(u => `<div class="card" style="text-align:left;padding:8px 12px;margin:6px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <span>${esc([u.vehiculo, u.placas, u.aseguradora, u.numero].filter(Boolean).join(' · '))}${u.fecha_ingreso ? ` <span class="subtle">· ingresó ${fechaCorta(u.fecha_ingreso)}</span>` : ''}</span>
        <button class="btn small" style="margin-left:auto;" onclick="agNueva('piso', ${u.id})">Agendar</button></div>`).join('')}</details>` : ''}
    ${dias.map(agDia).join('')}
  </div>`;
}
function agDia(dia){
  const citaDe = id => dia.citas.find(c => c.id === id);
  const sueltas = dia.citas.filter(c => c.estado === 'no_llego');
  return `<div class="card" style="text-align:left;padding:10px 12px;margin:10px 0;${dia.fecha === AG_DATA.hoy ? 'border:2px solid #2563eb;' : ''}">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><b style="font-size:17px;">${agFecha(dia.fecha)}${dia.fecha === AG_DATA.hoy ? ' · hoy' : ''}</b>
      <span class="badge ${dia.libres ? 'verde' : 'gris'}">${dia.libres} libre(s)</span></div>
    ${dia.horarios.map(h => {
      if(h.continua) return `<div style="display:flex;gap:10px;padding:4px 0;border-top:1px solid #e5e7eb;opacity:.6;"><span style="width:78px;flex:none;white-space:nowrap;font-weight:600;">${agHora(h.hora)}</span><span class="subtle">↳ sigue el daño fuerte</span></div>`;
      const c = h.cita_id ? citaDe(h.cita_id) : null;
      if(c) return `<div style="display:flex;gap:10px;padding:6px 0;border-top:1px solid #e5e7eb;"><span style="width:78px;flex:none;white-space:nowrap;font-weight:600;">${agHora(h.hora)}</span><div style="flex:1;">${agCita(c)}</div></div>`;
      return `<div style="display:flex;gap:10px;padding:4px 0;border-top:1px solid #e5e7eb;align-items:center;"><span style="width:78px;flex:none;white-space:nowrap;font-weight:600;color:#64748b;">${agHora(h.hora)}</span>
        ${h.pasada ? '<span class="subtle">—</span>' : `<button class="btn small ghost" onclick="agNueva('transito', null, '${dia.fecha}', '${h.hora}')">+ Libre</button>`}</div>`;
    }).join('')}
    ${sueltas.length ? `<div style="margin-top:8px;"><b>No llegaron</b>${sueltas.map(c => `<div style="margin:4px 0;">${agHora(c.hora)} · ${agCita(c)}</div>`).join('')}</div>` : ''}
  </div>`;
}
function agCita(c){
  const tel = String(c.cliente_telefono || '').replace(/\D/g, '');
  const b = (txt, accion, cls = 'btn small') => `<button class="${cls}" onclick="agAccion(${c.id}, '${accion}')">${txt}</button>`;
  return `<div><b>${esc(c.vehiculo || 'Sin vehículo')}</b>${c.placas ? ' · ' + esc(c.placas) : ''} <span class="badge ${c.tipo === 'piso' ? 'gris' : 'azul'}">${c.tipo === 'piso' ? 'Piso' : 'Tránsito'}</span>
      ${c.duracion >= 60 ? '<span class="badge ambar">Daño fuerte · 1 h</span>' : ''} <span class="badge ${(AG_ESTADO[c.estado] || ['gris'])[0]}">${(AG_ESTADO[c.estado] || ['', c.estado])[1]}</span></div>
    <div class="subtle" style="font-size:13px;">${[c.cliente_nombre, tel ? `<a href="tel:${tel}">${esc(c.cliente_telefono)}</a>` : '', c.aseguradora, c.numero_siniestro].filter(Boolean).map(x => x.startsWith('<a') ? x : esc(x)).join(' · ')}
      ${c.creado_por_nombre ? ` · agendó ${esc(String(c.creado_por_nombre).split(' ')[0])}` : ''}</div>
    ${c.notas ? `<div class="subtle" style="font-size:13px;">📝 ${esc(c.notas)}</div>` : ''}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
      ${c.estado === 'agendada' ? b('🚗 Llegó', 'llego') + b('No llegó', 'no_llego', 'btn small secondary') : ''}
      ${['agendada','no_llego'].includes(c.estado) ? `<button class="btn small secondary" onclick="agMover(${c.id})">Mover</button>` + b('Cancelar', 'cancelar', 'btn small ghost') : ''}
      ${!c.siniestro_id ? `<button class="btn small ghost" onclick="agLigar(${c.id})">🔗 Ligar a la unidad</button>` : `<button class="btn small ghost" onclick="goSiniestro(${c.siniestro_id})">Ver unidad</button>`}
    </div>`;
}
function agOpcionesHorario(fecha, duracion, excepto){
  const dia = (AG_DATA.dias || []).find(x => x.fecha === fecha); if(!dia) return '';
  const libre = h => h && !h.pasada && !(h.ocupado && h.cita_id !== excepto);
  const mas30 = t => { const m = Number(t.slice(0,2)) * 60 + Number(t.slice(3)) + 30; return `${String(Math.floor(m / 60)).padStart(2,'0')}:${String(m % 60).padStart(2,'0')}`; };
  const op = dia.horarios.filter(h => libre(h) && (duracion < 60 || libre(dia.horarios.find(x => x.hora === mas30(h.hora)))))
    .map(h => `<option value="${h.hora}">${agHora(h.hora)}</option>`).join('');
  return op || '<option value="">Sin horarios libres</option>';
}
function agNueva(tipo, siniestroId, fecha, hora){
  const dias = (AG_DATA && AG_DATA.dias) || [];
  const f0 = fecha || (dias.find(d => d.libres) || dias[0] || {}).fecha;
  const u = siniestroId ? (AG_DATA.piso_sin_agenda || []).find(x => x.id === siniestroId) : null;
  showModal(`<h3 style="margin-top:0;">📅 Agendar revisión</h3>
    <div class="field"><label>¿Dónde está la unidad?</label><select id="ag_tipo" onchange="agNueva(this.value, null, document.getElementById('ag_fecha').value)">
      <option value="transito" ${tipo !== 'piso' ? 'selected' : ''}>En tránsito (el cliente la trae)</option><option value="piso" ${tipo === 'piso' ? 'selected' : ''}>En piso (grúa)</option></select></div>
    ${tipo === 'piso' ? `<div class="field"><label>Unidad</label><select id="ag_sid">${(AG_DATA.piso_sin_agenda || []).map(x => `<option value="${x.id}" ${u && u.id === x.id ? 'selected' : ''}>${esc([x.vehiculo, x.placas, x.numero].filter(Boolean).join(' · '))}</option>`).join('') || '<option value="">No hay unidades en piso sin agendar</option>'}</select></div>`
    : `<p class="subtle" style="margin:0 0 6px;">Todo es opcional: llena lo que tengas. Con un dato basta para saber de quién es la cita.</p>
      <div class="field"><label>Buscar unidad ya registrada (opcional)</label><input id="ag_buscar" placeholder="Siniestro, placas o vehículo" oninput="agBuscar(this.value)"><div id="ag_res"></div><input type="hidden" id="ag_sid"></div>
      <div class="field"><label>Nombre del cliente (opcional)</label><input id="ag_nombre"></div>
      <div class="field"><label>Teléfono (opcional)</label><input id="ag_tel" type="tel" inputmode="tel"></div>
      <div class="field"><label>Vehículo (opcional)</label><input id="ag_veh" placeholder="Aveo 2018 plata"></div>
      <div class="field"><label>Aseguradora (opcional)</label><input id="ag_aseg"></div>
      <div class="field"><label>Siniestro (opcional)</label><input id="ag_num"></div>`}
    <div class="field"><label style="display:flex;gap:8px;align-items:center;font-weight:600;"><input type="checkbox" style="width:22px;height:22px;flex:none;" id="ag_fuerte" onchange="agRefrescarHoras()"> Daño fuerte (ocupa la hora completa)</label></div>
    <div class="field"><label>Día</label><select id="ag_fecha" onchange="agRefrescarHoras()">${dias.map(d => `<option value="${d.fecha}" ${d.fecha === f0 ? 'selected' : ''}>${agFecha(d.fecha)} (${d.libres} libres)</option>`).join('')}</select></div>
    <div class="field"><label>Hora</label><select id="ag_hora">${agOpcionesHorario(f0, 30)}</select></div>
    <div class="field"><label>Notas (opcional)</label><input id="ag_notas"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="agGuardar()">Agendar</button></div>`);
  if(hora){ const sel = document.getElementById('ag_hora'); if(sel) sel.value = hora; }
}
function agRefrescarHoras(excepto){
  const f = (document.getElementById('ag_fecha') || {}).value, dur = (document.getElementById('ag_fuerte') || {}).checked ? 60 : 30;
  const sel = document.getElementById('ag_hora'); if(sel) sel.innerHTML = agOpcionesHorario(f, dur, excepto);
}
let AG_BUSCAR_T = null;
function agBuscar(q){
  clearTimeout(AG_BUSCAR_T);
  AG_BUSCAR_T = setTimeout(async () => {
    const caja = document.getElementById('ag_res'); if(!caja) return;
    if(String(q).trim().length < 3){ caja.innerHTML = ''; return; }
    let l = []; try{ l = await api('GET', '/api/agenda-revisiones/buscar?q=' + encodeURIComponent(q), null, { silent:true }); }catch(e){}
    caja.innerHTML = l.map(x => `<div class="card" style="padding:6px 10px;margin:4px 0;cursor:pointer;text-align:left;" onclick='agElegir(${JSON.stringify({ id:x.id, v:x.vehiculo || "", n:x.cliente_nombre || "", t:x.cliente_telefono || "", a:x.aseguradora || "", s:x.numero || "" }).replace(/'/g, "&#39;")})'>${esc([x.vehiculo, x.placas, x.aseguradora, x.numero].filter(Boolean).join(' · '))}</div>`).join('') || '<div class="subtle">Sin resultados</div>';
  }, 300);
}
function agElegir(x){
  const set = (id, v) => { const el = document.getElementById(id); if(el && v) el.value = v; };
  set('ag_sid', x.id); set('ag_veh', x.v); set('ag_nombre', x.n); set('ag_tel', x.t); set('ag_aseg', x.a); set('ag_num', x.s);
  const caja = document.getElementById('ag_res'); if(caja) caja.innerHTML = `<div class="subtle">🔗 Ligada a ${esc(x.v || x.s)}</div>`;
}
async function agGuardar(){
  const v = id => (document.getElementById(id) || {}).value || '';
  const body = { tipo: v('ag_tipo'), siniestro_id: v('ag_sid') || null, cliente_nombre: v('ag_nombre'), cliente_telefono: v('ag_tel'), vehiculo: v('ag_veh'),
    aseguradora: v('ag_aseg'), numero_siniestro: v('ag_num'), notas: v('ag_notas'), fecha: v('ag_fecha'), hora: v('ag_hora'), duracion: (document.getElementById('ag_fuerte') || {}).checked ? 60 : 30 };
  try{ await api('POST', '/api/agenda-revisiones', body); closeModal(); toast('Revisión agendada.', 'success'); render(); }catch(e){}
}
async function agAccion(id, accion){
  const txt = { cancelar:'¿Cancelar esta cita?', no_llego:'¿Marcar que no llegó?' }[accion];
  if(txt && !confirm(txt)) return;
  try{ await api('POST', `/api/agenda-revisiones/${id}/accion`, { accion }); toast(accion === 'llego' ? 'Listo, llegada registrada.' : accion === 'no_llego' ? 'Queda en "Citas por reprogramar" hasta darle nueva fecha.' : 'Listo.', 'success'); render(); }catch(e){}
}
function agMover(id){
  const dias = (AG_DATA && AG_DATA.dias) || [];
  let c = null; dias.forEach(d => d.citas.forEach(x => { if(x.id === id) c = x; }));
  if(!c) c = ((AG_DATA && AG_DATA.por_reprogramar) || []).find(x => x.id === id); // 23-dic-2026
  if(!c) return;
  showModal(`<h3 style="margin-top:0;">Mover revisión</h3><p>${esc(c.vehiculo || '')} ${c.cliente_nombre ? '· ' + esc(c.cliente_nombre) : ''}</p>
    <div class="field"><label style="display:flex;gap:8px;align-items:center;font-weight:600;"><input type="checkbox" style="width:22px;height:22px;flex:none;" id="ag_fuerte" ${c.duracion >= 60 ? 'checked' : ''} onchange="agRefrescarHoras(${id})"> Daño fuerte (ocupa la hora completa)</label></div>
    <div class="field"><label>Día</label><select id="ag_fecha" onchange="agRefrescarHoras(${id})">${dias.map(d => `<option value="${d.fecha}" ${d.fecha === c.fecha ? 'selected' : ''}>${agFecha(d.fecha)}</option>`).join('')}</select></div>
    <div class="field"><label>Hora</label><select id="ag_hora"></select></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="agGuardarMover(${id})">Guardar</button></div>`);
  agRefrescarHoras(id);
}
async function agGuardarMover(id){
  const v = x => (document.getElementById(x) || {}).value || '';
  try{ await api('POST', `/api/agenda-revisiones/${id}/accion`, { accion:'reprogramar', fecha: v('ag_fecha'), hora: v('ag_hora'), duracion: (document.getElementById('ag_fuerte') || {}).checked ? 60 : 30 }); closeModal(); toast('Revisión movida.', 'success'); render(); }catch(e){}
}
function agLigar(id){
  showModal(`<h3 style="margin-top:0;">🔗 Ligar a la unidad</h3><p class="subtle">Cuando ya esté dada de alta, búscala por siniestro, placas o vehículo.</p>
    <div class="field"><input id="ag_buscar" oninput="agBuscar(this.value)" placeholder="Siniestro, placas o vehículo"><div id="ag_res"></div><input type="hidden" id="ag_sid"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="agGuardarLigar(${id})">Ligar</button></div>`);
}
async function agGuardarLigar(id){
  const sid = (document.getElementById('ag_sid') || {}).value;
  if(!sid){ toast('Elige la unidad de la lista.', 'error'); return; }
  try{ await api('POST', `/api/agenda-revisiones/${id}/accion`, { accion:'vincular', siniestro_id: sid }); closeModal(); toast('Cita ligada a la unidad.', 'success'); render(); }catch(e){}
}

/* ===================== Mis pendientes (9-dic-2026) =====================
   Roberto: "todo lo pendiente se le debe recordar diario a la persona responsable mediante el tablero".
   Hasta arriba del inicio de cada quien: sus tareas abiertas (vencidas en rojo) con botón "Hecho". Además le llega
   al celular un recordatorio diario a las 9 (server/push.js). Roberto ve también los de todos, por persona. */
function filaPendiente(t, conNombre){
  const u = [t.vehiculo, t.placas, t.numero].filter(Boolean).join(' · ');
  const fecha = t.fecha_limite ? String(t.fecha_limite).slice(0, 10).split('-').reverse().join('/') : '';
  return `<div class="card" style="text-align:left;padding:10px 12px;margin:6px 0;${t.vencida ? 'border-left:4px solid #dc2626;' : ''}">
    ${u ? `<div class="subtle link" style="font-size:13px;cursor:pointer;" onclick="goSiniestro(${t.siniestro_id})">${esc(u)}</div>` : ''}
    <div style="margin:2px 0 6px;">${esc(t.descripcion || '')}</div>
    ${t.ultima_nota ? `<div class="subtle" style="font-size:13px;margin:0 0 6px;">📝 ${esc(t.ultima_nota.usuario_nombre || '')} (${esc(partFecha(t.ultima_nota.creado_en))}): ${esc(t.ultima_nota.texto)}</div>` : ''}
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      ${conNombre ? `<span class="badge gris">${esc(t.responsable_nombre || 'Sin responsable')}</span>` : ''}
      ${fecha ? `<span class="badge ${t.vencida ? 'rojo' : 'azul'}">${t.vencida ? 'Venció' : 'Para'} el ${fecha}</span>` : ''}
      ${t.clase === 'seguimiento' ? `<span class="badge gris" title="Se cierra solo cuando la aseguradora autoriza">🔄 Se cierra solo</span>` : ''}
      <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;">
        ${t.admite_no_aplica ? `<button class="btn small ghost" onclick="pendienteNoAplica(${t.id})">Ya no aplica</button>` : ''}
        <button class="btn small${t.clase === 'seguimiento' ? '' : ' secondary'}" onclick="pendienteActualizar(${t.id})">📝 Actualizar</button>
        ${t.clase !== 'seguimiento' || ['admin','jefe'].includes(currentUser.rol) ? `<button class="btn small" style="background:#16a34a;" onclick="pendienteHecho(${t.id})">✅ Hecho</button>` : ''}
      </span>
    </div></div>`;
}
async function bloqueMisPendientes(){
  if(!currentUser || currentUser.rol === 'tecnico') return '';
  const agendaHoy = await bloqueRevisionesHoy(); // 12-dic-2026
  let mias = [], equipo = [];
  try{ mias = await api('GET', '/api/tareas/mias'); }catch(e){ return ''; }
  let hechos = [];
  if(['admin','jefe'].includes(currentUser.rol)){ try{ equipo = (await api('GET', '/api/tareas/equipo')).filter(t => t.responsable_id !== currentUser.id); }catch(e){}
    try{ hechos = await api('GET', '/api/tareas/equipo/hechos'); }catch(e){} }
  let html = seccionInicio('mis-pendientes', '📌 Mis pendientes', 'Te llega un recordatorio diario hasta que lo marques como hecho.', mias, t => filaPendiente(t, false), { max: 8 });
  if(equipo.length){
    const porPersona = {};
    equipo.forEach(t => { (porPersona[t.responsable_nombre || 'Sin responsable'] = porPersona[t.responsable_nombre || 'Sin responsable'] || []).push(t); });
    const vencidas = equipo.filter(t => t.vencida).length;
    html += `<details id="sec-pend-equipo" style="margin-top:14px;"><summary style="cursor:pointer;font-weight:700;font-size:17px;">👥 Pendientes del equipo <span class="badge gris">${equipo.length}</span>${vencidas ? ` <span class="badge rojo">${vencidas} vencido${vencidas === 1 ? '' : 's'}</span>` : ''}</summary>
      ${Object.keys(porPersona).sort().map(n => `<div style="margin-top:10px;font-weight:700;">${esc(n)} <span class="badge gris">${porPersona[n].length}</span></div>${porPersona[n].map(t => filaPendiente(t, false)).join('')}`).join('')}
    </details>`;
  }
  // 10-dic-2026: lo que se cerró hoy, con el comentario de quien lo hizo o el motivo del cierre automático.
  if(hechos.length){
    html += `<details id="sec-pend-hechos" style="margin-top:14px;"><summary style="cursor:pointer;font-weight:700;font-size:17px;">✅ Hechos hoy <span class="badge verde">${hechos.length}</span></summary>
      ${hechos.map(h => `<div class="card" style="text-align:left;padding:10px 12px;margin:6px 0;">
        <div class="subtle link" style="font-size:13px;cursor:pointer;" onclick="goSiniestro(${h.siniestro_id})">${esc([h.vehiculo, h.placas, h.numero].filter(Boolean).join(' · '))}</div>
        <div style="margin:2px 0 4px;color:#64748b;text-decoration:line-through;">${esc(h.descripcion || '')}</div>
        <div>${h.cierre_auto ? `🤖 Se cerró solo: ${esc(h.cierre_auto)}` : `💬 <b>${esc(h.completado_por_nombre || h.responsable_nombre || '')}:</b> ${esc(h.comentario_cierre)}`}</div></div>`).join('')}
    </details>`;
  }
  html = await bloquePorReprogramar() + agendaHoy + html;
  return html ? `<div style="margin-bottom:8px;">${html}</div>` : '';
}
// 10-dic-2026. Roberto: "Necesito los comentarios y que el sistema lo revise solo". Hecho pide qué se hizo (lo ve
// Roberto); los seguimientos se Actualizan y se cierran solos cuando la aseguradora autoriza (server/tareasAuto.js).
function pendienteHecho(id){
  showModal(`<h3 style="margin-top:0;">✅ ¿Qué hiciste?</h3>
    <p class="subtle" style="margin:0 0 6px;">Roberto lo ve con tu comentario.</p>
    <div class="field"><textarea id="ph_com" rows="3" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Mandé el correo con la carta diagnóstico a las 10:30"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="pendienteHechoGuardar(${id})">Guardar</button></div>`);
}
async function pendienteHechoGuardar(id, forzar = false){
  const comentario = (document.getElementById('ph_com') || {}).value || '';
  try{ await api('POST', `/api/tareas/${id}/hecho`, { comentario, forzar }, { silent: true }); closeModal(); toast('Listo, marcado como hecho.', 'success'); render(); }
  catch(e){
    // 28-dic-2026: si pide un dato y sigue vacío no se cierra; Roberto sí puede cerrarlo de todos modos.
    if(e.data && e.data.falta && e.data.puede_forzar){
      if(confirm(`Ojo: ${e.data.falta}. ¿Cerrarlo de todos modos?`)) return pendienteHechoGuardar(id, true);
      return;
    }
    toast(e.message || 'No se pudo guardar.', 'error', 7000);
  }
}
function pendienteActualizar(id){
  showModal(`<h3 style="margin-top:0;">📝 Actualizar pendiente</h3>
    <p class="subtle" style="margin:0 0 6px;">Escribe qué te dijeron, qué avanzaste o por qué no se ha podido. Sigue abierto y se te vuelve a recordar el siguiente día hábil (o la fecha que pongas).</p>
    <div class="field"><textarea id="pa_txt" rows="3" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Hablé con el valuador, dice que hoy en la tarde lo autoriza"></textarea></div>
    <div class="field"><label>Volver a revisar el (opcional)</label><input id="pa_fecha" type="date"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="pendienteActualizarGuardar(${id})">Guardar</button></div>`);
}
async function pendienteActualizarGuardar(id){
  try{ await api('POST', `/api/tareas/${id}/actualizar`, { texto: (document.getElementById('pa_txt') || {}).value || '', fecha_limite: (document.getElementById('pa_fecha') || {}).value || '' }); closeModal(); toast('Pendiente actualizado.', 'success'); render(); }
  catch(e){}
}

function seccionInicio(id, titulo, ayuda, items, renderItem, { max = 10, cerrada = false } = {}){
  if(!items || !items.length) return '';
  const visibles = INI_VER_TODO[id] ? items : items.slice(0, max);
  const cuerpo = `${ayuda ? `<p class="subtle" style="margin:0 0 6px;">${ayuda}</p>` : ''}
    ${visibles.map(renderItem).join('')}
    ${items.length > visibles.length ? `<button class="btn secondary" style="width:100%;" onclick="INI_VER_TODO['${id}']=true;render();">Ver ${items.length - visibles.length} más</button>` : ''}`;
  // 12-dic-2026. Orlando: "que todos los apartados se puedan contraer/desplegar ... para mejor exploración". Toda
  // sección se abre/cierra tocando su título y se recuerda cómo la dejó cada quien (en este celular o compu).
  const est = secEstado(id), abierta = est == null ? !cerrada : est;
  return `<details id="sec-${id}" style="margin-top:18px;" ${abierta ? 'open' : ''} ontoggle="secGuardar('${id}', this.open)"><summary style="cursor:pointer;font-weight:700;font-size:17px;">${titulo} <span class="badge gris">${items.length}</span></summary>${cuerpo}</details>`;
}
function secEstado(id){ try{ const m = JSON.parse(localStorage.getItem('sc-secciones') || '{}'); return id in m ? !!m[id] : null; }catch(e){ return null; } }
function secGuardar(id, abierta){ try{ const m = JSON.parse(localStorage.getItem('sc-secciones') || '{}'); m[id] = !!abierta; localStorage.setItem('sc-secciones', JSON.stringify(m)); }catch(e){} }
/* ===================== Por retirar del taller (27-nov-2026) =====================
   Roberto: "dejar un recordatorio para que indiquen hasta que se retire la unidad del CDR... igual con las PT para saber
   qué unidades debemos exigir sean retiradas". Pérdidas totales y "No reparar" que siguen en piso, con los días que llevan
   (rojo desde 3) y el botón "Ya se retiró". Inicio de Alejandra, Daniela y Roberto (ver server/retiros.js). */
function seccionPorRetirar(){ setTimeout(pintarPorRetirar, 0); return '<div id="porRetirar" style="margin-bottom:14px;"></div>'; }
async function pintarPorRetirar(){
  const caja = document.getElementById('porRetirar'); if(!caja) return;
  let d; try{ d = await api('GET', '/api/retiros', null, { silent: true }); }catch(e){ return; }
  const u = d.unidades || [];
  if(!u.length){ caja.innerHTML = ''; return; }
  const enRojo = u.filter(x => x.rojo).length;
  // Va arriba pero cerrada (una sola línea con el número y cuántas en rojo) para no empujar hacia abajo lo del día.
  caja.innerHTML = seccionInicio('por-retirar', `🚗 Por retirar del taller${enRojo ? ` <span class="badge rojo">${enRojo} en rojo</span>` : ''}`, `Pérdidas totales y unidades que no se van a reparar que siguen aquí. Exige que las retiren${enRojo ? ` (<b>${enRojo}</b> con ${d.dias_rojo} días o más)` : ''}. Cuando se la lleven, toca "Ya se retiró".`, u,
    x => cajaInicio(`${encabezadoUnidad(x.id, x.vehiculo, x.numero, [x.placas, x.aseguradora].filter(Boolean).map(esc).join(' · '), x.desde)}
      <div style="margin-bottom:10px;"><span class="badge ${x.tipo === 'No reparar' ? 'ambar' : 'gris'}">${esc(x.tipo)}</span>
        <span class="badge ${x.rojo ? 'rojo' : 'azul'}">${x.dias === 0 ? 'Desde hoy' : `${x.dias} día(s) en el taller`}</span></div>
      ${x.no_reparar_motivo ? `<div class="subtle" style="margin-bottom:8px;">${esc(x.no_reparar_motivo)}</div>` : ''}
      <button class="btn" onclick="marcarRetirada(${x.id}, '${esc(x.vehiculo || x.numero)}')">✔ Ya se retiró</button>`), { cerrada: true });
}
async function marcarRetirada(id, nombre){
  if(!confirm(`¿${nombre} ya salió del taller?`)) return;
  try{ await api('POST', `/api/retiros/${id}/retirada`, {}); toast('Listo: ya no aparece por retirar.', 'success'); pintarPorRetirar(); }catch(e){}
}
/* ===================== Aviso al cliente: fallas ajenas al siniestro (30-nov-2026) =====================
   Roberto: "Que sugieres para esos casos como lo de la batería" (Beto en el grupo: "pedirle al dueño del kwid que su
   batería no sirve ya no retiene carga"). Beto/Orlando lo registran aquí (foto opcional); a Ale le sale en su inicio
   con el mensaje armado, anota qué contestó el cliente y, si sigue sin respuesta, se lo recuerda al entregar.
   Ver server/hallazgosCliente.js. */
const HALLAZGO_EJEMPLOS = ['La batería ya no retiene carga', 'Llantas lisas', 'Balatas gastadas', 'Foco fundido'];
let HALLAZGO = null;
async function abrirAvisoCliente(sid, nombre){
  HALLAZGO = { sid: sid || null, nombre: nombre || '', unidades: null, filtro: '' };
  if(!sid){
    try{ HALLAZGO.unidades = (await api('GET', '/api/hallazgos-cliente/unidades')).unidades; }catch(e){ return; }
  }
  pintarAvisoCliente();
}
function pintarAvisoCliente(){
  const h = HALLAZGO;
  const desc = document.getElementById('hz_desc') ? document.getElementById('hz_desc').value : (h.desc || '');
  h.desc = desc;
  let selector = '';
  if(!h.sid){
    const q = h.filtro.toLowerCase();
    const lista = h.unidades.filter(u => !q || [u.vehiculo, u.numero, u.placas].some(v => String(v || '').toLowerCase().includes(q))).slice(0, 30);
    selector = `<div class="field"><label><b>1.</b> ¿Qué unidad?</label>
      <input id="hz_buscar" placeholder="Busca por carro, placas o siniestro" value="${esc(h.filtro)}" oninput="HALLAZGO.filtro=this.value;pintarAvisoCliente();setTimeout(()=>{const e=document.getElementById('hz_buscar');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length);}},0)">
      <div style="max-height:220px;overflow:auto;margin-top:6px;">${lista.map(u => `<div class="section" style="margin:4px 0;padding:10px;cursor:pointer;" onclick="HALLAZGO.sid=${u.id};HALLAZGO.nombre=${esc(JSON.stringify(u.vehiculo || u.numero))};pintarAvisoCliente()">
        <b>${esc(u.vehiculo || u.numero)}</b> <span class="subtle">(${esc(u.numero)})${u.placas ? ' · ' + esc(u.placas) : ''}</span></div>`).join('') || '<div class="empty">No encontré esa unidad.</div>'}</div></div>`;
  }
  showModal(`
    <h3>📣 Aviso al cliente</h3>
    <p class="subtle" style="margin-top:0;">Para fallas que no entran en el siniestro (batería, llantas, balatas…). Le llega a Ale para que se lo diga al cliente.</p>
    ${h.sid ? `<p><b>${esc(h.nombre)}</b>${h.unidades ? ` <span class="link" onclick="HALLAZGO.sid=null;pintarAvisoCliente()">cambiar</span>` : ''}</p>` : selector}
    ${h.sid ? `<div class="field"><label><b>${h.unidades ? 2 : 1}.</b> ¿Qué encontraste?</label>
      <textarea id="hz_desc" rows="3" placeholder="Ej. la batería ya no retiene carga">${esc(desc)}</textarea>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">${HALLAZGO_EJEMPLOS.map(t => `<button type="button" class="btn small secondary" onclick="document.getElementById('hz_desc').value=${esc(JSON.stringify(t))}">${esc(t)}</button>`).join('')}</div></div>` : ''}
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Cancelar</button>
      ${h.sid ? `<button class="btn" onclick="guardarAvisoCliente()">Enviar a Ale</button>` : ''}
    </div>`);
}
async function guardarAvisoCliente(){
  const desc = (document.getElementById('hz_desc').value || '').trim();
  if(!desc){ toast('Escribe qué encontraste.', 'error'); return; }
  try{ await api('POST', '/api/hallazgos-cliente', { siniestro_id: HALLAZGO.sid, descripcion: desc }); }catch(e){ return; }
  const sid = HALLAZGO.sid;
  showModal(`
    <h3>✅ Listo, ya le llegó a Ale</h3>
    <p>Si tienes una foto (por ejemplo, del probador de batería o de la llanta), agrégala: Ale se la puede mandar al cliente.</p>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Terminar</button>
      <button class="btn" onclick="FotosSC.abrirSubirFotos(${sid}, 'aviso_cliente', { titulo:'Foto para el cliente' })">📷 Agregar foto</button>
    </div>`);
}

function seccionAvisosCliente(){ setTimeout(pintarAvisosCliente, 0); return '<div id="avisosCliente"></div>'; }
async function pintarAvisosCliente(){
  const caja = document.getElementById('avisosCliente'); if(!caja) return;
  let d; try{ d = await api('GET', '/api/hallazgos-cliente', null, { silent: true }); }catch(e){ return; }
  const lista = d.avisos || [];
  HALLAZGOS_ALE = lista;
  if(!lista.length){ caja.innerHTML = ''; return; }
  caja.innerHTML = seccionInicio('avisos-cliente', '📣 Avisos del taller para el cliente', 'Beto u Orlando encontraron algo que no entra en el seguro. Díselo al cliente y anota qué contestó.', lista,
    (h, i) => { i = lista.indexOf(h); return cajaInicio(`${encabezadoUnidad(h.siniestro_id, h.vehiculo, h.numero, [h.placas, h.cliente_nombre, h.aseguradora].filter(Boolean).map(esc).join(' · '), h.creado_en)}
      <div style="margin-bottom:6px;font-size:15px;">🔧 <b>${esc(h.descripcion)}</b></div>
      <div class="subtle" style="margin-bottom:8px;">${h.registrado_por ? 'Lo encontró ' + esc(h.registrado_por) : ''}${h.entregada ? ' · <b>La unidad ya se entregó</b>' : ''}</div>
      <div style="margin-bottom:10px;">${h.estado === 'por_avisar' ? '<span class="badge ambar">Falta avisarle</span>' : `<span class="badge azul">Ya se le avisó: falta su respuesta</span>`}
        ${h.fotos.length ? ` <button class="btn small secondary" onclick="FotosSC.compartirFotos(${JSON.stringify(h.fotos)}, 'Foto para el cliente')">📤 Mandar foto (${h.fotos.length})</button>` : ''}</div>
      ${h.estado === 'por_avisar' ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        ${h.telefono ? `<button class="btn" onclick="hzAvisarWhatsapp(${i})">📲 Avisar por WhatsApp</button>`
          : `<span class="badge rojo">Falta el teléfono del cliente</span> <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${h.siniestro_id})">Capturar teléfono</button>`}
        <button class="btn secondary" onclick="hzAvisado(${h.id})">✔ Ya se lo dije</button></div>` : ''}
      <div class="subtle" style="margin-bottom:4px;">¿Qué contestó?</div>
      <input id="hz_nota_${h.id}" placeholder="Nota (opcional), ej. la trae el viernes" style="margin-bottom:6px;">
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn small secondary" onclick="hzRespuesta(${h.id}, 'trae')">Lo trae él</button>
        <button class="btn small secondary" onclick="hzRespuesta(${h.id}, 'conseguimos')">Se lo conseguimos</button>
        <button class="btn small secondary" onclick="hzRespuesta(${h.id}, 'no_quiere')">No quiere</button>
      </div>`); });
}
let HALLAZGOS_ALE = [];
async function hzAvisarWhatsapp(i){
  const h = HALLAZGOS_ALE[i]; if(!h) return;
  window.open(linkWhatsapp(h.telefono, h.mensaje), '_blank');
  try{ await api('POST', `/api/hallazgos-cliente/${h.id}/avisado`, { medio: 'whatsapp' }, { silent: true }); }catch(e){}
  pintarAvisosCliente();
}
async function hzAvisado(id){
  try{ await api('POST', `/api/hallazgos-cliente/${id}/avisado`, { medio: 'persona' }); toast('Anotado. Cuando conteste, marca su respuesta.', 'success'); }catch(e){ return; }
  pintarAvisosCliente();
}
async function hzRespuesta(id, respuesta){
  const n = document.getElementById('hz_nota_' + id);
  try{ await api('POST', `/api/hallazgos-cliente/${id}/respuesta`, { respuesta, nota: n ? n.value : '' }); }catch(e){ return; }
  toast(respuesta === 'conseguimos' ? 'Anotado. Avísale a Daniela para conseguirlo.' : 'Anotado.', 'success', 5000);
  pintarAvisosCliente();
}
function cajaInicio(contenido){ return `<div class="section" style="margin:8px 0;padding:14px;">${contenido}</div>`; }
// 13-nov-2026 (Orlando, aprobado por Roberto): "que todos los cambios... lleven fecha y no. siniestro" -> todas las
// tarjetas de los inicios muestran el número de siniestro y, cuando se conoce, la fecha del último movimiento.
// 28-nov-2026 (Orlando: "es necesario que aparezca el número de siniestro en estas tarjetas del panel principal, ejemplo
// FIESTA BLANCO 2015 (NUMERO SINIESTRO)"): el número va junto al nombre, no en la línea gris de abajo.
// 30-dic-2026 (solicitud del equipo): en cada unidad se ve si está en piso o circulando.
let UBICACIONES = {};
async function cargarUbicaciones(){
  if(!currentUser || currentUser.rol === 'tecnico') return;
  try{ UBICACIONES = await api('GET', '/api/siniestros/ubicaciones', null, { silent:true }) || {}; }catch(e){}
}
function etiquetaUbicacion(id){ const u = UBICACIONES[id]; return u ? `<span class="badge ${u === 'En piso' ? 'verde' : 'azul'}">${u === 'En piso' ? '🏠' : '🚗'} ${u}</span>` : ''; }
// Botones para cargar la orden de admisión y el inventario desde el inicio de Orlando y Vanessa (los mismos que usa Alejandra).
function botonesDocs(x){
  const b = (tipo, texto) => `<label class="btn secondary" style="text-align:center;">📷 ${texto}<input type="file" accept="image/*,.pdf" hidden onchange="aleSubirDoc(this, ${x.siniestro_id}, '${tipo}')"></label>`;
  return (x.falta_orden ? b('orden_admision', 'Orden de admisión') : '') + (x.falta_inventario ? b('inventario_fisico', 'Inventario firmado') : '');
}
function encabezadoUnidad(id, vehiculo, numero, extra, fecha){
  const linea = [etiquetaUbicacion(id), extra, fecha ? `<span style="white-space:nowrap;">🕒 ${esc(fechaCorta(String(fecha).slice(0, 10)))}</span>` : ''].filter(Boolean).join(' · ');
  return `<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
      <span style="font-weight:700;font-size:16px;">${esc(vehiculo || ('Siniestro ' + numero))}${vehiculo && numero ? ` <span style="font-weight:600;">(${esc(numero)})</span>` : ''}</span>
      <span class="link" style="font-size:13px;white-space:nowrap;" onclick="goSiniestro(${id})">Ver expediente</span>
    </div>${linea ? `<div class="subtle" style="margin:2px 0 6px;">${linea}</div>` : ''}`;
}
function fechaCorta(f){ if(!f) return ''; const d = String(f).slice(0, 10).split('-'); return d.length === 3 ? `${d[2]}/${d[1]}` : f; }

/* ===================== Revisión de calidad: responsable Beto, todos pueden (6-nov-2026) ===================== */
function seccionCalidad(lista, { apoyo = false } = {}){
  return seccionInicio(apoyo ? 'calidad-apoyo' : 'calidad', apoyo ? 'Apoyo: revisar calidad' : 'Revisar calidad',
    apoyo ? 'Llevan 1 día o más terminadas sin revisión de calidad. Si tienes un momento, revísala tú para que no se detenga la entrega.'
      : 'Unidades terminadas. Revísalas con el checklist y libéralas para que Alejandra avise al cliente.',
    lista, u => cajaInicio(`${encabezadoUnidad(u.id, u.vehiculo, u.numero, [u.placas, u.aseguradora].filter(Boolean).map(esc).join(' · '))}
      <div style="margin-bottom:10px;">${u.rechazados && u.rechazados.length
        ? `<span class="badge rojo" style="white-space:normal;">Por corregir: ${esc(u.rechazados.map(r => r.dimension).join(', '))}</span>`
        : `<span class="badge ${u.horas_terminada >= 24 ? 'rojo' : 'ambar'}">Terminada hace ${u.horas_terminada >= 24 ? Math.floor(u.horas_terminada / 24) + ' día(s)' : u.horas_terminada + ' h'}</span>`}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn" onclick="abrirRevisionCalidad(${u.id})">🔍 Revisar calidad</button>
      <button class="btn secondary" onclick="calNoTerminada(${u.id}, '${esc(u.vehiculo || u.numero)}')">⛔ No está terminada</button></div>`));
}
// 13-nov-2026 (Orlando, aprobado por Roberto): regresar a Beto una unidad marcada como terminada que no lo está.
function calNoTerminada(id, nombre){
  showModal(`<h3 style="margin-top:0;">⛔ ${esc(nombre)} no está terminada</h3>
    <p style="margin:4px 0 8px;">¿Qué le falta? Se le regresa a <b>Beto</b> como detenida.</p>
    <input id="calNoTermNota" maxlength="200" placeholder="Ej. falta la programación" style="font-size:16px;padding:12px;width:100%;box-sizing:border-box;">
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="calNoTerminadaEnviar(${id})">Regresar a Beto</button></div>`);
}
async function calNoTerminadaEnviar(id){
  const nota = (document.getElementById('calNoTermNota') || {}).value || '';
  if(!nota.trim()) return toast('Escribe qué le falta.', 'error');
  try{ await api('POST', `/api/inicio-orlando/calidad-pendiente/${id}/no-terminada`, { nota }); toast('Listo: Beto ya la ve como detenida.', 'success'); closeModal(); render(); }catch(e){}
}
// 12-nov-2026: checklist de calidad digital por OT (antes 7 preguntas generales). Roberto: "que ese checklist se
// tuviera de manera digital dentro de SC Control y se pudiera contestar ahí mismo desde el teléfono para no depender
// de una hoja física que se llena a mano". Los puntos salen del servidor (server/calidadDigital.js): avisos de
// seguridad, los 8 generales de la hoja impresa y uno por pieza de la OT.
let CAL = null;
async function abrirRevisionCalidad(id){
  // Si salió a tomar una foto y regresa, conserva lo que ya había marcado.
  if(CAL && CAL.id === id) return pintarRevisionCalidad();
  try{
    const d = await api('GET', '/api/calidad/' + id);
    const resp = {}, obs = {};
    d.puntos.forEach(p => { if(p.resultado === 'cumple' || p.resultado === 'no_aplica') resp[p.clave] = p.resultado; if(p.observacion) obs[p.clave] = p.observacion; });
    CAL = { id, s: d.siniestro, puntos: d.puntos, tieneOt: d.tiene_ot, resp, obs };
    pintarRevisionCalidad();
  }catch(e){}
}
function pintarRevisionCalidad(){
  const { s, puntos, tieneOt, resp, obs } = CAL;
  const hechos = puntos.filter(p => resp[p.clave]).length;
  let seccion = '';
  const html = puntos.map((p, i) => {
    const titulo = p.seccion !== seccion ? `<h4 style="margin:18px 0 6px;${p.critico ? 'color:var(--danger,#c00000);' : ''}">${p.critico ? '⚠️ ' : ''}${esc(p.seccion)}</h4>` : '';
    seccion = p.seccion;
    const r = resp[p.clave];
    const b = (v, txt, cls) => `<button type="button" class="btn small ${r === v ? cls : 'secondary'}" onclick="calMarcar(${i}, '${v}')">${txt}</button>`;
    return `${titulo}<div class="field" style="padding:8px 0;border-top:1px solid var(--border);">
      <div style="margin-bottom:6px;${p.critico ? 'color:var(--danger,#c00000);font-weight:700;' : ''}">${esc(p.texto)}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">${b('cumple', '✔ Cumple', '')}${b('no_cumple', '✖ No cumple', 'danger')}${b('no_aplica', 'No aplica', '')}</div>
      ${r === 'no_cumple' ? `<textarea id="cal_o_${i}" placeholder="¿Qué hay que corregir?" style="margin-top:6px;">${esc(obs[p.clave] || '')}</textarea>
        <button type="button" class="btn small secondary" style="margin-top:6px;" onclick="calFoto()">📷 Foto de lo que hay que corregir</button>` : ''}
    </div>`;
  }).join('');
  showModal(`
    <h3>Revisión de calidad</h3>
    <p class="subtle" style="margin-top:0;">${esc(s.vehiculo || '')} · ${esc(s.placas || '')} · ${esc(s.numero)}</p>
    ${tieneOt ? '' : '<div class="badge ambar" style="white-space:normal;margin-bottom:8px;">Esta unidad no tiene las piezas de su OT en el tablero: revisa los puntos generales y lo que diga la OT.</div>'}
    <p style="margin:0;">Revisa la unidad punto por punto. <b>${hechos} de ${puntos.length}</b> revisados.</p>
    ${html}
    <div class="modal-actions"><button class="btn secondary" onclick="CAL = null; closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarRevisionCalidad()">Guardar revisión</button></div>`, true);
}
function calGuardarTextos(){
  CAL.puntos.forEach((p, i) => { const el = document.getElementById('cal_o_' + i); if(el) CAL.obs[p.clave] = el.value.trim(); });
}
function calMarcar(i, valor){ calGuardarTextos(); CAL.resp[CAL.puntos[i].clave] = valor; pintarRevisionCalidad(); }
function calFoto(){
  calGuardarTextos();
  FotosSC.abrirSubirFotos(CAL.id, 'otra', { titulo:'Foto de lo que hay que corregir', alTerminar: () => pintarRevisionCalidad() });
}
async function guardarRevisionCalidad(){
  calGuardarTextos();
  const { id, puntos, resp, obs } = CAL;
  const faltan = puntos.filter(p => !resp[p.clave]).length;
  if(faltan){ toast(`Faltan ${faltan} punto(s) por revisar.`, 'error'); return; }
  if(puntos.some(p => resp[p.clave] === 'no_cumple' && !obs[p.clave])){ toast('Escribe qué hay que corregir en cada punto que no cumple.', 'error'); return; }
  try{
    const r = await api('POST', '/api/calidad/' + id, { respuestas: puntos.map(p => ({ clave: p.clave, resultado: resp[p.clave], observacion: obs[p.clave] || '' })) });
    await api('PATCH', '/api/siniestros/' + id, { estado_calidad: r.todo_bien ? 'liberado' : 'rechazado_a_retrabajo' });
    toast(r.todo_bien ? '✅ Calidad liberada. Alejandra ya puede avisarle al cliente.' : 'Quedó para corregir. Beto lo verá en su pantalla.', 'success', 6000);
    CAL = null; closeModal(); render();
  }catch(e){}
}

/* ===================== VISTA: INICIO DE DANIELA (6-nov-2026) ===================== */
let DAN = null;
async function viewInicioDaniela(){
  const [d, apoyo, det] = await Promise.all([api('GET', '/api/inicio-daniela'), api('GET', '/api/inicio-orlando/calidad-pendiente?apoyo=1').catch(() => []),
    api('GET', '/api/detenidas', null, { silent:true }).catch(() => ({ detenidas: [] }))]);
  DAN = d; DAN.textos = [];
  const n = d.numeros;
  const filaPieza = (z, botones) => `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--border);">
      <div><b>${esc(z.descripcion)}</b><div class="subtle">${esc(z.vehiculo || '')} ${esc(z.placas || '')} · <span class="link" onclick="goSiniestro(${z.siniestro_id})">${esc(z.siniestro_numero)}</span>${z.dias_vencida ? ` · <span style="color:var(--rojo);font-weight:700;">vencida hace ${z.dias_vencida} día(s)</span>` : z.fecha_prometida ? ` · promesa ${esc(fechaCorta(z.fecha_prometida))}` : ''}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">${botones}</div></div>`;
  const grupoProveedor = (g, tipo) => {
    const piezasTxt = g.piezas.map(z => `• ${z.descripcion} (${z.vehiculo || z.siniestro_numero})`).join('\n');
    const texto = tipo === 'vencidas'
      ? `Hola, buen día. Le escribimos de Servicio Cristian para dar seguimiento a estas piezas, cuya fecha de entrega ya pasó:\n${piezasTxt}\n¿Nos puede confirmar la nueva fecha de entrega? Gracias.`
      : `Hola, buen día. Le escribimos de Servicio Cristian. ¿Nos puede confirmar la fecha de entrega de estas piezas?\n${piezasTxt}\nGracias.`;
    const tel = String(g.telefono || '').replace(/\D/g, '').slice(-10);
    return cajaInicio(`<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;">
        <span style="font-weight:700;font-size:16px;">🏪 ${esc(g.proveedor)}</span><span class="badge ${tipo === 'vencidas' ? 'rojo' : 'ambar'}">${g.piezas.length} pieza(s)</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;">
        ${tel.length === 10 ? `<button class="btn small" onclick="danWhatsappProveedor(${DAN.textos.push({ tel, texto }) - 1})">📲 WhatsApp al proveedor</button>` : ''}
        ${g.proveedor_id ? `<button class="btn small secondary" onclick="state.filtrosCorreos={ proveedor_id:'${g.proveedor_id}', page:1 }; goTo('correos');">✉️ Ver sus correos</button>` : ''}
      </div>
      ${g.piezas.map(z => filaPieza(z, `<button class="btn small" onclick="danCapturarFecha(${z.id}, '${esc(z.estatus)}')">📅 ${tipo === 'vencidas' ? 'Nueva fecha' : 'Capturar fecha'}</button>`)).join('')}`);
  };
  return `
  <h2 style="margin-bottom:4px;">Hola, ${esc((currentUser && currentUser.nombre || 'Daniela').split(' ')[0])} 👋</h2>
  <p class="subtle" style="margin-top:0;">Aquí solo está lo que sigue pendiente de refacciones, en el orden en que conviene hacerlo. Si una unidad no aparece, sus refacciones están completas.</p>
  <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
  <div id="listaReparar"></div>${(setTimeout(pintarListaReparar, 0), '') /* 16-dic-2026: Lista para reparar */}
  ${/* 3-dic-2026 (Roberto: "que Dani tenga acceso al panorama general del CDR igual que yo") */ currentUser && currentUser.supervisa ? `<button class="btn secondary" style="width:100%;margin-bottom:8px;" onclick="state.resumenCompleto=true;render();">📊 Panorama general del CDR</button>` : ''}
  ${botonMensajesClientes() /* 16-dic-2026: los mensajes a clientes los lleva Vane; Dani y Ale también los ven */}
  ${currentUser && currentUser.atiende_clientes ? `<button class="btn secondary" style="width:100%;margin-bottom:8px;" onclick="goTo('clientes-ale')">📋 Pendientes de clientes de Ale (entregas, citas)</button>
    <p class="subtle" style="margin:-2px 0 10px;text-align:center;">Hasta el 31 de diciembre tú cubres a Ale con los clientes; Beto y Ale revisan las piezas que llegan.</p>` : ''}
  ${seccionPorRetirar()}
  <button class="btn" style="width:100%;margin-bottom:12px;" onclick="danLlegoPieza()">📦 Llegó una pieza</button>
  <div class="grid-cards">
    ${tarjetaNumeroInicio(n.por_recibir, 'Piezas por recibir', n.por_recibir ? 'azul' : 'verde', 'recibir')}
    ${tarjetaNumeroInicio(n.vencidas, 'Piezas vencidas', n.vencidas ? 'rojo' : 'verde', 'vencidas')}
    ${tarjetaNumeroInicio(n.por_confirmar, 'Fechas por confirmar', n.por_confirmar ? 'ambar' : 'verde', 'confirmar')}
    ${tarjetaNumeroInicio(n.correos, 'Correos por aprobar', n.correos ? 'ambar' : 'verde', 'correos')}
  </div>
  ${seccionDetenidas(det.detenidas, 'Se detuvieron porque falta una pieza o llegó mal. Cuando la tengas o lo resuelvas con el proveedor, pícale "Pieza resuelta": la unidad regresa a su etapa y a Beto le llega el aviso.', true)}
  ${seccionInicio('dan-reaut', '⏸ Reautorizaciones que esperan tu respuesta', 'Orlando no puede regresar el expediente hasta que resuelvas esto. Su reloj está detenido.', d.reautorizaciones || [],
    c => cajaInicio(`${encabezadoUnidad(c.siniestro_id, c.vehiculo, c.siniestro_numero, [c.placas, c.aseguradora].filter(Boolean).map(esc).join(' · '))}
      <div style="margin-bottom:6px;"><b>Piezas:</b> ${esc(c.pieza_operacion || '')}</div>
      <div style="margin-bottom:10px;"><b>Orlando necesita:</b> ${esc(c.con_daniela_nota || '')}${c.con_daniela_desde ? ` <span class="subtle">· desde ${esc(fechaCorta(String(c.con_daniela_desde).slice(0, 10)))}</span>` : ''}</div>
      <button class="btn" onclick="danReautListo(${c.id})">✔ Ya quedó, regresar a Orlando</button>`))}
  ${seccionInicio('dan-auto', '🛒 Autosurtido: conseguir piezas', 'Orlando ya puso las piezas que se necesitan. Completa costo, tiempo de entrega y proveedor.', d.autosurtido || [],
    a => cajaInicio(`${encabezadoUnidad(a.siniestro_id, a.vehiculo, a.siniestro_numero, [a.placas, a.aseguradora].filter(Boolean).map(esc).join(' · '))}
      <div style="margin-bottom:10px;"><b>${a.piezas} pieza(s):</b> ${esc(a.lista || '')}</div>
      <button class="btn small" onclick="danCotizarAutosurtido(${a.siniestro_id})">🛒 Cotizar</button>`))}
  ${seccionInicio('recibir', '1. Recibir piezas', 'El proveedor ya las entregó. Revísalas: si llegaron bien, márcalas; si no, registra qué pasó.', d.recibir,
    u => cajaInicio(`${encabezadoUnidad(u.siniestro_id, u.vehiculo, u.siniestro_numero, [u.placas, u.aseguradora].filter(Boolean).map(esc).join(' · '))}
      ${u.piezas.map(z => (z.no_llego ? `<div style="margin-top:6px;"><span class="badge rojo" style="white-space:normal;">🚫 El auxiliar reporta que NO ha llegado aunque el proveedor la marcó entregada: avisa a la aseguradora</span></div>` : '') + (z.revisada_en ? `<div style="margin-top:6px;"><span class="badge verde" style="white-space:normal;">✅ Revisada por ${esc(String(z.revisada_por_nombre || '').split(' ')[0])}${horaLocal(z.revisada_en) ? ' a las ' + esc(horaLocal(z.revisada_en)) : ''}: llegó bien</span></div>` : '') + filaPieza(z, `<button class="btn small" onclick="marcarRecibida(${z.id})">✔ Llegó bien</button><button class="btn small secondary" onclick="abrirFormIncidencia(${z.id})">✖ Llegó mal</button>`)).join('')}`))}
  ${seccionInicio('vencidas', '2. Reclamar piezas vencidas', 'Ya pasó la fecha que prometió el proveedor. Escríbele y captura la nueva fecha.', d.vencidas, g => grupoProveedor(g, 'vencidas'))}
  ${seccionInicio('confirmar', '3. Confirmar fechas', 'El proveedor todavía no confirma cuándo las entrega. Pídele la fecha y captúrala.', d.confirmar, g => grupoProveedor(g, 'confirmar'))}
  ${seccionInicio('correos', '4. Aprobar correos', 'Correos que el sistema preparó para los proveedores. Nada se envía sin que lo revises.', d.correos,
    c => cajaInicio(`<div style="display:flex;justify-content:space-between;gap:8px;"><b>${esc(c.proveedor || 'Proveedor')}</b><span class="subtle">${esc(fechaCorta(c.fecha_envio))}</span></div>
      <div class="subtle" style="margin:2px 0 8px;">${esc(c.asunto || '')} · ${esc(c.vehiculo || c.siniestro_numero)}</div>
      ${c.incompleto ? '<span class="badge rojo">Le falta el correo del proveedor</span> ' : ''}<button class="btn small" onclick="abrirRevisarCorreo(${c.id})">✉️ Revisar y enviar</button>`))}
  ${seccionInicio('mal', '5. Resolver mal surtidas y devoluciones', 'Piezas que llegaron mal o se devolvieron. Cuando el proveedor lo resuelva, ciérralo aquí.', d.mal,
    z => cajaInicio(`${encabezadoUnidad(z.siniestro_id, z.vehiculo, z.siniestro_numero, `${esc(z.proveedor || '')} · ${esc(z.estatus)}`)}
      <div style="margin-bottom:8px;"><b>${esc(z.descripcion)}</b>${z.incidencia ? `<div class="subtle">${esc(z.incidencia.descripcion || z.incidencia.tipo)}${z.incidencia.fecha_compromiso ? ' · compromiso ' + esc(fechaCorta(z.incidencia.fecha_compromiso)) : ''}</div>` : ''}
        ${z.incidencia && z.incidencia.fotos && z.incidencia.fotos.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">${z.incidencia.fotos.map(f => `<img src="/api/fotos/${Number(f)}/imagen?mini=1" alt="Foto de la pieza" onclick="verFotoEvidencia(${Number(f)})" style="width:72px;height:72px;object-fit:cover;border-radius:8px;cursor:pointer;">`).join('')}</div>` : ''}</div>
      ${z.incidencia ? `<button class="btn small" onclick="abrirFormResolverIncidencia(${z.incidencia.id})">✔ Ya se resolvió</button>` : `<button class="btn small" onclick="abrirFormIncidencia(${z.id})">Registrar qué pasó</button>`}`))}
  ${seccionInicio('sin-piezas', '6. Capturar piezas de pedidos nuevos', 'Pedidos que llegaron sin ninguna pieza capturada.', d.pedidos_sin_piezas,
    p => cajaInicio(`${encabezadoUnidad(p.siniestro_id, p.vehiculo, p.siniestro_numero, `Pedido ${esc(p.pedido_numero)} · ${esc(p.aseguradora || '')}`)}
      <button class="btn small" onclick="goSiniestro(${p.siniestro_id})">➕ Capturar piezas</button>`))}
  ${seccionCalidad(apoyo, { apoyo:true })}
  ${seccionInicio('viejas', 'Revisa: ¿siguen pendientes?', `Vencieron hace más de ${30} días. Casi siempre ya llegaron o se cancelaron: confírmalo para limpiar la lista.`, d.viejas,
    z => cajaInicio(filaPieza(z, `<button class="btn small secondary" onclick="marcarRecibida(${z.id})">Ya llegó</button><button class="btn small secondary" onclick="danCancelarPieza(${z.id})">Se canceló</button><button class="btn small" onclick="danCapturarFecha(${z.id}, '${esc(z.estatus)}')">Sí, reclamar</button>`)))}
  ${(d.revisa.vales + d.revisa.discrepancias + d.revisa.correos_incompletos + d.revisa.sin_placas) ? `<div id="sec-revisa" style="margin-top:18px;"><h3 style="margin:0 0 6px;">Revisa cuando tengas tiempo</h3>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      ${d.revisa.vales ? `<button class="btn small secondary" onclick="abrirDetalleTarjeta('valesPendientesSinSurtir','Vales pendientes de surtir')">Vales pendientes (${d.revisa.vales})</button>` : ''}
      ${d.revisa.discrepancias ? `<button class="btn small secondary" onclick="abrirDetalleTarjeta('discrepanciasAbiertas','Discrepancias con proveedor')">Discrepancias (${d.revisa.discrepancias})</button>` : ''}
      ${d.revisa.correos_incompletos ? `<button class="btn small secondary" onclick="abrirCorreosIncompletos()">Correos sin destinatario (${d.revisa.correos_incompletos})</button>` : ''}
      ${d.revisa.sin_placas ? `<button class="btn small secondary" onclick="goTo('lista')">Expedientes sin placas (${d.revisa.sin_placas})</button>` : ''}
    </div></div>` : ''}
  ${seccionInicio('llegaron', 'Ya llegaron (últimos 7 días)', 'Por si alguna sale mal surtida o hay que devolverla.', d.ya_llegaron,
    z => `<div style="padding:6px 0;border-top:1px solid var(--border);"><b>${esc(z.descripcion)}</b> <span class="subtle">· ${esc(z.vehiculo || '')} · <span class="link" onclick="goSiniestro(${z.siniestro_id})">${esc(z.siniestro_numero)}</span> · ${esc(z.proveedor || '')} · ${esc(fechaCorta(z.fecha_recepcion))}</span></div>`, { max: 20, cerrada: true })}
  ${!(n.por_recibir + n.vencidas + n.por_confirmar + n.correos + n.mal_surtidas + n.pedidos_sin_piezas) ? '<div class="empty" style="margin-top:12px;">🎉 No hay refacciones pendientes por ahora.</div>' : ''}`;
}
function danWhatsappProveedor(i){ const t = DAN && DAN.textos[i]; if(t) window.open(linkWhatsapp(t.tel, t.texto), '_blank'); }
function danCapturarFecha(piezaId, estatus){
  showModal(`
    <h3>Fecha que confirmó el proveedor</h3>
    <div class="field"><label>¿Qué día entrega?</label><input id="dan_fecha" type="date" min="${hoyLocalISO()}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="danGuardarFecha(${piezaId}, '${esc(estatus)}')">Guardar</button></div>`);
}
async function danGuardarFecha(piezaId, estatus){
  const fecha = document.getElementById('dan_fecha').value;
  if(!fecha){ toast('Elige la fecha.', 'error'); return; }
  try{
    await api('PATCH', '/api/piezas/' + piezaId, { fecha_prometida: fecha, ...(estatus === 'Asignada' || estatus === 'Sin proveedor' ? { estatus:'Confirmada' } : {}) });
    toast('Fecha guardada.', 'success');
    closeModal(); render();
  }catch(e){}
}
function danCancelarPieza(piezaId){
  showModal(`
    <h3>¿Se canceló esta pieza?</h3>
    <p>Úsalo solo si ya no se va a recibir (se canceló el pedido, se cambió por otra o se consiguió por otro lado). Sale de tu lista.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">No</button><button class="btn" onclick="danGuardarCancelada(${piezaId})">Sí, se canceló</button></div>`);
}
async function danGuardarCancelada(piezaId){
  try{ await api('PATCH', '/api/piezas/' + piezaId, { estatus:'Cancelada' }); toast('Pieza marcada como cancelada.', 'success'); closeModal(); render(); }catch(e){}
}
function danLlegoPieza(){
  showModal(`
    <h3>📦 Llegó una pieza</h3>
    <div class="field"><label>Siniestro, placas o vehículo</label><input id="dan_q" placeholder="Ej. YKC789 o Jetta" oninput="danBuscarPiezas()"></div>
    <div id="dan_res" class="subtle">Escribe al menos 3 letras o números.</div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`);
  setTimeout(() => { const el = document.getElementById('dan_q'); if(el) el.focus(); }, 50);
}
let danBuscarTimer = null;
function danBuscarPiezas(){
  clearTimeout(danBuscarTimer);
  danBuscarTimer = setTimeout(async () => {
    const q = ((document.getElementById('dan_q') || {}).value || '').trim();
    const cont = document.getElementById('dan_res'); if(!cont) return;
    if(q.length < 3){ cont.innerHTML = 'Escribe al menos 3 letras o números.'; return; }
    const lista = await api('GET', '/api/inicio-daniela/piezas-pendientes?q=' + encodeURIComponent(q), null, { silent:true }).catch(() => []);
    cont.innerHTML = !lista.length ? 'No hay piezas pendientes con ese dato.' : lista.map(z => `<div style="padding:8px 0;border-top:1px solid var(--border);">
      <b>${esc(z.descripcion)}</b><div class="subtle">${esc(z.vehiculo || '')} ${esc(z.placas || '')} · ${esc(z.siniestro_numero)} · ${esc(z.proveedor || '')}</div>
      <div style="display:flex;gap:6px;margin-top:6px;"><button class="btn small" onclick="marcarRecibida(${z.id})">✔ Llegó bien</button><button class="btn small secondary" onclick="abrirFormIncidencia(${z.id})">✖ Llegó mal</button></div></div>`).join('');
  }, 250);
}

/* ===================== AVISOS PUSH EN EL CELULAR (11-nov-2026) ===================== */
// Roberto (11-nov-2026): "Me pregunta Orlando como puede activar notificaciones push en su teléfono para que al
// tener algo por hacer en automático le avise". Caja en su inicio: activar, probar o ver por qué no se puede.
// 12-nov-2026: también en el inicio de Beto, Alejandra, Daniela y Roberto ("Los demás también me están pidiendo las
// notificaciones push"); solo en horario laboral (L-V 9-7, sáb 9-2).
// El servidor decide para quién hay avisos (/api/push/estado); ver server/push.js.
function claveAplicacion(b64){
  const p = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
function cajaAvisos(html){ return `<div class="card" style="padding:10px 12px;margin:8px 0 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">${html}</div>`; }
async function pintarAvisosPush(){
  const cont = document.getElementById('avisosPush');
  if(!cont) return;
  let est;
  try { est = await api('GET', '/api/push/estado', null, { silent:true }); } catch(e){ return; }
  if(!est || !est.disponible){ cont.innerHTML = ''; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const instalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)){
    cont.innerHTML = cajaAvisos(ios && !instalada
      ? '<span style="flex:1 1 220px;">🔔 Para recibir avisos en iPhone: en Safari toca <b>Compartir</b> → <b>Agregar a inicio</b>, abre SC Control desde ese ícono y aquí te aparecerá el botón.</span>'
      : '<span class="subtle" style="flex:1 1 220px;">🔔 Este navegador no permite avisos. Abre el tablero en Chrome (Android) o Safari (iPhone).</span>');
    return;
  }
  if(Notification.permission === 'denied'){
    cont.innerHTML = cajaAvisos('<span style="flex:1 1 220px;">🔕 Bloqueaste los avisos. Actívalos en los ajustes del navegador para este sitio (Notificaciones → Permitir) y vuelve a entrar.</span>');
    return;
  }
  let sub = null;
  try { const reg = await navigator.serviceWorker.ready; sub = await reg.pushManager.getSubscription(); } catch(e){}
  if(sub && Notification.permission === 'granted'){
    cont.innerHTML = cajaAvisos('<span class="badge verde">🔔 Avisos activados en este celular</span><button class="btn small secondary" onclick="probarAvisosPush()">Probar</button>');
    // Por si se borró en el servidor (o cambió de usuario): se vuelve a registrar sin preguntar.
    api('POST', '/api/push/suscribir', { subscription: sub.toJSON() }, { silent:true }).catch(() => {});
    return;
  }
  cont.innerHTML = cajaAvisos(`<span style="flex:1 1 220px;">Recibe un aviso en este celular cuando tengas algo por hacer.</span><button class="btn small" onclick="activarAvisosPush('${esc(est.clave_publica)}')">🔔 Activar avisos</button>`);
}
async function activarAvisosPush(clave){
  try{
    const permiso = await Notification.requestPermission();
    if(permiso !== 'granted'){ toast('No se dieron permisos de avisos.', 'warn'); return pintarAvisosPush(); }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if(!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveAplicacion(clave) });
    await api('POST', '/api/push/suscribir', { subscription: sub.toJSON() });
    toast('Listo: te avisaremos en este celular.', 'success');
    await probarAvisosPush(true);
  }catch(e){ toast('No se pudieron activar los avisos: ' + (e.message || e), 'error'); }
  pintarAvisosPush();
}
async function probarAvisosPush(silencioso){
  try { await api('POST', '/api/push/prueba', {}); if(!silencioso) toast('Aviso de prueba enviado.', 'success'); } catch(e){}
}

/* ===================== VISTA: INICIO DE ORLANDO (6-nov-2026) ===================== */
async function viewInicioOrlando(){
  const [d, apoyo, det] = await Promise.all([api('GET', '/api/inicio-orlando'), api('GET', '/api/inicio-orlando/calidad-pendiente?apoyo=1').catch(() => []),
    api('GET', '/api/detenidas', null, { silent:true }).catch(() => ({ detenidas: [] }))]);
  const n = d.numeros;
  const sub = x => [x.placas, x.cliente_nombre, x.aseguradora].filter(Boolean).map(esc).join(' · ');
  const esVanessa = !!currentUser && currentUser.rol === 'vanessa';
  const PASO = { excel:['Captúrala en Excel', '✔ Ya la capturé en Excel'], fotos:['Completa fotos y carpeta', '✔ Fotos y carpeta completas'], enviar:['Lista: envíasela a Roberto', '📤 Ya se la envié a Roberto'] };
  return `
  <h2 style="margin-bottom:4px;">Hola, ${esc((currentUser && currentUser.nombre) || 'Orlando')} 👋</h2>
  <p class="subtle" style="margin-top:0;">Esto es lo que tienes que hacer, en este orden. Toca el botón de cada unidad.</p>
  <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
  ${currentUser && currentUser.rol === 'vanessa' ? botonMensajesClientes() : '' /* 16-dic-2026: Vane es la responsable de los mensajes a clientes */}
  ${currentUser && currentUser.cubre_proveedores ? `<button class="btn" style="width:100%;margin-bottom:8px;background:#7c3aed;" onclick="goTo('refacciones-dani')">📦 Refacciones y proveedores (cubres a Dani)</button>
    <p class="subtle" style="margin:-2px 0 10px;text-align:center;">Hasta el ${esc(fechaCorta(currentUser.proveedores_hasta))} das el seguimiento a piezas y proveedores. También tienes Proveedores, Piezas recibidas, Incidencias, Correos y Carga masiva en el menú.</p>` : '' /* 16-dic-2026 */}
  <button class="btn secondary" style="width:100%;margin:4px 0 8px;" onclick="abrirAvisoCliente()">📣 Aviso al cliente (batería, llantas…)</button>
  <div class="grid-cards">
    ${tarjetaNumeroInicio(n.revisar, 'Por revisar', n.revisar ? 'ambar' : 'verde', 'revisar')}
    ${tarjetaNumeroInicio(n.desarme, 'Esperando desarme', n.desarme ? 'azul' : 'verde', 'desarme')}
    ${tarjetaNumeroInicio(n.complementos, 'Complementos', n.complementos ? 'rojo' : 'verde', n.reautorizar ? 'reautorizar' : 'complementos')}
    ${tarjetaNumeroInicio(n.por_enviar, 'Por enviar a Roberto', n.por_enviar ? 'ambar' : 'verde', 'captura')}
  </div>
  ${seccionDetenidas(det.detenidas, 'Beto encontró daño oculto. Documéntalo como complemento con sus fotos para que se pueda autorizar.')}
  ${seccionInicio('reautorizar', '🚨 Fotos editadas para reautorizar', `La aseguradora no autorizó estas piezas. Tienes ${d.horas_reautorizacion} horas para mandar las fotos editadas.`, d.reautorizar,
    c => cajaInicio(`${encabezadoUnidad(c.siniestro_id, c.vehiculo, c.siniestro_numero, sub(c), c.actualizado_en || c.creado_en)}
      <div style="margin-bottom:8px;"><b>Piezas:</b> ${esc(c.pieza_operacion || '')}</div>
      ${c.reincidencia ? `<div style="margin-bottom:8px;"><span class="badge rojo">🔁 Reincidencia: plazo de 12 h</span></div>` : ''}
      ${c.causa && c.causa !== 'Piezas no autorizadas por la aseguradora' ? `<div class="subtle" style="margin-bottom:8px;">${esc(c.causa)}</div>` : ''}
      ${c.con_daniela ? `<div style="margin-bottom:8px;"><span class="badge azul" style="white-space:normal;">⏸ Con Daniela: ${esc(c.con_daniela_nota || '')}</span><div class="subtle">Tu reloj está detenido hasta que Daniela responda.</div></div>` : ''}
      <div style="margin-bottom:10px;">${c.con_daniela || c.horas_restantes == null ? '' : c.horas_restantes < 0 ? `<span class="badge rojo">Venció hace ${-c.horas_restantes} h — avísale a Roberto</span>` : `<span class="badge ${c.horas_restantes <= 6 ? 'rojo' : 'ambar'}">Te quedan ${c.horas_restantes} h</span>`}
        <span class="badge ${c.fotos_editadas ? 'verde' : 'gris'}">${c.fotos_editadas} foto(s) subidas</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="FotosSC.abrirSubirFotos(${c.siniestro_id}, 'reautorizacion', { titulo:'Fotos editadas para reautorizar' })">📷 Subir fotos editadas</button>
        ${c.fotos_editadas ? `<button class="btn secondary" onclick="orlComplementoEnviado(${c.id}, true)">✔ Ya se enviaron</button>` : ''}
        ${c.con_daniela ? '' : `<button class="btn secondary" onclick="orlConDaniela(${c.id})">⏸ Depende de Daniela</button>`}
        ${botonesDocs(c)}
      </div>`))}
  ${seccionInicio('revisar', '1. Revisar unidades nuevas', 'Ya las recibió Alejandra. Empieza por la que lleva más tiempo esperando.', d.revisar,
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x), x.fecha_hora_disponible_revision)}
      <div style="margin-bottom:10px;">${x.estado_revision_tecnica === 'en_revision' ? '<span class="badge azul">Ya la empezaste</span>' : `<span class="badge ${x.dias_esperando >= 1 ? 'rojo' : 'ambar'}">${x.dias_esperando >= 1 ? `Esperando hace ${x.dias_esperando} día(s)` : 'Llegó hoy'}</span>`}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="orlRevisar(${x.siniestro_id}, '${esc(x.vehiculo || x.siniestro_numero)}')">🔍 ${x.estado_revision_tecnica === 'en_revision' ? 'Continuar revisión' : 'Revisar'}</button>
        ${botonesDocs(x)}
        <button class="btn ghost" onclick="abrirNoReparar(${x.siniestro_id})">🚫 No reparar</button>
      </div>`))}
  ${seccionInicio('desarme', '2. Terminar las que esperaban desarme', 'Cuando ya estén desarmadas, termina la revisión.', d.desarme,
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x), x.actualizado_en)}
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="orlTerminarRevision(${x.siniestro_id})">✔ Ya se desarmó: revisión terminada</button>
        ${botonesDocs(x)}
        <button class="btn ghost" onclick="abrirNoReparar(${x.siniestro_id})">🚫 No reparar</button>
      </div>`))}
  ${seccionInicio('complementos', '3. Hacer complementos', 'Daños ocultos que salieron en la reparación. Documéntalos con fotos y envíalos.', d.complementos,
    c => cajaInicio(`${encabezadoUnidad(c.siniestro_id, c.vehiculo, c.siniestro_numero, sub(c), c.creado_en)}
      <div style="margin-bottom:10px;"><b>Hallazgo:</b> ${esc(c.causa || '')}${c.pieza_operacion ? ' · ' + esc(c.pieza_operacion) : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn secondary" onclick="FotosSC.abrirSubirFotos(${c.siniestro_id}, 'otra', { titulo:'Fotos del complemento' })">📷 Fotos del daño</button>
        <button class="btn" onclick="orlComplementoEnviado(${c.id}, false)">✔ Complemento enviado</button>
        ${botonesDocs(c)}
      </div>`))}
  ${seccionInicio('captura', '4. Captura y envío a Roberto', 'Lo que antes hacía Vanessa: cada unidad te dice su siguiente paso. ⚠️ Aunque mandes el correo, si no terminas aquí a Roberto NO le llega para valuar.', d.captura,
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x), x.revision_tecnica_terminada_en)}
      <div style="margin-bottom:10px;"><span class="badge ambar">${x.paso === 'enviar' && x.valua_orlando && esVanessa ? (x.valua_orlando === 'elige' ? 'Lista: BDEO la valúa Orlando · ACG va a Roberto' : 'Lista: la valúa Orlando') : x.paso === 'enviar' && x.valua_orlando === 'elige' ? 'Lista: BDEO la valúas tú · ACG va a Roberto' : x.paso === 'enviar' && x.valua_orlando ? 'Lista: valúala y envíala a la aseguradora' : PASO[x.paso][0]}</span> <span class="subtle">Paso ${x.paso === 'excel' ? 1 : x.paso === 'fotos' ? 2 : 3} de 3</span>${x.valua_orlando === true && !esVanessa ? ' <span class="badge azul">La valúas tú</span>' : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="orlCaptura(${x.siniestro_id})">📋 Captura y envío</button>
        ${botonesDocs(x)}
        <button class="btn ghost" onclick="abrirNoReparar(${x.siniestro_id})">🚫 No reparar</button>
      </div>`))}
  ${/* 3-dic-2026 (Roberto: "Zurich y ANA los valúa él"): lo que antes era de Roberto, solo para esas dos aseguradoras. */''}
  ${/* 30-dic-2026 (Roberto): las valuaciones de Zurich y ANA "las hace Orla"; a Vanessa no le salen. */ esVanessa ? '' : seccionInicio('orl-esperando', '5. Zurich y ANA: esperando a la aseguradora', 'Las valuaste tú. Cuando contesten, regístralo aquí. En rojo, las de más de 3 días hábiles.', d.esperando || [],
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x))}
      <div style="margin-bottom:10px;">${x.vencida ? `<span class="badge rojo">Sin respuesta desde ${esc(fechaCorta(x.enviada))}</span>`
        : x.enviada ? `<span class="badge azul">Enviada el ${esc(fechaCorta(x.enviada))}</span>` : '<span class="badge gris">Sin fecha de envío</span>'}
        ${x.sistema_valuacion ? ` <span class="badge gris">${esc(x.sistema_valuacion)}</span>` : ''}${x.por_aclarar ? ' <span class="badge ambar">Por aclarar</span>' : ''}</div>
      <button class="btn" onclick="robRespuesta(${x.siniestro_id}, '${esc(x.vehiculo || x.siniestro_numero)}')">✅ Llegó la respuesta</button>`))}
  ${esVanessa ? '' : seccionInicio('orl-arrancar', '6. Zurich y ANA: arrancar', 'Autorizadas. Con la OT y los proveedores, envía el expediente completo: se avisa a Alejandra y Daniela.', d.arrancar || [],
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x))}
      <div style="margin-bottom:10px;">${x.falta_ot ? '<span class="badge ambar">Falta subir la OT</span>' : '<span class="badge verde">Lista para arrancar</span>'}${x.estado_autorizacion === 'parcial' ? ' <span class="badge ambar">Autorización parcial</span>' : ''}</div>
      <button class="btn" onclick="enviarExpedienteCompleto(${x.siniestro_id})">🚀 Enviar expediente completo</button>`))}
  ${seccionInicio('revisadas', 'Mis revisiones recientes', 'Si cambió el tipo de reparación, corrígelo aquí (últimos 15 días).', d.revisadas || [],
    x => cajaInicio(`${encabezadoUnidad(x.siniestro_id, x.vehiculo, x.siniestro_numero, sub(x), x.revision_tecnica_terminada_en)}
      <div style="margin-bottom:10px;"><span class="badge ${x.tipo_reparacion ? 'azul' : 'rojo'}">${esc(TIPO_REP[x.tipo_reparacion] || 'Sin tipo de reparación')}</span>${x.pt_evidente ? ' <span class="badge rojo">💥 PT evidente</span>' : ''}${x.valua_al_ingreso_en && !x.enviado_propietario ? ' <span class="badge gris">⏸ Se valúa a su ingreso</span>' : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${x.valua_al_ingreso_en && !x.enviado_propietario ? `<button class="btn small" onclick="orlEnviarDespues(${x.siniestro_id})">📤 Enviar a Roberto</button>` : ''}
        <button class="btn small secondary" onclick="orlElegirTipo(${x.siniestro_id}, '${esc(x.vehiculo || x.siniestro_numero)}', false)">✏️ Cambiar tipo de reparación</button>
        <button class="btn small ghost" onclick="abrirNoReparar(${x.siniestro_id})">🚫 No reparar</button>
      </div>`), { cerrada: true })}
  ${seccionCalidad(apoyo, { apoyo:true })}
  ${!(n.revisar + n.desarme + n.complementos + n.por_enviar + (n.esperando || 0) + (n.arrancar || 0)) ? '<div class="empty" style="margin-top:12px;">🎉 No tienes pendientes por ahora.</div>' : ''}`;
}
function orlRevisar(id, nombre){
  showModal(`
    <h3>Revisar ${esc(nombre)}</h3>
    <p><b>Paso 1.</b> Revisa los daños y toma tus fotos como siempre.</p>
    <p><b>Paso 2.</b> ¿Necesitas que la desarmen para ver todo el daño?</p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn" onclick="orlTerminarRevision(${id})">✔ No, ya terminé la revisión</button>
      <button class="btn secondary" onclick="orlPedirDesarme(${id})">🔧 Sí, necesita desarme</button>
      <button class="btn ghost" onclick="orlEmpezarRevision(${id})">Todavía no termino (la dejo empezada)</button>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>`);
}
async function orlCambioRevision(id, estado, mensaje){
  try{ await api('PATCH', '/api/siniestros/' + id, { estado_revision_tecnica: estado }); toast(mensaje, 'success'); closeModal(); render(); }catch(e){}
}
// 13-nov-2026 (Orlando, aprobado por Roberto): "cada que termino una revisión, me ponga el tipo de reparación, para que
// no me afecte en el indicador los autosurtidos para envío a valuación... y si son autosurtidos, que pueda colocar las
// piezas que requiero para que Daniela las consiga". También sirve para corregir el tipo después ("por si cambia").
const TIPO_REP = { TRADICIONAL:'Tradicional', EXPRES:'Exprés', AUTO_SURTIDO:'Autosurtido', BDEO:'BDEO', PDD:'PDD', CE:'CE' };
function orlTerminarRevision(id){ return orlElegirTipo(id, '', true); }
// 23-nov-2026. Roberto: "veo que en esa nueva ventana no indica de que carro hablamos" (Orlando mandó captura de la
// ventana de autosurtido de un Onix y se cargó por error en la Duster que estaba detrás). Las dos ventanas muestran
// arriba vehículo · placas · siniestro, tomados del expediente para que siempre sea la unidad correcta.
const orlUnidadCache = {};
async function orlUnidad(id){
  if(!orlUnidadCache[id]){
    try{ const s = await api('GET', '/api/siniestros/' + id); orlUnidadCache[id] = { vehiculo: s.vehiculo || '', placas: s.placas || '', numero: s.numero || '', aseguradora: s.aseguradora || '' }; }
    catch(e){ orlUnidadCache[id] = { vehiculo:'', placas:'', numero:'', aseguradora:'' }; }
  }
  return orlUnidadCache[id];
}
function orlCajaUnidad(u){
  if(!u || !(u.vehiculo || u.numero)) return '';
  return `<div style="background:#eef4ff;border-radius:10px;padding:8px 10px;margin:0 0 10px;">
    <div style="font-weight:700;">🚗 ${esc(String(u.vehiculo || '').trim())}</div>
    <div class="subtle">${[u.placas ? String(u.placas).toUpperCase() : '', u.numero ? 'Sin. ' + u.numero : ''].filter(Boolean).map(esc).join(' · ')}</div></div>`;
}
async function orlElegirTipo(id, nombre, terminar){
  const u = await orlUnidad(id);
  showModal(`<h3 style="margin-top:0;">${terminar ? 'Revisión terminada' : 'Cambiar tipo de reparación'}</h3>
    ${orlCajaUnidad(u)}
    <p style="margin:4px 0 10px;"><b>¿Qué tipo de reparación es?</b></p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      ${Object.entries(TIPO_REP).map(([k, t]) => `<button class="btn secondary" onclick="orlTipoElegido(${id}, '${k}', ${terminar})">${esc(t)}</button>`).join('')}
    </div>
    <button class="btn danger" style="width:100%;margin-top:8px;" onclick="orlPtEvidente(${id})">💥 PT evidente</button>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>`);
}
async function orlTipoElegido(id, tipo, terminar){
  if(tipo !== 'AUTO_SURTIDO') return orlGuardarTipo(id, tipo, terminar, []);
  const u = await orlUnidad(id);
  showModal(`<h3 style="margin-top:0;">Autosurtido</h3>
    ${orlCajaUnidad(u)}
    <p style="margin:4px 0;">Escribe las piezas que se necesitan, <b>una por renglón</b>. Le llegan a <b>Daniela</b> para que las consiga.</p>
    <p class="subtle" style="margin:0 0 8px;">No cuenta en tu indicador de envío a valuación: se valúa cuando la unidad reingresa.</p>
    <textarea id="orlPiezasAuto" rows="6" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Fascia delantera&#10;Faro izquierdo"></textarea>
    <div class="modal-actions"><button class="btn secondary" onclick="orlElegirTipo(${id}, '', ${terminar})">← Atrás</button>
      <button class="btn" onclick="orlGuardarTipo(${id}, 'AUTO_SURTIDO', ${terminar}, document.getElementById('orlPiezasAuto').value.split(/\\r?\\n/))">Guardar y mandar a Daniela</button></div>`);
  // 21-nov-2026 (Orlando: "no me deja avanzar de este menú, donde pongo la pieza que se necesita del carro para Daniela"):
  // el '\n' dentro de la plantilla se convertía en un salto de línea real dentro del onclick y el botón no hacía nada.
  // Con '\\n' el HTML recibe el texto \n y el split funciona.
}
async function orlGuardarTipo(id, tipo, terminar, piezas){
  piezas = (piezas || []).map(p => String(p).trim()).filter(Boolean);
  try{
    await api('PATCH', '/api/siniestros/' + id, terminar ? { estado_revision_tecnica:'revision_terminada', tipo_reparacion: tipo } : { tipo_reparacion: tipo });
    if(tipo === 'AUTO_SURTIDO' && piezas.length){
      for(const pieza of piezas) await api('POST', '/api/autosurtido-piezas', { siniestro_id: id, pieza });
      await api('PATCH', '/api/siniestros/' + id, { enviado_propietario: 1, enviado_propietario_fecha: hoyLocalISO() });
    }
    toast(tipo === 'AUTO_SURTIDO' ? (piezas.length ? 'Listo: Daniela ya tiene las piezas.' : 'Guardado como autosurtido.')
      : terminar ? 'Revisión terminada. Ahora te sale en "Captura y envío a Roberto".' : 'Tipo de reparación actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}
// 13-nov-2026: la reautorización depende de Daniela -> se detiene el reloj de Orlando.
function orlConDaniela(id){
  showModal(`<h3 style="margin-top:0;">⏸ Depende de Daniela</h3>
    <p style="margin:4px 0 8px;">¿Qué necesitas de Daniela para poder regresar el expediente? Tu reloj se detiene hasta que ella responda.</p>
    <textarea id="orlNotaDaniela" rows="3" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Ej. confirmar con el proveedor que la tapa no incluye las molduras"></textarea>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="orlEnviarConDaniela(${id})">Pasar a Daniela</button></div>`);
}
async function orlEnviarConDaniela(id){
  const nota = (document.getElementById('orlNotaDaniela') || {}).value || '';
  if(!nota.trim()) return toast('Escribe qué necesitas de Daniela.', 'error');
  try{ await api('POST', `/api/complementos/${id}/con-daniela`, { nota }); toast('Listo: Daniela ya lo tiene y tu reloj está detenido.', 'success'); closeModal(); render(); }catch(e){}
}
async function danReautListo(id){
  showModal(`<h3 style="margin-top:0;">✔ Ya quedó</h3>
    <p style="margin:4px 0 8px;">¿Qué le respondes a Orlando? (opcional)</p>
    <textarea id="danRespReaut" rows="3" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;"></textarea>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="danReautEnviar(${id})">Regresar a Orlando</button></div>`);
}
async function danReautEnviar(id){
  try{ await api('POST', `/api/complementos/${id}/daniela-listo`, { respuesta: (document.getElementById('danRespReaut') || {}).value || '' });
    toast('Listo: regresó a Orlando.', 'success'); closeModal(); render(); }catch(e){}
}
// 27-nov-2026 (Orlando: "colocar alguna opción que diga 'unidad no reparar' y que haya un campo de texto libre para
// poder poner la explicación del porqué"). La unidad sale de todos los pendientes; Dani o Roberto la pueden regresar.
const ROLES_NO_REPARAR = ['orlando', 'vanessa', 'atencion_cliente', 'operativo', 'beto', 'jefe', 'admin'];
async function abrirNoReparar(id){
  const u = await orlUnidad(id);
  showModal(`<h3 style="margin-top:0;">🚫 No reparar</h3>
    ${orlCajaUnidad(u)}
    <p style="margin:4px 0 8px;">La unidad sale de los pendientes de todos. <b>¿Por qué no se va a reparar?</b></p>
    <textarea id="noRepMotivo" rows="3" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Ej. el cliente decidió no repararla por el seguro"></textarea>
    <p class="subtle" style="margin:6px 0 0;">Si al final sí entra, Daniela o Roberto la regresan a proceso.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarNoReparar(${id})">Marcar "No reparar"</button></div>`);
}
async function guardarNoReparar(id){
  const motivo = ((document.getElementById('noRepMotivo') || {}).value || '').trim();
  if(motivo.length < 5) return toast('Escribe por qué no se va a reparar.', 'error');
  try{ await api('POST', `/api/siniestros/${id}/no-reparar`, { motivo }); toast('Listo: la unidad quedó como "No reparar".', 'success'); closeModal(); render(); }catch(e){}
}
// 28-dic-2026: archivar siempre con motivo (server/archivar.js). También para las que se archivaron sin él.
const archivadaSinMotivo = s => !!s.archivado && !s.fecha_entrega_real && !['No reparar','Pérdida total','Archivada','Cerrado','Fusionado'].includes(s.estatus_general);
async function abrirArchivar(id){
  const u = await orlUnidad(id);
  const op = (v, t, a) => `<label style="display:flex;gap:8px;align-items:flex-start;padding:8px 0;cursor:pointer;"><input type="radio" name="arc_tipo" value="${v}" style="width:auto;margin-top:4px;"><span><b>${t}</b><br><span class="subtle" style="font-size:13px;">${a}</span></span></label>`;
  showModal(`<h3 style="margin-top:0;">📦 ¿Por qué se archiva?</h3>
    ${orlCajaUnidad(u)}
    ${op('no_reparar', '🚫 No se repara', 'El cliente decidió no repararla, se fue con otro taller…')}
    ${op('perdida_total', 'Pérdida total', 'La aseguradora ya la determinó')}
    ${op('otro', 'Otro motivo', 'Pago de daños, cancelada, no procede…')}
    <textarea id="arc_motivo" rows="3" maxlength="300" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Explica el motivo"></textarea>
    <p class="subtle" style="margin:6px 0 0;">Sale de los pendientes de todos y queda en el historial. Se puede regresar a proceso.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarArchivar(${id})">Archivar</button></div>`);
}
async function guardarArchivar(id){
  const tipo = (document.querySelector('input[name="arc_tipo"]:checked') || {}).value;
  const motivo = ((document.getElementById('arc_motivo') || {}).value || '').trim();
  if(!tipo) return toast('Elige una de las tres opciones.', 'error');
  if(motivo.length < 5) return toast('Escribe el motivo.', 'error');
  try{ await api('POST', `/api/siniestros/${id}/archivar`, { tipo, motivo }); toast('Unidad archivada con su motivo.', 'success'); closeModal(); render(); }catch(e){}
}
async function regresarAProceso(id){
  if(!confirm('¿Regresar esta unidad a proceso? Vuelve a aparecer en los pendientes.')) return;
  try{ await api('PATCH', `/api/siniestros/${id}/desarchivar`, {}); toast('La unidad regresó a proceso.', 'success'); render(); }catch(e){}
}
// 28-nov-2026: PT evidente (ver server/ptEvidente.js). GNP: fotos e inventario al grupo de GNP para que la decreten por
// CE. Otras aseguradoras: se salta captura y carpeta y le llega a Roberto para valuar.
async function orlPtEvidente(id){
  const u = await orlUnidad(id);
  const gnp = /^gnp/i.test(String(u.aseguradora || '').trim());
  showModal(`<h3 style="margin-top:0;">💥 PT evidente</h3>
    ${orlCajaUnidad(u)}
    ${gnp ? `<p style="margin:4px 0 8px;"><b>Es de GNP:</b> manda las <b>fotos y el inventario al grupo de GNP</b> para que la decreten por CE. Roberto no la valúa.</p>
      <p class="subtle" style="margin:0;">Ya no te pide captura ni carpeta.</p>`
      : `<p style="margin:4px 0 8px;">Tu revisión termina aquí: <b>no te pide captura de Excel ni carpeta</b> y le llega a Roberto para valuar como PT evidente.</p>
      <p class="subtle" style="margin:0;">Asegúrate de haber tomado tus fotos.</p>`}
    <div class="modal-actions"><button class="btn secondary" onclick="orlElegirTipo(${id}, '', true)">← Atrás</button>
      <button class="btn danger" onclick="orlPtEvidenteGuardar(${id}, ${gnp})">${gnp ? 'Ya mandé fotos e inventario a GNP' : 'Mandar a Roberto como PT evidente'}</button></div>`);
}
async function orlPtEvidenteGuardar(id, gnp){
  try{ await api('POST', `/api/siniestros/${id}/pt-evidente`, {});
    toast(gnp ? 'Listo: queda esperando que GNP la decrete por CE.' : 'Listo: le llegó a Roberto como PT evidente.', 'success'); closeModal(); render(); }catch(e){}
}
// 28-nov-2026 (Orlando: "para avanzar en el proceso de cada siniestro en revisión – captura y carpeta – envío a Roberto,
// sea en el mismo pop up y no se cierre y me posicione de nuevo en la parte alta del tablero"): una ventana con los 3
// pasos que se van palomeando sin cerrarse; al cerrar, la pantalla se queda donde estaba.
// Al enviar a Roberto también queda "listo para valuación" (antes solo se marcaba el envío y a Roberto no le llegaba).
const ORL_PASOS = [['excel', 'Capturé en Excel'], ['fotos', 'Fotos y carpeta completas'], ['enviar', 'Enviada a Roberto']];
async function orlCaptura(id){
  let s; try{ s = await api('GET', '/api/siniestros/' + id); }catch(e){ return; }
  // 3-dic-2026: en Zurich el paso 3 es "Valué y envié a la aseguradora" (la valúa Orlando). En ANA elige:
  // BDEO la valúa él; ACG se la envía a Roberto (Roberto: "los que se valúen de ANA mediante ACG sí lo hago yo").
  const aseg = String(s.aseguradora || '').trim().toUpperCase();
  const esAna = aseg === 'ANA';
  const valuaYo = aseg === 'ZURICH' || (esAna && s.sistema_valuacion !== 'ACG');
  // 5-dic-2026 (Orlando): exprés/autosurtido -> paso 3 con opción "Se valúa a su ingreso".
  const expAuto = !esAna && !valuaYo && ['EXPRES', 'AUTO_SURTIDO'].includes(s.tipo_reparacion);
  const hecho = { excel: !!s.excel_capturado, fotos: !!s.fotos_completas, enviar: !!s.valuacion_fecha_envio || !!s.enviado_propietario };
  const pasos = esAna ? [ORL_PASOS[0], ORL_PASOS[1], ['enviar', s.sistema_valuacion === 'ACG' ? 'Enviada a Roberto (ACG)' : s.valuacion_fecha_envio ? 'Valué y envié (BDEO)' : 'BDEO: la valúa Orlando · ACG: va a Roberto']]
    : valuaYo ? [ORL_PASOS[0], ORL_PASOS[1], ['enviar', 'Valué y envié a la aseguradora']] : ORL_PASOS;
  const siguiente = pasos.find(([k]) => !hecho[k]);
  showModal(`<h3 style="margin-top:0;">📋 ${valuaYo ? 'Captura y valuación' : 'Captura y envío a Roberto'}</h3>
    ${orlCajaUnidad({ vehiculo: s.vehiculo, placas: s.placas, numero: s.numero })}
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${pasos.map(([k, t], i) => hecho[k]
        ? `<div style="padding:10px 12px;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;font-weight:600;">✔ ${i + 1}. ${t}</div>`
        : siguiente && siguiente[0] === k
          ? k === 'enviar' && valuaYo && !esAna && currentUser.rol === 'vanessa' ? `<div style="padding:10px 12px;border-radius:10px;border:1px dashed var(--border);">${i + 1}. La valúa y la envía <b>Orlando</b>. Tu parte ya quedó.</div>`
          : `<button class="btn" style="text-align:left;padding:12px;" onclick="${expAuto && k === 'enviar' ? `orlTipoEnvio(${id}, '${esc(s.vehiculo || s.numero).replace(/'/g, '&#39;')}')` : esAna && k === 'enviar' ? `orlAnaSistema(${id}, '${esc(s.vehiculo || s.numero).replace(/'/g, '&#39;')}')` : valuaYo && k === 'enviar' ? `orlValueEnvie(${id}, '${esc(s.vehiculo || s.numero).replace(/'/g, '&#39;')}', '${esc(s.aseguradora || '')}')` : `orlCapturaPaso(${id}, '${k}')`}">${i + 1}. ${t}</button>`
          : `<div style="padding:10px 12px;border-radius:10px;border:1px dashed var(--border);color:var(--gris-500);">${i + 1}. ${t}</div>`).join('')}
    </div>
    ${!siguiente ? (valuaYo && s.valuacion_fecha_envio ? '<p style="margin:12px 0 0;"><b>🎉 Listo:</b> ya está en "Esperando a la aseguradora".</p>' : '<p style="margin:12px 0 0;"><b>🎉 Listo:</b> a Roberto ya le llegó para valuar.</p>') : ''}
    <div class="modal-actions"><button class="btn ${siguiente ? 'secondary' : ''}" onclick="orlCapturaCerrar()">${siguiente ? 'Cerrar (sigo después)' : 'Cerrar'}</button></div>`);
}
// 3-dic-2026: "Valué y envié" de Orlando para Zurich y ANA. En ANA elige BDEO o ACG (Roberto: "solo cuando sea ANA").
function orlAnaSistema(id, nombre){
  showModal(`<h3 style="margin-top:0;">ANA: ¿por dónde se valúa?</h3>
    <p class="subtle" style="margin-top:0;">${esc(nombre)}</p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${currentUser.rol === 'vanessa' ? '<div style="padding:10px 12px;border-radius:10px;border:1px dashed var(--border);">📱 BDEO: la valúa <b>Orlando</b>. Tu parte ya quedó.</div>' : `<button class="btn" style="text-align:left;padding:12px;" onclick="orlValueEnvie(${id}, '${esc(nombre).replace(/'/g, '&#39;')}', 'ANA')">📱 BDEO: la valúo yo</button>`}
      <button class="btn secondary" style="text-align:left;padding:12px;" onclick="orlAnaAcg(${id})">🖥️ ACG: se la envío a Roberto</button>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="orlCaptura(${id})">← Atrás</button></div>`);
}
async function orlAnaAcg(id){
  try{ await api('PATCH', '/api/siniestros/' + id, { sistema_valuacion:'ACG' }); await orlCapturaPaso(id, 'enviar'); }catch(e){}
}
function orlValueEnvie(id, nombre, aseguradora){
  const ana = String(aseguradora || '').trim().toUpperCase() === 'ANA'; // en ANA, aquí siempre es BDEO (ACG va a Roberto)
  showModal(`
    <h3>Valué y envié</h3>
    <p class="subtle" style="margin-top:0;">${esc(nombre)} · ${esc(aseguradora)}</p>
    ${ana ? '<p style="margin:0 0 8px;"><span class="badge azul">📱 Por BDEO</span></p>' : ''}
    <div class="field"><label>¿Qué día la enviaste a la aseguradora?</label><input id="orl_fecha" type="date" value="${hoyLocalISO()}" max="${hoyLocalISO()}"></div>
    <div class="row-flex">
      <div class="field"><label>Folio (opcional)</label><input id="orl_folio"></div>
      <div class="field"><label>Importe (opcional)</label><input id="orl_importe" type="number" step="0.01" inputmode="decimal"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="${ana ? `orlAnaSistema(${id}, '${esc(nombre).replace(/'/g, '&#39;')}')` : `orlCaptura(${id})`}">← Atrás</button><button class="btn" onclick="orlGuardarValuacion(${id}, ${ana})">Guardar</button></div>`);
}
async function orlGuardarValuacion(id, ana){
  const fecha = document.getElementById('orl_fecha').value;
  if(!fecha){ toast('Indica la fecha de envío.', 'error'); return; }
  const folio = document.getElementById('orl_folio').value.trim(), importe = document.getElementById('orl_importe').value;
  try{
    await api('PATCH', '/api/siniestros/' + id, { sistema_valuacion: ana ? 'BDEO' : 'Sistema propio (Zurich)',
      valuacion_fecha_envio: fecha, estado_valuacion:'enviada', estado_autorizacion:'en_autorizacion', autorizacion_fecha_envio: fecha,
      ...(folio ? { valuacion_folio: folio } : {}), ...(importe !== '' ? { valuacion_importe: Number(importe) } : {}) });
    toast('Registrada. Ahora está en "Esperando a la aseguradora".', 'success');
    orlCaptura(id);
  }catch(e){}
}
// 5-dic-2026 (Orlando): en exprés/autosurtido el paso 3 tiene dos opciones.
function orlTipoEnvio(id, nombre){
  showModal(`<h3 style="margin-top:0;">Paso 3: ¿se envía a valuar?</h3>
    <p class="subtle" style="margin-top:0;">${esc(nombre)} · Exprés / autosurtido</p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn" style="text-align:left;padding:12px;" onclick="orlValuaAlIngreso(${id}, true)">⏸ Se valúa a su ingreso (no se envía)</button>
      <button class="btn secondary" style="text-align:left;padding:12px;" onclick="orlCapturaPaso(${id}, 'enviar')">📤 Enviar a Roberto<br><span class="subtle" style="font-weight:400;">Posible daño menor al deducible, o hay que asegurar el pago del deducible</span></button>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="orlCaptura(${id})">← Atrás</button></div>`);
}
async function orlValuaAlIngreso(id, valor){
  try{
    await api('POST', `/api/siniestros/${id}/valua-al-ingreso`, { valor });
    if(valor){ closeModal(); toast('Listo: sale de tu lista y se detiene el reloj.', 'success'); render(); }
  }catch(e){}
}
async function orlEnviarDespues(id){
  if(!confirm('¿Enviar esta unidad a Roberto para valuar?')) return;
  try{ await orlValuaAlIngreso(id, false); await orlCapturaPaso(id, 'enviar'); toast('Enviada a Roberto.', 'success'); closeModal(); render(); }catch(e){}
}
async function orlCapturaPaso(id, paso){
  const hoy = hoyLocalISO();
  const cambios = paso === 'excel' ? { excel_capturado:1, excel_capturado_fecha: hoy }
    : paso === 'fotos' ? { fotos_completas:1, fotos_completas_fecha: hoy } : { enviado_propietario:1, enviado_propietario_fecha: hoy };
  try{
    await api('PATCH', '/api/siniestros/' + id, cambios);
    if(paso === 'enviar') await api('PATCH', '/api/siniestros/' + id, { estado_expediente:'listo_para_valuacion' });
    orlCaptura(id);
  }catch(e){}
}
async function orlCapturaCerrar(){
  const y = window.scrollY;
  closeModal(); await render(); window.scrollTo(0, y);
}
function orlPedirDesarme(id){ return orlCambioRevision(id, 'requiere_desarme', 'Marcada para desarme. Avísale a Beto.'); }
function orlEmpezarRevision(id){ return orlCambioRevision(id, 'en_revision', 'Quedó como empezada.'); }
async function orlComplementoEnviado(id, esReautorizacion){
  try{
    await api('PATCH', '/api/complementos/' + id, { estado:'enviado' });
    toast(esReautorizacion ? 'Listo: Roberto ya ve que las fotos se enviaron.' : 'Complemento marcado como enviado.', 'success');
    render();
  }catch(e){}
}
async function orlSiguientePaso(id, paso){
  const hoy = hoyLocalISO();
  const cambios = paso === 'excel' ? { excel_capturado:1, excel_capturado_fecha: hoy }
    : paso === 'fotos' ? { fotos_completas:1, fotos_completas_fecha: hoy } : { enviado_propietario:1, enviado_propietario_fecha: hoy };
  try{ await api('PATCH', '/api/siniestros/' + id, cambios); toast('Listo.', 'success'); render(); }catch(e){}
}

/* ===================== VISTA: INICIO DE ROBERTO (7-nov-2026) =====================
   Mismo criterio que el resto del equipo: arriba lo que le toca a Roberto, en orden y con botón; abajo solo lo
   que está atorado en el equipo. El resumen completo anterior sigue disponible con "Ver resumen completo". */
let ROB = null;
async function viewInicioRoberto(){
  const [d, entradas] = await Promise.all([api('GET', '/api/inicio-roberto'), api('GET', '/api/asistencia/hoy', null, { silent: true }).catch(() => null)]);
  ROB = d;
  const n = d.numeros;
  const sub = x => [x.placas, x.cliente_nombre, x.aseguradora].filter(Boolean).map(esc).join(' · ');
  const tarjetaAlerta = (a, i) => cajaInicio(`<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;">
      <div><b>${esc(a.titulo)}</b><div class="subtle">Le toca a ${esc(a.quien)}</div></div>
      <div style="display:flex;gap:8px;align-items:center;"><span class="badge rojo" style="font-size:14px;">${a.items.length}</span>
      <button class="btn small secondary" onclick="robVerAlerta(${i})">Ver cuáles</button></div></div>`);
  return `
  <h2 style="margin-bottom:4px;">Hola, ${esc(((currentUser && currentUser.nombre) || 'Roberto').split(' ')[0])} 👋</h2>
  <p class="subtle" style="margin-top:0;">Arriba lo que te toca a ti, en orden. Abajo, solo lo que está atorado en el equipo.</p>
  ${/* 13-nov-2026 (Roberto: "en qué parte del tablero puedo ver los reportes tanto de la mañana como el de la tarde, no
     veo la opción en mi resumen"): accesos directos a las dos páginas, listas para copiar al grupo. */''}
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0 12px;">
    <button class="btn secondary" onclick="window.open('/reporte-dia.html', '_blank')">📋 Reporte de la mañana</button>
    <button class="btn secondary" onclick="window.open('/reporte-dia.html?tipo=corte', '_blank')">🕒 Corte de las 3</button>
  </div>
  <div id="avisosPush"></div>${(setTimeout(pintarAvisosPush, 0), '')}
  ${botonMensajesClientes() /* 16-dic-2026: Roberto ve lo mismo que Vane, Ale y Dani */}
  ${seccionPorRetirar()}
  <div class="grid-cards">
    ${tarjetaNumeroInicio(n.por_valuar, 'Por valuar', n.por_valuar ? 'ambar' : 'verde', 'por-valuar')}
    ${tarjetaNumeroInicio(n.esperando, 'Esperando a la aseguradora', 'azul', 'esperando')}
    ${tarjetaNumeroInicio(n.por_arrancar, 'Por arrancar', n.por_arrancar ? 'ambar' : 'verde', 'arrancar')}
    ${tarjetaNumeroInicio(n.alertas, 'Alertas del taller', n.alertas ? 'rojo' : 'verde', 'alertas')}
  </div>
  ${seccionPagosPorConfirmar(d.pagos_por_confirmar || [])}
  ${seccionEntradasHoy(entradas)}
  ${seccionInicio('reaut', '🚨 Reautorizaciones por vencer', 'Orlando tiene poco tiempo (o ya se le pasó) para mandar las fotos editadas.', d.reautorizaciones,
    c => cajaInicio(`${encabezadoUnidad(c.id, c.vehiculo, c.numero, sub(c))}
      <div style="margin-bottom:8px;"><b>Piezas:</b> ${esc(c.pieza_operacion || '')}</div>
      <span class="badge rojo">${c.horas_restantes < 0 ? `Venció hace ${-c.horas_restantes} h` : `Quedan ${c.horas_restantes} h`}</span>`))}
  ${seccionInicio('por-valuar', '1. Valuar', 'Expedientes listos. Cuando lo valúes y lo envíes a la aseguradora, regístralo aquí.', d.por_valuar,
    x => cajaInicio(`${encabezadoUnidad(x.id, x.vehiculo, x.numero, sub(x))}
      ${x.pt_evidente ? '<div style="margin-bottom:8px;"><span class="badge rojo">💥 PT evidente (Orlando)</span></div>' : ''}
      <button class="btn" onclick="robValueEnvie(${x.id}, '${esc(x.vehiculo || x.numero)}')">📤 Valué y envié</button>`))}
  ${seccionInicio('pt-ce', '💥 PT evidente GNP: esperando decreto por CE', 'Orlando ya mandó fotos e inventario al grupo de GNP. Cuando GNP la decrete, se marca como pérdida total.', d.pt_ce || [],
    x => cajaInicio(`${encabezadoUnidad(x.id, x.vehiculo, x.numero, sub(x), x.pt_ce_enviado_en)}`))}
  ${seccionInicio('esperando', '2. Esperando a la aseguradora', 'En rojo, las que llevan más de 3 días hábiles sin respuesta.', d.esperando,
    x => cajaInicio(`${encabezadoUnidad(x.id, x.vehiculo, x.numero, sub(x))}
      <div style="margin-bottom:10px;">${x.vencida ? `<span class="badge rojo">Sin respuesta desde ${esc(fechaCorta(x.enviada))}</span>`
        : x.enviada ? `<span class="badge azul">Enviada el ${esc(fechaCorta(x.enviada))}</span>` : '<span class="badge gris">Sin fecha de envío</span>'}
        ${x.por_aclarar ? ' <span class="badge ambar">Por aclarar</span>' : ''}</div>
      <button class="btn" onclick="robRespuesta(${x.id}, '${esc(x.vehiculo || x.numero)}')">✅ Llegó la respuesta</button>`))}
  ${seccionInicio('arrancar', '3. Arrancar', 'Autorizadas. Cuando tengan OT y proveedores, envía el expediente completo: se avisa a Alejandra y Daniela.', d.por_arrancar,
    x => cajaInicio(`${encabezadoUnidad(x.id, x.vehiculo, x.numero, sub(x))}
      <div style="margin-bottom:10px;">${x.faltan.length ? `<span class="badge ambar" style="white-space:normal;">Falta: ${esc(x.faltan.join(' y '))}</span>` : '<span class="badge verde">Lista para arrancar</span>'}
        ${x.estado_autorizacion === 'parcial' ? ' <span class="badge ambar">Autorización parcial</span>' : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" onclick="enviarExpedienteCompleto(${x.id})">🚀 Enviar expediente completo</button>
        ${x.faltan.some(f => f.startsWith('proveedor')) ? `<button class="btn small secondary" onclick="avisarProveedoresPendientes(${x.id})">Avisar que faltan proveedores</button>` : ''}
      </div>`))}
  ${seccionInicio('complementos', '4. Complementos que requieren tu decisión', `Daño oculto de más de $${Number(d.limite_complemento).toLocaleString('es-MX')}: solo tú puedes autorizarlo.`, d.complementos,
    c => cajaInicio(`${encabezadoUnidad(c.id, c.vehiculo, c.numero, sub(c))}
      <div style="margin-bottom:10px;"><b>${esc(c.causa || '')}</b>${c.pieza_operacion ? ' · ' + esc(c.pieza_operacion) : ''} · <b>$${Number(c.importe || 0).toLocaleString('es-MX')}</b></div>
      <div style="display:flex;gap:6px;"><button class="btn" onclick="robDecisionComplemento(${c.complemento_id}, 'autorizado')">✔ Autorizar</button>
      <button class="btn secondary" onclick="robDecisionComplemento(${c.complemento_id}, 'rechazado')">✖ Rechazar</button></div>`))}
  ${d.alertas.length ? `<div id="sec-alertas" style="margin-top:22px;"><h3 style="margin:0 0 2px;">Alertas del taller</h3>
    <p class="subtle" style="margin:0 0 6px;">Lo que está atorado en el equipo. Toca "Ver cuáles" para saber qué unidades son.</p>
    ${d.alertas.map(tarjetaAlerta).join('')}</div>` : '<div id="sec-alertas" class="empty" style="margin-top:18px;">✅ Nada atorado en el taller.</div>'}
  <div style="margin-top:24px;text-align:center;"><button class="btn ghost" onclick="state.resumenCompleto=true;render();">Ver resumen completo</button></div>`;
}
function robVerAlerta(i){
  const a = ROB && ROB.alertas[i]; if(!a) return;
  showModal(`
    <h3>${esc(a.titulo)} (${a.items.length})</h3>
    <p class="subtle" style="margin-top:0;">Le toca a ${esc(a.quien)}.</p>
    ${a.items.map(x => `<div style="padding:8px 0;border-top:1px solid var(--border);"><span class="link" onclick="closeModal();goSiniestro(${x.id})"><b>${esc(x.numero)}</b></span>
      <div class="subtle">${esc(x.detalle || '')}</div></div>`).join('')}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`, true);
}
function robValueEnvie(id, nombre){
  showModal(`
    <h3>Valué y envié</h3>
    <p class="subtle" style="margin-top:0;">${esc(nombre)}</p>
    <div class="field"><label>¿Qué día la enviaste a la aseguradora?</label><input id="rob_fecha" type="date" value="${hoyLocalISO()}" max="${hoyLocalISO()}"></div>
    <div class="row-flex">
      <div class="field"><label>Folio (opcional)</label><input id="rob_folio"></div>
      <div class="field"><label>Importe (opcional)</label><input id="rob_importe" type="number" step="0.01" inputmode="decimal"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="robGuardarEnvio(${id})">Guardar</button></div>`);
}
async function robGuardarEnvio(id){
  const fecha = document.getElementById('rob_fecha').value;
  if(!fecha){ toast('Indica la fecha de envío.', 'error'); return; }
  const folio = document.getElementById('rob_folio').value.trim(), importe = document.getElementById('rob_importe').value;
  try{
    await api('PATCH', '/api/siniestros/' + id, { valuacion_fecha_envio: fecha, estado_valuacion:'enviada', estado_autorizacion:'en_autorizacion',
      autorizacion_fecha_envio: fecha, ...(folio ? { valuacion_folio: folio } : {}), ...(importe !== '' ? { valuacion_importe: Number(importe) } : {}) });
    toast('Registrada. Ahora está en "Esperando a la aseguradora".', 'success');
    closeModal(); render();
  }catch(e){}
}
let ROB_RESP = null;
function robRespuesta(id, nombre){ ROB_RESP = { id, nombre, estado:'' }; robPintarRespuesta(); }
function robPintarRespuesta(){
  const r = ROB_RESP;
  const opc = (v, t) => `<button type="button" class="btn ${r.estado === v ? '' : 'secondary'}" onclick="robRespGuardarCampos();ROB_RESP.estado='${v}';robPintarRespuesta();">${t}</button>`;
  const conPiezas = r.estado === 'autorizada' || r.estado === 'parcial';
  showModal(`
    <h3>Llegó la respuesta</h3>
    <p class="subtle" style="margin-top:0;">${esc(r.nombre)}</p>
    <div class="field"><label>¿Qué respondió la aseguradora?</label><div style="display:flex;gap:6px;flex-wrap:wrap;">
      ${opc('autorizada', 'Autorizada')} ${opc('parcial', 'Parcial')} ${opc('rechazada', 'Rechazada')} ${opc('por_aclarar', 'Por aclarar')}</div></div>
    ${conPiezas ? `<div class="row-flex">
      <div class="field"><label>Piezas a cambio</label><input id="rob_piezas" type="number" min="0" inputmode="numeric" value="${esc(r.piezas || '')}"></div>
      <div class="field"><label>¿Quién autorizó?</label><input id="rob_autorizador" value="${esc(r.autorizador || 'Ajustador')}"></div></div>
      <div class="field"><label>Fecha de respuesta</label><input id="rob_fresp" type="date" value="${esc(r.fecha || hoyLocalISO())}" max="${hoyLocalISO()}"></div>` : ''}
    ${r.estado === 'parcial' ? '<p class="subtle">Al guardar se abre la solicitud de reautorización para las piezas que no autorizaron.</p>' : ''}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="robGuardarRespuesta()">Guardar</button></div>`);
}
function robRespGuardarCampos(){
  const g = k => document.getElementById(k);
  if(g('rob_piezas')) ROB_RESP.piezas = g('rob_piezas').value;
  if(g('rob_autorizador')) ROB_RESP.autorizador = g('rob_autorizador').value;
  if(g('rob_fresp')) ROB_RESP.fecha = g('rob_fresp').value;
}
async function robGuardarRespuesta(){
  robRespGuardarCampos();
  const r = ROB_RESP;
  if(!r.estado){ toast('Elige qué respondió la aseguradora.', 'error'); return; }
  const cambios = { estado_autorizacion: r.estado };
  if(r.estado === 'autorizada' || r.estado === 'parcial'){
    if(r.piezas === undefined || r.piezas === ''){ toast('Indica cuántas piezas a cambio autorizaron (0 si ninguna).', 'error'); return; }
    if(!String(r.autorizador || '').trim()){ toast('Indica quién autorizó.', 'error'); return; }
    Object.assign(cambios, { piezas_autorizadas_cambio: Number(r.piezas), autorizador: r.autorizador.trim(), autorizacion_fecha_respuesta: r.fecha || hoyLocalISO(),
      valuacion_fecha_respuesta: r.fecha || hoyLocalISO(), estado_valuacion: r.estado === 'autorizada' ? 'autorizada_total' : 'autorizada_parcial' });
  } else if(r.estado === 'rechazada'){
    Object.assign(cambios, { estado_valuacion:'rechazada', autorizacion_fecha_respuesta: hoyLocalISO() });
  }
  try{
    await api('PATCH', '/api/siniestros/' + r.id, cambios);
    toast(r.estado === 'autorizada' || r.estado === 'parcial' ? 'Registrada. Ahora está en "Arrancar".' : 'Respuesta registrada.', 'success');
    closeModal();
    if(r.estado === 'parcial') abrirFormNuevaReautorizacion(r.id); else render();
  }catch(e){}
}
async function robDecisionComplemento(id, decision){
  try{
    await api('PATCH', '/api/complementos/' + id, { decision });
    toast(decision === 'autorizado' ? 'Complemento autorizado.' : 'Complemento rechazado.', 'success');
    render();
  }catch(e){}
}

/* ===================== VISTA: INICIO ===================== */
// 4-dic-2026 (Pits Boca): Carolina hace lo que en Servicio Cristian hacen Orlando (revisar daños), Beto (patio) y Daniela
// (refacciones). En lugar del inicio de Roberto, su inicio le deja escoger cuál de esas pantallas ver, con botones arriba.
// El servidor de cada taller pone aquí quién tiene qué pantallas (server/marcaTaller.js); en Servicio Cristian es null.
const PANTALLAS_JEFE = null;
const PANTALLA_INFO = { revision:['🔍 Revisión', () => viewInicioOrlando()], patio:['🛠 Patio', () => viewInicioBeto()], refacciones:['📦 Refacciones', () => viewInicioDaniela()] };
async function viewInicioVarias(lista){
  if(!lista.includes(state.pantallaInicio)) state.pantallaInicio = lista[0];
  const botones = lista.map(k => `<button class="btn ${state.pantallaInicio === k ? '' : 'secondary'}" style="flex:1;" onclick="state.pantallaInicio='${k}';render();">${PANTALLA_INFO[k][0]}</button>`).join('');
  return `<div style="display:flex;gap:6px;margin-bottom:10px;">${botones}</div>` + await PANTALLA_INFO[state.pantallaInicio][1]();
}
async function viewInicio(){
  if(currentUser && currentUser.rol === 'tecnico') return viewInicioTecnico();
  const misPantallas = PANTALLAS_JEFE && currentUser && PANTALLAS_JEFE[currentUser.email];
  if(misPantallas && !state.resumenCompleto) return viewInicioVarias(misPantallas);
  if(currentUser && currentUser.rol === 'beto') return viewInicioBeto();
  if(currentUser && currentUser.rol === 'atencion_cliente') return viewInicioAlejandra();
  if(currentUser && currentUser.rol === 'operativo') return viewInicioDaniela();
  // 3-dic-2026: la supervisora del CDR (Daniela) conserva su inicio; el resumen completo lo abre con su botón.
  if(currentUser && currentUser.supervisa && !state.resumenCompleto) return viewInicioDaniela();
  if(currentUser && (currentUser.rol === 'orlando' || currentUser.rol === 'vanessa')) return viewInicioOrlando();
  if(currentUser && ['admin','jefe'].includes(currentUser.rol) && !state.resumenCompleto) return viewInicioRoberto();
  const r = await api('GET','/api/reportes/resumen');
  const verClientes = currentUser && ['atencion_cliente','admin','jefe'].includes(currentUser.rol);
  const verOrlandoVanessa = currentUser && ['orlando','vanessa','admin','jefe'].includes(currentUser.rol);
  const verBeto = currentUser && ['beto','admin','jefe'].includes(currentUser.rol);
  const verRoberto = currentUser && ['admin','jefe'].includes(currentUser.rol);
  // Punto 1 del documento de Orlando (2-sep-2026): la información de piezas/pedidos (refacciones) no debe
  // mostrarse en la pantalla principal de quien no la opera -- se acota a quien sí la usa (Daniela/refacciones).
  const verRefacciones = currentUser && ['operativo','admin','jefe'].includes(currentUser.rol);
  const colaBeto = verBeto ? await api('GET','/api/reportes/panorama-beto') : [];
  // 3-dic-2026: unidades detenidas con su motivo (lo único de las alertas de Roberto que no estaba en este resumen).
  const detenidasPan = verRoberto ? await api('GET','/api/detenidas', null, { silent:true }).then(x => (x && x.detenidas) || []).catch(() => []) : [];
  const LABEL_PROD = { programado:'Programado', mecanica:'Mecánica', en_laminado:'Hojalatería', preparacion:'Preparación', pintura:'Pintura', armado:'Armado', pulido:'Pulido', lavado:'Lavado', detenido:'Detenido', sin_iniciar:'Sin iniciar' };
  return `
  ${verRoberto ? `<button class="btn ghost small" onclick="state.resumenCompleto=false;render();">← Volver a mi inicio</button>` : ''}
  <h2>Resumen diario</h2>
  <p class="subtle">Vista de arranque: pedidos nuevos, piezas pendientes, incidencias y entregas atrasadas, en un solo lugar.</p>
  ${verRoberto ? `
  <div class="section">
    <h3>Panorama general</h3>
    <p class="subtle">Reactivación simplificada (autorizado 28-sep-2026): un solo lugar con lo esencial para supervisar sin tener que capturar nada -- reúne números que ya existen en las secciones de abajo.</p>
    <div class="grid-cards">
      <div class="card verde" onclick="goTo('produccion')"><div class="num">${r.betoListasParaIniciar}</div><div class="label">Vehículos en piso</div></div>
      <div class="card rojo" onclick="goTo('produccion')"><div class="num">${r.betoVencidas}</div><div class="label">Entregas vencidas</div></div>
      <div class="card ambar" onclick="goTo('produccion')"><div class="num">${r.betoPorVencer}</div><div class="label">Por vencer (1-2 días)</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('clientesPorInformar','Clientes pendientes de informar')"><div class="num">${r.clientesPorInformar}</div><div class="label">Clientes pendientes de informar</div></div>
      <div class="card ${r.unidadesPendientesCalidad>0?'ambar':'verde'}" onclick="goTo('calidad')"><div class="num">${r.unidadesPendientesCalidad}</div><div class="label">Unidades pendientes de calidad</div></div>
      <div class="card ${r.incidenciasAbiertas>0?'morado':'verde'}" style="${r.incidenciasAbiertas>0?'border-left:4px solid #7c3aed':''}" onclick="abrirDetalleTarjeta('incidenciasAbiertas','Incidencias abiertas')"><div class="num">${r.incidenciasAbiertas}</div><div class="label">Incidencias abiertas</div></div>
    </div>
    ${r.betoEnProcesoDesglose.length?`<p class="subtle" style="margin-top:8px;">Por etapa: ${r.betoEnProcesoDesglose.map(x=>`${LABEL_PROD[x.estado]||x.estado} (${x.n})`).join(' · ')}</p>`:''}
    ${(detenidasPan || []).length ? `<h4 style="margin:14px 0 4px;">⛔ Unidades detenidas (${detenidasPan.length})</h4>${detenidasPan.map(d => `<div style="padding:6px 0;border-top:1px solid var(--border);"><span class="link" onclick="goSiniestro(${d.id})"><b>${esc(d.vehiculo || d.numero)}</b></span> · ${esc(d.numero || '')}<div class="subtle">${esc(d.motivo_etiqueta || 'Sin motivo')}${d.nota ? ' — ' + esc(d.nota) : ''} · ${d.dias} día(s) · le toca a ${esc(d.quien || 'Beto')}</div></div>`).join('')}` : ''}
  </div>` : ''}
  ${verRefacciones && r.pendientesCompletar>0?`<div class="banner ambar">${r.pendientesCompletar} siniestro(s) están "Pendiente de completar" — les falta vehículo o placas. Complétalos desde su ficha.</div>`:''}
  ${verRefacciones?`<div class="grid-cards">
    <div class="card azul" onclick="abrirDetalleTarjeta('pedidosNuevos','Pedidos nuevos')"><div class="num">${r.pedidosNuevos}</div><div class="label">Pedidos nuevos</div></div>
    <div class="card rojo" onclick="abrirDetalleTarjeta('piezasVencidas','Piezas vencidas')"><div class="num">${r.piezasVencidas}</div><div class="label">Piezas vencidas</div></div>
    <div class="card ambar" onclick="abrirListaPedidosSinPiezas()"><div class="num">${r.pedidosSinPiezas}</div><div class="label">Pedidos sin piezas capturadas</div></div>
    <div class="card ambar" onclick="abrirDetalleTarjeta('piezasPorConfirmar','Piezas por confirmar')"><div class="num">${r.piezasPorConfirmar}</div><div class="label">Por confirmar</div></div>
    <div class="card azul" onclick="abrirDetalleTarjeta('recibidosParciales','Pedidos recibidos parciales')"><div class="num">${r.recibidosParciales}</div><div class="label">Recibidos parciales</div></div>
    <div class="card rojo" onclick="abrirDetalleTarjeta('piezasMalSurtidas','Piezas mal surtidas')"><div class="num">${r.piezasMalSurtidas}</div><div class="label">Mal surtidas</div></div>
    <div class="card ambar" onclick="abrirDetalleTarjeta('piezasEnDevolucion','Piezas en devolución')"><div class="num">${r.piezasEnDevolucion}</div><div class="label">En devolución</div></div>
    <div class="card morado" style="border-left:4px solid #7c3aed" onclick="abrirDetalleTarjeta('incidenciasAbiertas','Incidencias abiertas')"><div class="num">${r.incidenciasAbiertas}</div><div class="label">Incidencias abiertas</div></div>
    <div class="card verde" onclick="abrirDetalleTarjeta('cierresHoy','Piezas recibidas hoy')"><div class="num">${r.cierresHoy}</div><div class="label">Recibidas hoy</div></div>
    <div class="card ${r.discrepanciasAbiertas>0?'rojo':'verde'}" onclick="abrirDetalleTarjeta('discrepanciasAbiertas','Discrepancias con proveedor')"><div class="num">${r.discrepanciasAbiertas}</div><div class="label">Discrepancias con proveedor</div></div>
    <div class="card ${r.valesPendientesSinSurtir>0?'ambar':'verde'}" onclick="abrirDetalleTarjeta('valesPendientesSinSurtir','Vales pendientes de surtir')"><div class="num">${r.valesPendientesSinSurtir}</div><div class="label">Vales pendientes de surtir</div></div>
    <div class="card ${r.correosIncompletos>0?'rojo':'verde'}" onclick="abrirCorreosIncompletos()"><div class="num">${r.correosIncompletos}</div><div class="label">Correos incompletos por completar</div></div>
    <div class="card ${r.complementosReautorizacionVencidos>0?'rojo':'verde'}" onclick="abrirDetalleTarjeta('complementosReautorizacionVencidos','Reautorizaciones vencidas (24h)')"><div class="num">${r.complementosReautorizacionVencidos}</div><div class="label">Reautorizaciones vencidas (24h)</div></div>
  </div>`:''}
  ${verOrlandoVanessa ? `
  <div class="section">
    <h3>Revisión técnica y captura (Orlando + Vanessa)</h3>
    <p class="subtle">Panorama único que cubre revisión de daños y captura del expediente, para operar ambas partes sin cambiar de usuario.</p>
    <div class="grid-cards">
      <div class="card ambar" onclick="goTo('ov-pendientes-revision')"><div class="num">${r.ovPendientesRevision}</div><div class="label">Pendientes de revisión</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('ovEnRevision','En revisión')"><div class="num">${r.ovEnRevision}</div><div class="label">En revisión</div></div>
      <div class="card rojo" onclick="abrirDetalleTarjeta('ovEsperandoDesarme','Esperando apoyo/desarme')"><div class="num">${r.ovEsperandoDesarme}</div><div class="label">Esperando apoyo/desarme</div></div>
      <div class="card morado" style="border-left:4px solid #7c3aed" onclick="abrirDetalleTarjeta('ovComplementosPendientes','Complementos pendientes')"><div class="num">${r.ovComplementosPendientes}</div><div class="label">Complementos pendientes</div></div>
      <div class="card ambar" onclick="abrirDetalleTarjeta('ovBorradoresPorCapturar','Borradores por capturar a Excel')"><div class="num">${r.ovBorradoresPorCapturar}</div><div class="label">Borradores por capturar a Excel</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('ovFotosPorCompletar','Fotos/carpetas por completar')"><div class="num">${r.ovFotosPorCompletar}</div><div class="label">Fotos/carpetas por completar</div></div>
      <div class="card verde" onclick="abrirDetalleTarjeta('ovListosParaEnviar','Listos para enviar al propietario')"><div class="num">${r.ovListosParaEnviar}</div><div class="label">Listos para enviar al propietario</div></div>
    </div>
  </div>` : ''}
  ${verRoberto ? `
  <div class="section">
    <h3>Valuación y autorización (Roberto)</h3>
    <p class="subtle">Lo que hoy se maneja por correo y Excel (captura a evaluación, complementos, avisos al equipo), en un solo lugar.</p>
    <div class="grid-cards">
      <div class="card azul" onclick="goTo('valuacion')"><div class="num">${r.rbListosParaValuar}</div><div class="label">Listos para valuar</div></div>
      <div class="card azul" onclick="goTo('valuacion')"><div class="num">${r.rbEnEsperaEvaluacion}</div><div class="label">En espera de evaluación</div></div>
      <div class="card ${r.rbComplementosAbiertos>0?'ambar':'verde'}" onclick="goTo('valuacion')"><div class="num">${r.rbComplementosAbiertos}</div><div class="label">Complementos abiertos</div></div>
      <div class="card ${r.rbFaltaAvisoProveedores>0?'ambar':'verde'}" onclick="goTo('valuacion')"><div class="num">${r.rbFaltaAvisoProveedores}</div><div class="label">Autorizados, falta avisar proveedores</div></div>
      <div class="card ${r.rbListosExpedienteCompleto>0?'verde':'gris'}" onclick="goTo('valuacion')"><div class="num">${r.rbListosExpedienteCompleto}</div><div class="label">Listos para enviar expediente completo</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('rbTiempoPromedioValuarDias','Tiempo en valuar — detalle por expediente')"><div class="num">${r.rbTiempoPromedioValuarDias!=null?r.rbTiempoPromedioValuarDias+'d':'—'}</div><div class="label">Tiempo promedio en valuar</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('rbTiempoPromedioComplementoOrlandoDias','Tiempo de Orlando en complementos — detalle')"><div class="num">${r.rbTiempoPromedioComplementoOrlandoDias!=null?r.rbTiempoPromedioComplementoOrlandoDias+'d':'—'}</div><div class="label">Tiempo promedio de Orlando en complementos</div></div>
    </div>
  </div>` : ''}
  ${verBeto ? `
  <div class="section">
    <h3>Panorama de patio (Beto)</h3>
    <div class="grid-cards">
      <div class="card ${r.betoReingresosSinRecibir>0?'rojo':'verde'}" onclick="goTo('produccion')"><div class="num">${r.betoReingresosSinRecibir}</div><div class="label">Reingresos sin recibir</div></div>
      <div class="card ambar" onclick="goTo('produccion')"><div class="num">${r.betoPorVencer}</div><div class="label">Por vencer (1-2 días)</div></div>
      <div class="card verde" onclick="goTo('produccion')"><div class="num">${r.betoListasParaIniciar}</div><div class="label">Listas para iniciar (piso)</div></div>
      <div class="card azul" onclick="goTo('produccion')"><div class="num">${r.betoOtRapidasSinAsignar}</div><div class="label">OT rápidas sin asignar</div></div>
      <div class="card rojo" onclick="goTo('produccion')"><div class="num">${r.betoVencidas}</div><div class="label">Vencidas</div></div>
    </div>
    ${r.betoEnProcesoDesglose.length?`<p class="subtle" style="margin-top:8px;">En proceso: ${r.betoEnProcesoDesglose.map(x=>`${LABEL_PROD[x.estado]||x.estado} (${x.n})`).join(' · ')}</p>`:''}
    <h4 style="margin-top:14px;">Orden sugerido de trabajo</h4>
    <p class="subtle">Calculado solo con lo que ya está en el sistema (fecha promesa, OT, refacciones) — no necesitas capturar nada extra.</p>
    ${colaBeto.length===0?'<div class="empty">Sin unidades autorizadas pendientes de producción.</div>':`
    <table><thead><tr><th>#</th><th>Siniestro</th><th>Vehículo</th><th>Situación</th><th>OT</th><th>F. promesa</th><th>Antigüedad</th><th>Motivo</th></tr></thead><tbody>
    ${colaBeto.slice(0,20).map((x,i)=>`<tr>
      <td><span class="badge ${x.prioridad===1?'rojo':x.prioridad===2?'ambar':(x.prioridad===3||x.prioridad===3.5)?'azul':'gris'}">${x.prioridad}</span></td>
      <td><span class="link" onclick="goSiniestro(${x.id})">${esc(x.numero)}</span></td>
      <td>${esc(x.vehiculo||'—')} ${esc(x.placas?('· '+x.placas):'')}</td>
      <td>${x.reingreso_citado?'<span class="badge ambar">Reingreso citado</span>':x.situacion==='en_piso'?'<span class="badge verde">En piso</span>':'<span class="badge gris">En proceso</span>'}</td>
      <td>${x.ot_archivo_id?`<a class="link" href="/api/archivos/${x.ot_archivo_id}/descargar?ver=1" target="_blank">📄 ${esc(x.ot_numero||'Ver OT')}</a> <button class="btn small secondary" title="Compartir por WhatsApp" onclick="FotosSC.compartirOt(${x.ot_archivo_id}, '${esc(x.numero)}')">📤</button>`:esc(x.ot_numero||'—')}</td>
      <td>${esc(x.fecha_entrega_prevista||'—')} ${x.entrega_compromiso_gnp?'<span class="badge rojo">GNP</span>':''}</td>
      <td class="subtle">${x.dias_en_taller!=null?x.dias_en_taller+' día(s)':'—'}</td>
      <td class="subtle">${esc(x.motivo)}</td>
    </tr>`).join('')}
    </tbody></table>`}
  </div>` : ''}
  ${verClientes ? `
  <div class="section">
    <h3>Atención a clientes</h3>
    <p class="subtle">Seguimiento del lado del cliente (módulo de Alejandra), aparte de las refacciones.</p>
    <div class="grid-cards">
      <div class="card azul" onclick="abrirDetalleTarjeta('citasHoy','Citas del día')"><div class="num">${r.citasHoy}</div><div class="label">Citas del día</div></div>
      <div class="card verde" onclick="abrirDetalleTarjeta('entregasProgramadas','Entregas programadas')"><div class="num">${r.entregasProgramadas}</div><div class="label">Entregas programadas</div></div>
      <div class="card ambar" onclick="abrirDetalleTarjeta('porAvisarAutorizacion','Por avisar autorización')"><div class="num">${r.porAvisarAutorizacion}</div><div class="label">Por avisar autorización</div></div>
      <div class="card ambar" onclick="abrirDetalleTarjeta('refaccionesPorAvisar','Refacciones por avisar')"><div class="num">${r.refaccionesPorAvisar}</div><div class="label">Refacciones por avisar</div></div>
      <div class="card ${r.expedientesSinActualizar>0?'rojo':'verde'}" onclick="abrirDetalleTarjeta('expedientesSinActualizar','Sin respuesta reciente (+3 días)')"><div class="num">${r.expedientesSinActualizar}</div><div class="label">Sin respuesta reciente (+3 días)</div></div>
      <div class="card ambar" onclick="abrirDetalleTarjeta('tareasPendientes','Tareas pendientes')"><div class="num">${r.tareasPendientes}</div><div class="label">Tareas pendientes</div></div>
      <div class="card ${r.tareasVencidas>0?'rojo':'verde'}" onclick="abrirDetalleTarjeta('tareasVencidas','Tareas vencidas')"><div class="num">${r.tareasVencidas}</div><div class="label">Tareas vencidas</div></div>
      <div class="card azul" onclick="abrirDetalleTarjeta('hitosListosSinEnviar','Hitos listos, sin avisar al cliente')"><div class="num">${r.hitosListosSinEnviar}</div><div class="label">Hitos listos, sin avisar al cliente</div></div>
      <div class="card morado" style="border-left:4px solid #7c3aed" onclick="abrirDetalleTarjeta('mensajesIaPendientes','Mensajes de IA por revisar')"><div class="num">${r.mensajesIaPendientes}</div><div class="label">Mensajes de IA por revisar</div></div>
    </div>
  </div>` : ''}
  <div class="section">
    <h3>Indicadores por aseguradora</h3>
    ${r.porAseguradora.length===0?'<div class="empty">Sin datos.</div>':`
    <table><thead><tr><th>Aseguradora</th><th>Pedidos abiertos</th></tr></thead><tbody>
    ${r.porAseguradora.map(x=>`<tr><td>${esc(x.aseguradora)}</td><td>${x.abiertos}</td></tr>`).join('')}
    </tbody></table>`}
  </div>`;
}

/* ===================== Hallazgo A-04: indicadores que abren exactamente lo que cuentan ===================== */
// Hallazgo M-04: acceso directo desde Inicio a la cola de correos incompletos, ya filtrada.
function abrirCorreosIncompletos(){
  state.filtrosCorreos = { incompleto:'1', page:1 };
  goTo('correos');
}
// Roberto (28-ago-2026): "quiero que se haga con todos, no solo con pendientes de revisión" -- un solo
// renderer genérico para cualquier tarjeta del resumen diario, usando la ruta genérica del backend
// (/api/reportes/detalle/:clave), que siempre regresa filas {id, numero, detalle} de un siniestro.
async function abrirDetalleTarjeta(clave, titulo){
  const filas = await api('GET','/api/reportes/detalle/'+clave).catch(()=>[]);
  showModal(`
    <h3>${esc(titulo)} (${filas.length})</h3>
    ${filas.length===0?'<div class="empty">Ninguno.</div>':`
    <table><thead><tr><th>Siniestro</th><th>Detalle</th></tr></thead><tbody>
    ${filas.map(f=>`<tr>
      <td><span class="link" onclick="closeModal();goSiniestro(${f.id})">${esc(f.numero)}</span></td>
      <td>${esc(f.detalle||'—')}</td>
    </tr>`).join('')}
    </tbody></table>`}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `, true);
}
async function abrirListaPedidosSinPiezas(){
  const filas = await api('GET','/api/reportes/pedidos-sin-piezas');
  showModal(`
    <h3>Pedidos sin ninguna pieza capturada (${filas.length})</h3>
    ${filas.length===0?'<div class="empty">Ninguno.</div>':`
    <table><thead><tr><th>Siniestro</th><th>Pedido</th></tr></thead><tbody>
    ${filas.map(f=>`<tr><td><span class="link" onclick="closeModal();goSiniestro(${f.siniestro_id})">${esc(f.siniestro_numero)}</span></td><td>${esc(f.pedido_numero)}</td></tr>`).join('')}
    </tbody></table>`}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `, true);
}

/* ===================== VISTA: PENDIENTES DE REVISIÓN (Orlando/Vanessa) ===================== */
// Punto 2 del documento de Orlando (2-sep-2026): pantalla propia por columnas, ya no popup, con las
// columnas que pidió (siniestro, detalle del vehículo, placa, fecha de pase a expediente) y la etiqueta
// de "Complemento piezas" (punto 5) cuando el expediente ya venía de revisión y regresa con un complemento.
async function viewOvPendientesRevision(){
  const filas = await api('GET','/api/reportes/pendientes-revision');
  return `
  <h2>Pendientes de revisión</h2>
  <p class="subtle">Expedientes con la información de admisión ya cargada por Alejandra, disponibles para revisar, y que siguen pendientes por parte de Orlando y/o Vanessa antes de enviarse a Roberto a valuación.</p>
  ${filas.length===0?'<div class="empty">Ninguno pendiente por ahora.</div>':`
  <table><thead><tr><th>Siniestro</th><th>Detalle</th><th>Placa</th><th>Fecha de pase a expediente</th><th></th></tr></thead><tbody>
  ${filas.map(f=>`<tr>
    <td>${esc(f.numero)}</td>
    <td>${esc(f.vehiculo||'Sin vehículo')} ${f.anio_modelo?('· '+esc(f.anio_modelo)):''} ${f.tiene_complemento_pendiente?'<span class="badge morado">Complemento piezas</span>':''}</td>
    <td>${esc(f.placas||'—')}</td>
    <td>${esc(f.fecha_hora_disponible_revision||'—')}</td>
    <td><button class="btn small secondary" onclick="goSiniestro(${f.id})">Ver expediente</button></td>
  </tr>`).join('')}
  </tbody></table>`}`;
}

/* ===================== VISTA: KANBAN ===================== */
const KANBAN_COLS = ['Nuevo','Por revisar','Esperando proveedor','En tránsito','Entrega vencida','Recibido parcial','Recibido completo','Con incidencia','Cancelado','Cerrado'];
async function viewKanban(){
  const pedidos = await api('GET','/api/reportes/kanban');
  let html = `<h2>Tablero Kanban</h2><p class="subtle">Todos los estatus tienen columna propia — ningún pedido desaparece (corrección F-03). Haz clic en una tarjeta para abrir el siniestro.</p><div class="kanban">`;
  KANBAN_COLS.forEach(col=>{
    const items = pedidos.filter(p=>p.estatus_operativo===col);
    html += `<div class="kcol"><h4>${esc(col)} <span class="badge gris">${items.length}</span></h4>`;
    items.forEach(p=>{
      html += `<div class="kcard" onclick="goSiniestro(${p.siniestro_id})">
        <div class="sin">${esc(p.siniestro_numero)} <span class="ase">${esc(p.aseguradora)}</span></div>
        <div class="subtle">Pedido ${esc(p.numero)} · ${esc(p.vehiculo||'')}</div>
        <div class="subtle">Prov.: ${esc(p.proveedores.join(', ')||'—')}</div>
        <div class="subtle" style="font-size:11px;">Pedido creado: ${esc(p.fecha_creacion||'—')}</div>
        <div class="row">
          <span class="badge ${p.vencidas>0?'rojo':'azul'}">${p.pendientes} pend.</span>
          ${p.incidenciasAbiertas>0?`<span class="badge morado">${p.incidenciasAbiertas} inc.</span>`:`<span class="subtle">${esc(p.fecha_prevista||'')}</span>`}
        </div>
      </div>`;
    });
    html += `</div>`;
  });
  html += `</div>`;
  return html;
}

/* ===================== VISTA: CORREOS PENDIENTES DE APROBACION (requerimiento de Daniela) ===================== */
async function viewCorreos(){
  const f = state.filtrosCorreos || (state.filtrosCorreos = { page:1 });
  const params = new URLSearchParams();
  if(f.aseguradora) params.set('aseguradora', f.aseguradora);
  if(f.proveedor_id) params.set('proveedor_id', f.proveedor_id);
  if(f.incompleto) params.set('incompleto', f.incompleto);
  if(f.orden) params.set('orden', f.orden);
  if(f.disparador) params.set('disparador', f.disparador);
  if(f.desde) params.set('desde', f.desde);
  if(f.hasta) params.set('hasta', f.hasta);
  if(f.q) params.set('q', f.q);
  params.set('page', f.page||1);
  params.set('pageSize', 25);
  const [r, proveedores, estadoGmail] = await Promise.all([
    api('GET','/api/comunicaciones/pendientes?'+params.toString()),
    api('GET','/api/proveedores'),
    api('GET','/api/comunicaciones/estado-gmail', null, { silent:true }).catch(()=>({ configurado:false }))
  ]);
  const pendientes = r.filas;
  const totalPaginas = Math.max(1, Math.ceil(r.total / r.pageSize));
  const LABEL_DISPARADOR = { pedido_nuevo:'Pedido nuevo', vencimiento_dia1:'Vencimiento (día 1)', seguimiento_2dias:'Seguimiento (2 días hábiles)', manual:'Manual' };
  // Hallazgo C-03 (parcial, sin credenciales reales): estado de conexión visible de entrada, para no
  // enterarse hasta que un envío individual rebota con 503.
  let html = `<h2>Correos pendientes de aprobación (${r.total})</h2>
  <p class="subtle">${estadoGmail.configurado?'<span class="badge verde">Gmail conectado</span> el envío automático está disponible.':'<span class="badge gris">Gmail no configurado</span> el envío automático todavía no está disponible — aprueba y copia/pega el correo manualmente como siempre.'}</p>
  <p class="subtle">El sistema los prepara solo (pedido nuevo, primer día de vencimiento, seguimiento a 2 días hábiles). Nada se envía sin que lo apruebes aquí.</p>
  <div class="filters no-print">
    <select onchange="state.filtrosCorreos.aseguradora=this.value;state.filtrosCorreos.page=1;render()">
      <option value="">Todas las aseguradoras</option>
      ${ASEGURADORAS.map(a=>`<option value="${a}" ${f.aseguradora===a?'selected':''}>${a}</option>`).join('')}
    </select>
    <select onchange="state.filtrosCorreos.proveedor_id=this.value;state.filtrosCorreos.page=1;render()">
      <option value="">Todos los proveedores</option>
      ${proveedores.map(pv=>`<option value="${pv.id}" ${String(f.proveedor_id)===String(pv.id)?'selected':''}>${esc(pv.razon_social)}</option>`).join('')}
    </select>
    <select onchange="state.filtrosCorreos.incompleto=this.value;state.filtrosCorreos.page=1;render()">
      <option value="">Completos e incompletos</option>
      <option value="1" ${f.incompleto==='1'?'selected':''}>Solo incompletos</option>
      <option value="0" ${f.incompleto==='0'?'selected':''}>Solo completos</option>
    </select>
    <select onchange="state.filtrosCorreos.orden=this.value;state.filtrosCorreos.page=1;render()">
      <option value="">Más reciente primero</option>
      <option value="antiguo" ${f.orden==='antiguo'?'selected':''}>Más antiguo primero</option>
    </select>
    <select onchange="state.filtrosCorreos.disparador=this.value;state.filtrosCorreos.page=1;render()" title="Punto 5 (reporte Daniela 31-ago-2026)">
      <option value="">Todos los motivos</option>
      ${Object.entries(LABEL_DISPARADOR).map(([k,label])=>`<option value="${k}" ${f.disparador===k?'selected':''}>${label}</option>`).join('')}
    </select>
    <input type="date" title="Fecha de envío desde" value="${esc(f.desde||'')}" onchange="state.filtrosCorreos.desde=this.value;state.filtrosCorreos.page=1;render()">
    <input type="date" title="Fecha de envío hasta" value="${esc(f.hasta||'')}" onchange="state.filtrosCorreos.hasta=this.value;state.filtrosCorreos.page=1;render()">
    <input placeholder="Buscar por siniestro, pedido o asunto" value="${esc(f.q||'')}" oninput="state.filtrosCorreos.q=this.value" onkeydown="if(event.key==='Enter'){state.filtrosCorreos.page=1;render();}" style="min-width:200px">
    <button class="btn small" onclick="state.filtrosCorreos.page=1;render()">Buscar</button>
    <button class="btn secondary small" onclick="state.filtrosCorreos={page:1};render()">Limpiar filtros</button>
  </div>`;
  if(pendientes.length===0){ html += '<div class="empty">No hay correos pendientes de aprobación con estos filtros.</div>'; return html; }
  html += `<table><thead><tr><th>Motivo</th><th>Siniestro</th><th>Pedido</th><th>Aseguradora</th><th>Asunto</th><th></th></tr></thead><tbody>
  ${pendientes.map(c=>`<tr>
    <td><span class="badge ambar">${esc(LABEL_DISPARADOR[c.disparador]||c.disparador)}</span>${c.incompleto?' <span class="badge rojo" title="Falta un proveedor con correo válido asignado a las piezas pendientes; complétalo a mano antes de aprobar">Incompleto</span>':''}</td>
    <td><a class="link" onclick="goSiniestro(${c.siniestro_id})">${esc(c.siniestro_numero)}</a></td>
    <td>${esc(c.pedido_numero)}</td>
    <td>${esc(c.aseguradora)}</td>
    <td>${esc(c.asunto)}</td>
    <td><button class="btn small" onclick="abrirRevisarCorreo(${c.id})">Revisar</button></td>
  </tr>`).join('')}
  </tbody></table>
  <div class="paginacion no-print">
    <button class="btn small secondary" ${f.page<=1?'disabled':''} onclick="state.filtrosCorreos.page=${(f.page||1)-1};render()">« Anterior</button>
    <span class="subtle">Página ${f.page||1} de ${totalPaginas}</span>
    <button class="btn small secondary" ${(f.page||1)>=totalPaginas?'disabled':''} onclick="state.filtrosCorreos.page=${(f.page||1)+1};render()">Siguiente »</button>
  </div>`;
  return html;
}
async function abrirRevisarCorreo(id){
  let c;
  try{ c = await api('GET','/api/comunicaciones/'+id, null, { silent:true }); }catch(e){}
  if(!c || c.estado !== 'pendiente_aprobacion'){ toast('Este correo ya no está pendiente (alguien más lo revisó).', 'warn'); render(); return; }
  showModal(`
    <h3>Revisar correo — ${esc(c.siniestro_numero)} / Pedido ${esc(c.pedido_numero)}</h3>
    <p class="subtle">Ajusta lo que haga falta antes de aprobar. Sigue en modo borrador: no se envía nada de verdad.</p>
    ${c.incompleto?'<p class="subtle" style="color:#b91c1c;">Este borrador quedo incompleto: ninguna pieza pendiente tiene un proveedor con correo valido asignado (o hay varios proveedores distintos). Agrega el destinatario a mano antes de aprobar.</p>':''}
    <div class="field"><label>Destinatario</label><input id="fcor_dest" value="${esc(c.destinatarios||'')}" placeholder="Escribe aquí el correo del proveedor"></div>
    <div class="field"><label>Copia</label><textarea id="fcor_copia">${esc(c.copia||'')}</textarea></div>
    <div class="field"><label>Asunto</label><input id="fcor_asunto" value="${esc(c.asunto||'')}"></div>
    <div class="field"><label>Cuerpo</label><textarea id="fcor_cuerpo" style="min-height:160px;">${esc(c.cuerpo||'')}</textarea></div>
    <div class="modal-actions">
      <button class="btn secondary" onclick="closeModal()">Cerrar</button>
      <button class="btn danger" onclick="descartarCorreoPendiente(${c.id})">Descartar</button>
      <button class="btn secondary" onclick="aprobarCorreoPendiente(${c.id})">Solo aprobar (lo envío yo)</button>
      <button class="btn" onclick="aprobarYEnviarCorreoPendiente(${c.id})">Aprobar y enviar por Gmail</button>
    </div>
  `, true);
}
async function aprobarCorreoPendiente(id){
  const destinatarios = document.getElementById('fcor_dest').value.trim();
  if(!destinatarios){ toast('Falta el destinatario.', 'error'); return; }
  try{
    await api('PATCH', `/api/comunicaciones/${id}/aprobar`, {
      destinatarios, copia: document.getElementById('fcor_copia').value,
      asunto: document.getElementById('fcor_asunto').value, cuerpo: document.getElementById('fcor_cuerpo').value
    });
    toast('Correo aprobado (sigue en modo borrador/sandbox).', 'success');
    closeModal(); render();
  }catch(e){}
}
async function aprobarYEnviarCorreoPendiente(id){
  const destinatarios = document.getElementById('fcor_dest').value.trim();
  if(!destinatarios){ toast('Falta el destinatario.', 'error'); return; }
  try{
    await api('PATCH', `/api/comunicaciones/${id}/aprobar`, {
      destinatarios, copia: document.getElementById('fcor_copia').value,
      asunto: document.getElementById('fcor_asunto').value, cuerpo: document.getElementById('fcor_cuerpo').value
    });
  }catch(e){ return; }
  try{
    await api('POST', `/api/comunicaciones/${id}/enviar`, {}, { silent:true });
    toast('Correo aprobado y enviado por Gmail.', 'success');
  }catch(e){
    // Hallazgo C-03: distingue "ya se había enviado" (reintento/doble clic, nunca se duplica) de
    // "Gmail no está configurado todavía" (Roberto no ha entregado GMAIL_USER/GMAIL_APP_PASSWORD).
    if(e.status === 409){
      toast('Este correo ya se había enviado por Gmail — no se vuelve a mandar.', 'warn');
    }else{
      toast('Correo aprobado. El envío automático por Gmail no está configurado todavía — cópialo y envíalo tú.', 'warn');
    }
  }
  closeModal(); render();
}
async function descartarCorreoPendiente(id){
  const ok = await confirmDialog('¿Descartar este correo preparado automáticamente? No se enviará ni se volverá a preparar para este mismo caso.', { textoOk:'Sí, descartar', peligro:true });
  if(!ok) return;
  await api('PATCH', `/api/comunicaciones/${id}/descartar`, {});
  toast('Correo descartado.', 'success');
  closeModal(); render();
}

/* ===================== VISTA: CARGA MASIVA (rediseño item 3/4/6 del triage) ===================== */
let cargaMasivaValidada = null;
async function viewCargaMasiva(){
  cargaMasivaValidada = null;
  const lotes = await api('GET','/api/carga-masiva/lotes');
  // Punto 2 (reporte Daniela 31-ago-2026): no había, a simple vista, una fecha de "última sincronización"
  // -- existía la tabla de lotes recientes pero había que interpretarla. Se agrega un aviso explícito arriba
  // con la fecha/usuario del último lote confirmado y su resumen de nuevos vs. actualizados.
  const ultimoConfirmado = lotes.find(l=>l.estado!=='revertida');
  let resumenUltimo = null;
  if(ultimoConfirmado){ try{ resumenUltimo = JSON.parse(ultimoConfirmado.resumen||'{}'); }catch(e){ resumenUltimo = {}; } }
  return `
  <h2>Carga masiva</h2>
  ${ultimoConfirmado
    ? `<p class="subtle"><span class="badge azul">Última sincronización: ${esc(ultimoConfirmado.creado_en)}</span> por ${esc(ultimoConfirmado.usuario_nombre||'—')} — ${resumenUltimo.pedidosCreados||0} pedido(s) nuevo(s), ${resumenUltimo.pedidosActualizados||0} actualizado(s), ${resumenUltimo.piezasCreadas||0} pieza(s) nueva(s).</p>`
    : `<p class="subtle"><span class="badge gris">Todavía no hay ninguna carga masiva registrada.</span></p>`}
  <p class="subtle">Pega el contenido CSV (con encabezado) para incorporar o actualizar expedientes, pedidos, piezas y proveedores. Cada fila puede traer una pieza; varias filas con el mismo numero_pedido se agrupan en un solo pedido. Primero se valida, después confirmas antes de registrar.</p>
  <p class="subtle">Columnas esperadas: numero_siniestro, aseguradora, vehiculo, placas, vin, fecha_ingreso, responsable, numero_pedido, fecha_creacion_pedido, fecha_prevista, estatus_inpart, estatus_operativo, numero_parte, descripcion_pieza, tipo_pieza, cantidad, precio, estatus_inpart_pieza, fecha_prometida_pieza, proveedor, contacto_proveedor, telefono_proveedor, correo_proveedor</p>
  <div class="field"><textarea id="fcm_csv" style="min-height:180px;font-family:monospace;" placeholder="numero_siniestro,aseguradora,...,fecha_prevista,..."></textarea></div>
  <div class="modal-actions" style="justify-content:flex-start;">
    <button class="btn" onclick="validarCargaMasiva()">Validar</button>
    <input type="file" id="fcm_archivo" accept=".csv,.txt" style="display:none" onchange="cargarArchivoCsv(event)">
    <button class="btn secondary" onclick="document.getElementById('fcm_archivo').click()">Cargar desde archivo…</button>
  </div>
  <div id="cargaMasivaResultado" style="margin-top:16px;"></div>
  <div class="section" style="margin-top:20px;">
    <h3>Lotes recientes</h3>
    ${lotes.length===0?'<div class="empty">Sin cargas registradas todavía.</div>':`
    <table><thead><tr><th>Fecha</th><th>Usuario</th><th>Estado</th><th>Resumen</th><th></th></tr></thead><tbody>
    ${lotes.map(l=>{ let r={}; try{ r=JSON.parse(l.resumen||'{}'); }catch(e){}
      return `<tr>
      <td>${fmtFechaHora(l.creado_en)}</td><td>${esc(l.usuario_nombre||'—')}</td>
      <td><span class="badge ${l.estado==='revertida'?'rojo':'verde'}">${l.estado==='revertida'?'Revertida':'Confirmada'}</span></td>
      <td class="subtle">${r.pedidosCreados||0} pedidos nuevos, ${r.pedidosActualizados||0} actualizados, ${r.piezasCreadas||0} piezas nuevas</td>
      <td>${l.estado!=='revertida'?`<button class="btn small danger" onclick="revertirLoteCargaMasiva(${l.id})">Revertir</button>`:''}</td>
    </tr>`; }).join('')}
    </tbody></table>`}
  </div>`;
}
function cargarArchivoCsv(ev){
  const file = ev.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ()=>{ document.getElementById('fcm_csv').value = reader.result; };
  reader.readAsText(file, 'utf-8');
}
async function validarCargaMasiva(){
  const csv = document.getElementById('fcm_csv').value;
  if(!csv || !csv.trim()){ toast('Pega o carga un archivo CSV primero.', 'error'); return; }
  try{
    const r = await api('POST','/api/carga-masiva/validar', { csv });
    cargaMasivaValidada = r;
    const validos = r.pedidos.filter(p=>p.errores.length===0);
    const conError = r.pedidos.filter(p=>p.errores.length>0);
    const conAdvertencia = r.pedidos.filter(p=>p.errores.length===0 && p.advertencias.length>0);
    const cont = document.getElementById('cargaMasivaResultado');
    cont.innerHTML = `
    <div class="grid-cards">
      <div class="card verde"><div class="num">${validos.length}</div><div class="label">Pedidos listos</div></div>
      <div class="card rojo"><div class="num">${conError.length}</div><div class="label">Pedidos con error</div></div>
      <div class="card ambar"><div class="num">${conAdvertencia.length}</div><div class="label">Con advertencia (revisar)</div></div>
      <div class="card azul"><div class="num">${r.resumen.piezasTotal}</div><div class="label">Piezas detectadas</div></div>
    </div>
    ${conError.length>0?`<h3>Pedidos con error (no se registrarán)</h3><table><thead><tr><th>Línea</th><th>Siniestro</th><th>Pedido</th><th>Motivo</th></tr></thead><tbody>
      ${conError.map(p=>`<tr><td>${p.fila}</td><td>${esc(p.dato.numero_siniestro)}</td><td>${esc(p.dato.numero_pedido)}</td><td>${esc(p.errores.join(' '))}</td></tr>`).join('')}
      </tbody></table>`:''}
    ${conAdvertencia.length>0?`<h3 style="margin-top:14px;">Advertencias (sí se registrarán, pero revisa)</h3><table><thead><tr><th>Pedido</th><th>Advertencia</th></tr></thead><tbody>
      ${conAdvertencia.map(p=>`<tr><td>${esc(p.dato.numero_pedido)}</td><td>${esc(p.advertencias.join(' '))}</td></tr>`).join('')}
      </tbody></table>`:''}
    ${validos.length>0?`<h3 style="margin-top:14px;">Listos para registrar</h3><table><thead><tr><th>Siniestro</th><th>Pedido</th><th>Aseguradora</th><th>Fecha promesa</th><th>Piezas</th><th>Acción</th></tr></thead><tbody>
      ${validos.map(p=>`<tr><td>${esc(p.dato.numero_siniestro)}</td><td>${esc(p.dato.numero_pedido)}</td><td>${esc(p.dato.aseguradora)}</td><td>${esc(p.dato.fecha_prevista)}</td><td>${p.piezas.length}</td><td>${p.accion==='crear'?'<span class="badge verde">Nuevo</span>':'<span class="badge azul">Actualizar</span>'}</td></tr>`).join('')}
      </tbody></table>
      <div class="modal-actions" style="justify-content:flex-start;margin-top:10px;"><button class="btn" onclick="confirmarCargaMasiva()">Confirmar y registrar ${validos.length} pedido(s)</button></div>`:''}`;
  }catch(e){}
}
async function confirmarCargaMasiva(){
  if(!cargaMasivaValidada) return;
  const validos = cargaMasivaValidada.pedidos.filter(p=>p.errores.length===0);
  if(validos.length===0) return;
  const ok = await confirmDialog(`¿Registrar ${validos.length} pedido(s) válidos? Los que tienen error no se tocan.`, { textoOk:'Sí, registrar' });
  if(!ok) return;
  try{
    const r = await api('POST','/api/carga-masiva/confirmar', { pedidos: validos });
    toast(`Carga completa: ${r.siniestrosCreados} siniestro(s) nuevo(s), ${r.pedidosCreados} pedido(s) nuevos, ${r.pedidosActualizados} actualizados, ${r.piezasCreadas} pieza(s) nueva(s).`, 'success');
    cargaMasivaValidada = null;
    document.getElementById('fcm_csv').value = '';
    let extra = '';
    if(r.conflictos_detalle && r.conflictos_detalle.length){
      extra += `<div class="banner ambar">${r.conflictos_detalle.length} conflicto(s): datos ya capturados distintos a los del archivo, no se sobrescribieron. <br>${r.conflictos_detalle.map(c=>`Siniestro ${esc(c.numero)}, campo ${esc(c.campo)}: ya tenía "${esc(c.valorActual)}", el archivo traía "${esc(c.valorNuevo)}".`).join('<br>')}</div>`;
    }
    if(r.omitidos && r.omitidos.length) extra += `<p class="subtle">${r.omitidos.length} pedido(s) se omitieron por datos incompletos.</p>`;
    document.getElementById('cargaMasivaResultado').innerHTML = extra;
    render();
  }catch(e){}
}
async function revertirLoteCargaMasiva(loteId){
  const ok = await confirmDialog('¿Revertir este lote? Los pedidos y piezas que creó quedarán cancelados (no se borra nada, queda todo en el historial).', { textoOk:'Sí, revertir' });
  if(!ok) return;
  try{
    const r = await api('POST', `/api/carga-masiva/${loteId}/revertir`, {});
    toast(`Lote revertido: ${r.pedidosCancelados} pedido(s) y ${r.piezasCanceladas} pieza(s) cancelados.`, 'success');
    render();
  }catch(e){}
}

/* ===================== VISTA: INCIDENCIAS (bandeja dedicada) ===================== */
/* ===================== Puntos 5-8 PORTAL SC (Orlando, 8-sep-2026): tablero de Autosurtidos (Daniela) ==== */
async function viewAutosurtidos(){
  // Candidatos: expedientes de autosurtido ya enviados y no archivados. La visibilidad final (punto 6:
  // "para que el expediente sea visible... deberá contar con todos los campos debidamente requisitados")
  // se filtra en el cliente comparando cada candidato contra su propia tabla de piezas -- no hay un solo
  // query de servidor para "todas las piezas de todos los siniestros" en este módulo, así que se resuelve
  // aquí, expediente por expediente.
  // La ruta GET /api/siniestros solo filtra por aseguradora/q/archivado -- tipo_reparacion y
  // enviado_propietario se filtran aquí, del lado del cliente, para no tocar esa ruta compartida por
  // el resto del sistema.
  const todos = await api('GET','/api/siniestros');
  const candidatos = todos.filter(s=>s.tipo_reparacion==='AUTO_SURTIDO' && s.enviado_propietario===1);
  const listos = [];
  for(const s of candidatos){
    const piezas = await api('GET','/api/autosurtido-piezas?siniestro_id='+s.id);
    if(piezas.length > 0 && piezas.every(p=>p.requisitada)) listos.push({ s, piezas });
  }
  return `
  <h2>Autosurtidos</h2>
  <p class="subtle">Expedientes de auto surtido enviados con todas sus piezas requisitadas (pieza, costo, tiempo de entrega y proveedor completos) -- listos para que Daniela cotice.</p>
  ${listos.length===0?'<div class="empty">Sin expedientes listos para cotizar todavía.</div>':`
  <table><thead><tr><th>Siniestro</th><th>Piezas</th><th>Cotización</th><th>Reingreso</th><th>Inventario</th><th></th></tr></thead><tbody>
  ${listos.map(({s,piezas})=>`<tr>
    <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
    <td>${piezas.length}</td>
    <td>${s.autosurtido_cotizado_en?`<span class="badge verde">${fmtFecha(s.autosurtido_cotizado_en)}</span>`:'<span class="badge ambar">Pendiente</span>'}</td>
    <td>${s.autosurtido_reingreso_en?`<span class="badge verde">${fmtFecha(s.autosurtido_reingreso_en)}</span>`:'<span class="badge gris">Sin registrar</span>'}</td>
    <td>${s.autosurtido_inventario_cargado?'<span class="badge verde">Cargado</span>':'<span class="badge ambar">Pendiente</span>'}</td>
    <td><button class="btn small secondary" onclick="goSiniestro(${s.id})">Abrir</button></td>
  </tr>`).join('')}
  </tbody></table>`}`;
}

async function viewIncidencias(){
  const abiertas = await api('GET','/api/incidencias?estado=abierta');
  const enProceso = await api('GET','/api/incidencias?estado=en_proceso');
  const todas = [...abiertas, ...enProceso];
  return `
  <h2>Incidencias abiertas</h2>
  <p class="subtle">Piezas incorrectas, dañadas, incompletas o con fecha incumplida que bloquean el cierre del pedido hasta resolverse (regla F-11).</p>
  ${todas.length===0?'<div class="empty">Sin incidencias abiertas. 🎉</div>':`
  <table><thead><tr><th>Siniestro</th><th>Pedido</th><th>Pieza</th><th>Tipo</th><th>Acción solicitada</th><th>Responsable</th><th>Fecha compromiso</th><th>Estado</th><th></th></tr></thead><tbody>
  ${todas.map(i=>`<tr>
    <td><span class="link" onclick="goSiniestro(${i.siniestro_id})">${esc(i.siniestro_numero)}</span></td>
    <td>${esc(i.pedido_numero)}</td>
    <td>${esc(i.pieza_descripcion)}</td>
    <td>${esc(i.tipo)}</td>
    <td>${esc(i.accion_solicitada||'—')}</td>
    <td>${esc(i.responsable||'—')}</td>
    <td>${esc(i.fecha_compromiso||'—')}</td>
    <td><span class="badge ${i.estado==='abierta'?'rojo':'ambar'}">${esc(i.estado)}</span></td>
    <td><button class="btn small secondary" onclick="goSiniestro(${i.siniestro_id})">Abrir</button></td>
  </tr>`).join('')}
  </tbody></table>`}`;
}

/* ===================== VISTA: LISTA MAESTRA ===================== */
/* ===================== Hallazgo A-06: vista "Piezas recibidas" ===================== */
async function viewPiezasRecibidas(){
  const f = state.filtrosRecibidas || (state.filtrosRecibidas = {});
  const params = new URLSearchParams();
  if(f.desde) params.set('desde', f.desde);
  if(f.hasta) params.set('hasta', f.hasta);
  if(f.proveedor_id) params.set('proveedor_id', f.proveedor_id);
  if(f.q) params.set('q', f.q);
  const filas = await api('GET','/api/reportes/piezas-recibidas?'+params.toString());
  const proveedores = await api('GET','/api/proveedores');
  return `
  <h2>Piezas recibidas</h2>
  <p class="subtle">Qué pieza llegó, cuándo, quién la recibió y de qué proveedor/pedido/siniestro es — más reciente arriba.</p>
  <div class="filters no-print">
    <input placeholder="Buscar siniestro, pedido o pieza" value="${esc(f.q||'')}" oninput="state.filtrosRecibidas.q=this.value" onkeydown="if(event.key==='Enter')render()" style="min-width:180px">
    <label class="subtle">Desde <input type="date" value="${esc(f.desde||'')}" onchange="state.filtrosRecibidas.desde=this.value;render()"></label>
    <label class="subtle">Hasta <input type="date" value="${esc(f.hasta||'')}" onchange="state.filtrosRecibidas.hasta=this.value;render()"></label>
    <select onchange="state.filtrosRecibidas.proveedor_id=this.value;render()">
      <option value="">Todos los proveedores</option>
      ${proveedores.map(pv=>`<option value="${pv.id}" ${String(f.proveedor_id)===String(pv.id)?'selected':''}>${esc(pv.razon_social)}</option>`).join('')}
    </select>
    <button class="btn small" onclick="render()">Buscar</button>
    <button class="btn secondary small" onclick="state.filtrosRecibidas={};render()">Limpiar filtros</button>
  </div>
  <table><thead><tr><th>Fecha y hora</th><th>Recibido por</th><th>Proveedor</th><th>Pedido</th><th>Siniestro</th><th>Pieza</th></tr></thead>
  <tbody>
  ${filas.length===0?'<tr><td colspan="6" class="empty">Sin piezas recibidas con los filtros actuales.</td></tr>':filas.map(z=>`
    <tr>
      <td>${fmtFechaHora(z.fecha_recepcion)}</td>
      <td>${z.recibido_por_nombre?esc(z.recibido_por_nombre):(/\[Auto:/.test(z.observaciones||'')?'<span class="badge gris" title="Pedido marcado recibido completo; el sistema sincronizó sus piezas sin que una persona confirmara cada una a mano.">Automático (sistema)</span>':'—')}</td>
      <td>${esc(z.proveedor_nombre||'—')}</td>
      <td><span class="link" onclick="goSiniestro(${z.siniestro_id})">${esc(z.pedido_numero)}</span></td>
      <td><span class="link" onclick="goSiniestro(${z.siniestro_id})">${esc(z.siniestro_numero)}</span></td>
      <td>${esc(z.descripcion)}${z.numero_parte?' · N.P. '+esc(z.numero_parte):''}</td>
    </tr>`).join('')}
  </tbody></table>
  `;
}
async function viewLista(){
  const f = state.filtros;
  const params = new URLSearchParams();
  if(f.aseguradora) params.set('aseguradora', f.aseguradora);
  if(f.estatus) params.set('estatus', f.estatus);
  if(f.proveedor_id) params.set('proveedor_id', f.proveedor_id);
  if(f.q) params.set('q', f.q);
  if(f.orden) params.set('orden', f.orden);
  params.set('page', f.page||1);
  params.set('pageSize', 50);
  const r = await api('GET','/api/reportes/lista-maestra?'+params.toString());
  const filas = r.filas;
  const totalPaginas = Math.max(1, Math.ceil(r.total / r.pageSize));
  const proveedores = await api('GET','/api/proveedores');
  // Solicitud de Daniela (7-sep-2026): 'Sin proveedor' ya no aparece como opción de filtro (deja de ser
  // una categoría del tablero). Si una pieza ya capturada tuviera ese estatus, sigue existiendo tal cual
  // en sus datos -- solo ya no hay una forma dedicada de filtrar/buscar por esa categoría en pantalla.
  const ESTATUS_PIEZA = ['Asignada','Confirmada','Facturada','En tránsito','Entregada por proveedor','Recibida físicamente','Devuelta','Incorrecta/dañada','Cancelada'];
  const hoy = todayISO();
  function alertaColor(f){
    if(!f.pieza_id) return 'ambar';
    if(f.pieza_estatus==='Incorrecta/dañada'||f.pieza_estatus==='Devuelta') return 'rojo';
    if(['Recibida físicamente','Cancelada'].includes(f.pieza_estatus)) return 'verde';
    if(f.pieza_estatus==='Sin proveedor') return 'ambar';
    if(f.fecha_prometida && f.fecha_prometida < hoy) return 'rojo';
    return 'azul';
  }
  return `
  <h2>Lista maestra</h2>
  <div class="filters no-print">
    <input placeholder="Búsqueda global" value="${esc(f.q||'')}" oninput="setFiltroQLive(this.value)" onkeydown="if(event.key==='Enter')render()" style="min-width:180px">
    <select onchange="setFiltroListaMaestra('aseguradora', this.value)">
      <option value="">Todas las aseguradoras</option>
      ${ASEGURADORAS.map(a=>`<option value="${a}" ${f.aseguradora===a?'selected':''}>${a}</option>`).join('')}
    </select>
    <select onchange="setFiltroListaMaestra('estatus', this.value)">
      <option value="">Todos los estatus de pieza</option>
      ${ESTATUS_PIEZA.map(a=>`<option value="${a}" ${f.estatus===a?'selected':''}>${a}</option>`).join('')}
    </select>
    <select onchange="setFiltroListaMaestra('proveedor_id', this.value)">
      <option value="">Todos los proveedores</option>
      ${proveedores.map(pv=>`<option value="${pv.id}" ${String(f.proveedor_id)===String(pv.id)?'selected':''}>${esc(pv.razon_social)}</option>`).join('')}
    </select>
    <select onchange="setFiltroListaMaestra('orden', this.value)" title="Punto 4 (reporte Daniela 31-ago-2026): el backend ya soportaba ordenar por fecha prometida (A-01), pero no había control en pantalla para elegirlo.">
      <option value="" ${!f.orden?'selected':''}>Orden: más reciente primero (fecha de creación)</option>
      <option value="prometida" ${f.orden==='prometida'?'selected':''}>Orden: fecha prometida más próxima primero</option>
    </select>
    <button class="btn small" onclick="state.filtros.page=1;render()">Buscar</button>
    <button class="btn secondary small" onclick="state.filtros={};render()">Limpiar filtros</button>
    <button class="btn small" onclick="exportarCSV()">Exportar CSV</button>
    <button class="btn small secondary" onclick="exportarExpedientesCSV()">Exportar expedientes (CSV)</button>
    <button class="btn secondary small" onclick="window.print()">Imprimir / PDF</button>
  </div>
  <table><thead><tr><th>Siniestro</th><th>Aseguradora</th><th>Esquema</th><th>Pedido</th><th>Proveedor</th><th>Pieza</th><th>Estatus</th><th>Fecha prometida</th><th>Alerta</th></tr></thead>
  <tbody>
  ${filas.length===0?'<tr><td colspan="9" class="empty">Sin resultados con los filtros actuales.</td></tr>':filas.map(f=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${f.siniestro_id})">${esc(f.siniestro_numero)}</span></td>
      <td>${esc(f.aseguradora)}</td>
      <td><span class="badge ${f.esquema_surtido&&f.esquema_surtido.startsWith('Autosurtido')?'ambar':f.esquema_surtido&&f.esquema_surtido.includes('pendiente')?'rojo':'gris'}">${esc(f.esquema_surtido||'—')}</span></td>
      <td>${esc(f.pedido_numero)}</td>
      <td>${esc(f.proveedor_nombre||'—')}</td>
      <td>${f.pieza_id ? esc(f.descripcion) : '<i>Pendiente de capturar piezas</i>'}</td>
      <td>${esc(f.pieza_estatus?etiquetaEstatusPieza(f.pieza_estatus):'Sin piezas')}</td>
      <td>${esc(f.fecha_prometida||'—')}</td>
      <td><span class="badge ${alertaColor(f)}">&nbsp;</span></td>
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${r.total} fila(s) en total (${filas.length} en esta página). Los pedidos sin piezas capturadas también se muestran (corrección F-05).</p>
  <div class="paginacion no-print">
    <button class="btn small secondary" ${(f.page||1)<=1?'disabled':''} onclick="state.filtros.page=${(f.page||1)-1};render()">« Anterior</button>
    <span class="subtle">Página ${f.page||1} de ${totalPaginas}</span>
    <button class="btn small secondary" ${(f.page||1)>=totalPaginas?'disabled':''} onclick="state.filtros.page=${(f.page||1)+1};render()">Siguiente »</button>
  </div>`;
}
function exportarCSV(){
  const f = state.filtros;
  const params = new URLSearchParams();
  if(f.aseguradora) params.set('aseguradora', f.aseguradora);
  if(f.estatus) params.set('estatus', f.estatus);
  if(f.proveedor_id) params.set('proveedor_id', f.proveedor_id);
  if(f.q) params.set('q', f.q);
  if(f.orden) params.set('orden', f.orden);
  window.location.href = '/api/reportes/lista-maestra.csv?'+params.toString();
}
// Incluye TODOS los expedientes (con o sin pedido capturado), a diferencia del CSV de Lista maestra
// que parte de los pedidos y por eso no muestra los siniestros que todavía no tienen ninguno.
function exportarExpedientesCSV(){
  const f = state.filtros;
  const params = new URLSearchParams();
  if(f.aseguradora) params.set('aseguradora', f.aseguradora);
  if(f.q) params.set('q', f.q);
  window.location.href = '/api/reportes/siniestros.csv?'+params.toString();
}

/* ===================== VISTA: HISTORIAL / TERMINADOS ===================== */
// Depuración SC Control (31-ago-2026, autorizado por Roberto): un expediente Cerrado ya no aparece en
// ninguna bandeja operativa (queda archivado=1 de inmediato, ver server/routes/siniestros.js). Esta
// pantalla es el único lugar donde se sigue pudiendo buscar/consultar esos expedientes sin límite de
// tiempo -- para cuando la aseguradora pida algo de garantía o el cliente tenga una queja meses después.
// No borra nada ni cambia el archivo automático a 90 días; solo reutiliza GET /api/siniestros?archivado=1.
async function viewHistorial(){
  const f = state.filtrosHistorial;
  const params = new URLSearchParams();
  params.set('archivado','1');
  if(f.aseguradora) params.set('aseguradora', f.aseguradora);
  if(f.q) params.set('q', f.q);
  const filas = await api('GET','/api/siniestros?'+params.toString());
  return `
  <h2>Historial / Terminados</h2>
  <p class="subtle">Expedientes ya cerrados o archivados. No aparecen en ninguna bandeja de trabajo diario, pero quedan disponibles aquí sin límite de tiempo para consultas de garantía o quejas posteriores.</p>
  <div class="filters no-print">
    <input placeholder="Buscar por número, placas o vehículo" value="${esc(f.q||'')}" oninput="state.filtrosHistorial.q=this.value" onkeydown="if(event.key==='Enter')render()" style="min-width:220px">
    <select onchange="state.filtrosHistorial.aseguradora=this.value;render()">
      <option value="">Todas las aseguradoras</option>
      ${ASEGURADORAS.map(a=>`<option value="${a}" ${f.aseguradora===a?'selected':''}>${a}</option>`).join('')}
    </select>
    <button class="btn small" onclick="render()">Buscar</button>
    <button class="btn secondary small" onclick="state.filtrosHistorial={};render()">Limpiar filtros</button>
  </div>
  <table><thead><tr><th>Siniestro</th><th>Vehículo</th><th>Aseguradora</th><th>Estatus</th><th>Fecha de entrega</th><th>En historial desde</th></tr></thead>
  <tbody>
  ${filas.length===0?'<tr><td colspan="6" class="empty">Sin expedientes en el historial con estos filtros.</td></tr>':filas.map(s=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.vehiculo||'—')} ${esc(s.placas?('· '+s.placas):'')}</td>
      <td>${esc(s.aseguradora)}</td>
      <td><span class="badge ${s.estatus_general==='Cerrado'?'verde':'gris'}">${esc(s.estatus_general)}</span></td>
      <td>${esc(s.fecha_entrega_real||'—')}</td>
      <td>${esc((s.archivado_en||'').slice(0,10)||'—')}</td>
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${filas.length} expediente(s) en el historial.</p>`;
}

/* ===================== VISTA: PROVEEDORES ===================== */
// Hallazgo M-02 (Informe Daniela): la lista de proveedores no tenía forma de acotarse -- se agrega
// búsqueda (razón social/contacto/correo) y filtro de activo/inactivo (el catálogo es chico, se filtra en pantalla).
async function viewProveedores(){
  const todos = await api('GET','/api/proveedores');
  const f = state.filtrosProveedores || (state.filtrosProveedores = {});
  const qNorm = (f.q||'').trim().toLowerCase();
  const proveedores = todos.filter(pv=>{
    if(f.activo === '1' && !pv.activo) return false;
    if(f.activo === '0' && pv.activo) return false;
    if(f.sinCorreo === '1' && pv.correo && pv.correo.trim()) return false;
    if(!qNorm) return true;
    return [pv.razon_social, pv.contacto, pv.correo].some(v=>String(v||'').toLowerCase().includes(qNorm));
  });
  return `
  <h2>Proveedores</h2>
  <div class="filters no-print">
    <input placeholder="Buscar por razón social, contacto o correo" value="${esc(f.q||'')}" oninput="state.filtrosProveedores.q=this.value" onkeydown="if(event.key==='Enter')render()" style="min-width:220px">
    <select onchange="state.filtrosProveedores.activo=this.value;render()">
      <option value="">Activos e inactivos</option>
      <option value="1" ${f.activo==='1'?'selected':''}>Solo activos</option>
      <option value="0" ${f.activo==='0'?'selected':''}>Solo inactivos</option>
    </select>
    <select onchange="state.filtrosProveedores.sinCorreo=this.value;render()" title="Punto 7 (reporte Daniela 31-ago-2026)">
      <option value="">Con y sin correo</option>
      <option value="1" ${f.sinCorreo==='1'?'selected':''}>Solo sin correo</option>
    </select>
    <button class="btn small" onclick="render()">Buscar</button>
    <button class="btn secondary small" onclick="state.filtrosProveedores={};render()">Limpiar filtros</button>
  </div>
  <table><thead><tr><th>Razón social</th><th>Contacto</th><th>Correo</th><th>Activo</th><th></th></tr></thead><tbody>
  ${proveedores.length===0?'<tr><td colspan="5" class="empty">Sin proveedores con estos filtros.</td></tr>':proveedores.map(pv=>`<tr>
    <td><span class="link" onclick="goProveedor(${pv.id})">${esc(pv.razon_social)}</span></td>
    <td>${esc(pv.contacto||'')}</td><td>${esc(pv.correo||'')}</td>
    <td>${pv.activo?'<span class="badge verde">Activo</span>':'<span class="badge gris">Inactivo</span>'}</td>
    <td><button class="btn small secondary" onclick="goProveedor(${pv.id})">Ver ficha</button></td>
  </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${proveedores.length} de ${todos.length} proveedor(es).</p>`;
}
async function viewProveedorDetalle(id){
  const pv = await api('GET','/api/proveedores/'+id);
  const activos = pv.piezas.filter(z=>!['Recibida físicamente','Cancelada'].includes(z.estatus));
  const vencidas = activos.filter(z=>z.fecha_prometida && z.fecha_prometida < todayISO());
  const incidencias = pv.piezas.filter(z=>z.estatus==='Incorrecta/dañada'||z.estatus==='Devuelta');
  return `
  <button class="btn ghost small no-print" onclick="goTo('proveedores')">← Volver a proveedores</button>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
    <div>
      <h2 style="margin-top:10px;margin-bottom:2px;">${esc(pv.razon_social)} ${pv.activo?'':'<span class="badge gris">Inactivo</span>'}</h2>
      <p class="subtle">${esc(pv.contacto||'')} · ${esc(pv.correo||'')} · Tel. ${esc(pv.telefono||'—')}${pv.telefono_alterno?' · Alterno '+esc(pv.telefono_alterno):''}</p>
    </div>
    <button class="btn small secondary no-print" onclick="abrirFormEditarProveedor(${pv.id})">Editar</button>
  </div>
  <div class="grid-cards">
    <div class="card azul"><div class="num">${activos.length}</div><div class="label">Piezas activas</div></div>
    <div class="card rojo"><div class="num">${vencidas.length}</div><div class="label">Piezas vencidas</div></div>
    <div class="card ambar"><div class="num">${incidencias.length}</div><div class="label">Incidencias</div></div>
    <div class="card verde"><div class="num">${pv.tiempoPromedioDias!=null?pv.tiempoPromedioDias+' días':'—'}</div><div class="label">Tiempo prom. de entrega</div></div>
  </div>
  <div class="section">
    <h3>Reglas especiales</h3>
    <p>${esc(pv.regla_especial) || 'Sin reglas especiales registradas.'}</p>
    <p class="subtle">Nota: ya no existe un bloqueo permanente de correos por proveedor (corrección F-14). Las exclusiones son solo por envío, desde el generador de correo, con motivo obligatorio.</p>
  </div>
  <div class="section">
    <h3>Correos (filtrados por este proveedor — corrección F-15)</h3>
    ${pv.comunicaciones.length===0?'<div class="empty">Sin correos registrados.</div>':`
    <table><thead><tr><th>Fecha</th><th>Asunto</th><th>Respuesta</th></tr></thead><tbody>
    ${pv.comunicaciones.map(c=>`<tr><td>${fmtFechaHora(c.fecha_envio)}</td><td>${esc(c.asunto)}</td><td>${c.respuesta_texto?esc(c.respuesta_texto):'<span class="badge ambar">Pendiente</span>'}</td></tr>`).join('')}
    </tbody></table>`}
  </div>`;
}

/* ===================== VISTA: FICHA DE SINIESTRO ===================== */
async function viewSiniestro(id){
  const s = await api('GET','/api/siniestros/'+id);
  const peds = await api('GET','/api/pedidos?siniestro_id='+id);
  const esAtencionCliente = currentUser && (currentUser.rol==='atencion_cliente' || currentUser.rol==='admin');
  const subtabs = [
    ...(esAtencionCliente ? [['cliente','Cliente']] : []),
    ['admision','Admisión / técnica'],['fotos','📷 Fotos'],['expediente','Expediente digital'],['valuacion','Valuación / autorización'],['produccion','Producción'],['calidad','Calidad / entrega'],
    ['pedidos','Pedidos'],['piezas','Piezas'],['incidencias','Incidencias'],['comunicaciones','Comunicaciones'],['archivos','Archivos'],['timeline','Línea de tiempo']
  ];
  const ESTATUS_OPERATIVO = KANBAN_COLS;

  let body = '';
  if(state.subtabSiniestro==='cliente'){
    const eventos = await api('GET','/api/eventos-cliente?siniestro_id='+id);
    const tareas = await api('GET','/api/tareas?siniestro_id='+id);
    const hitos = await api('GET','/api/hitos?siniestro_id='+id);
    const mensajesIa = await api('GET','/api/mensajes-ia?siniestro_id='+id);
    const ESTADOS_TAREA = {pendiente:'ambar', en_proceso:'azul', completada:'verde', cancelada:'gris'};
    // Propuesta de Alejandra (27-ago-2026): estados más específicos para distinguir "no se ha hecho"
    // de "está detenido esperando algo puntual".
    const ESTADOS_HITO = {pendiente:'gris', en_complemento:'rojo', esperando_autorizacion:'ambar', en_proceso:'azul',
      generado:'ambar', revisado:'azul', autorizado:'azul', completado:'verde', enviado:'verde', bloqueado:'rojo', no_aplica:'gris'};
    const LABEL_HITO = {pendiente:'Pendiente', en_complemento:'En complemento', esperando_autorizacion:'Esperando autorización',
      en_proceso:'En proceso', generado:'Generado', revisado:'Revisado', autorizado:'Autorizado', completado:'Completado',
      enviado:'Enviado', bloqueado:'Bloqueado', no_aplica:'No aplica'};
    const ESTADOS_IA = {generado:'ambar', aprobado:'azul', enviado:'verde'};
    body = `
    <h3>Hitos del expediente</h3>
    <p class="subtle">Secuencia real de avisos al cliente. Los marcados "condicional" pueden omitirse con motivo.</p>
    <table><thead><tr><th>#</th><th>Hito</th><th>Estado</th><th>Detalle</th><th></th></tr></thead><tbody>
    ${hitos.map(h=>`<tr>
      <td>${h.orden}</td>
      <td>${esc(h.titulo)}${h.condicional?' <span class="badge gris">condicional</span>':''}</td>
      <td><span class="badge ${ESTADOS_HITO[h.estado]||'gris'}">${LABEL_HITO[h.estado]||h.estado}</span></td>
      <td class="subtle">${h.estado==='no_aplica'?esc(h.motivo_no_aplica||''):(['en_complemento','bloqueado'].includes(h.estado)?esc(h.detalle||''):(h.fecha_estado?esc(h.fecha_estado):''))}</td>
      <td>
        ${!['enviado'].includes(h.estado) || h.condicional ? `<button class="btn small secondary" onclick="abrirFormHito(${h.id})">Actualizar</button>` : ''}
        <button class="btn small ghost" onclick="abrirFormIA(${id}, ${h.hito_id})">Preparar con IA</button>
      </td>
    </tr>`).join('')}
    </tbody></table>
    <h3 style="margin-top:18px;">Tareas</h3>
    <div style="margin-bottom:8px;"><button class="btn small" onclick="abrirFormNuevaTarea(${id})">+ Nueva tarea</button></div>
    ${tareas.length===0?'<div class="empty">Sin tareas registradas.</div>':`
    <table><thead><tr><th>Descripción</th><th>Responsable</th><th>Fecha límite</th><th>Origen</th><th>Estado</th><th></th></tr></thead><tbody>
    ${tareas.map(t=>`<tr>
      <td>${esc(t.descripcion)}</td><td>${esc(t.responsable_nombre||'—')}</td>
      <td>${t.fecha_limite && t.fecha_limite < todayISO() && !['completada','cancelada'].includes(t.estado) ? `<span class="badge rojo">${esc(t.fecha_limite)} vencida</span>` : esc(t.fecha_limite||'—')}</td>
      <td>${t.origen==='automatica'?'Automática':'Manual'}</td>
      <td><span class="badge ${ESTADOS_TAREA[t.estado]||'gris'}">${esc(t.estado)}</span></td>
      <td>${!['completada','cancelada'].includes(t.estado)?`<button class="btn small secondary" onclick="marcarTareaCompletada(${t.id})">Completar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    <h3 style="margin-top:18px;">Bitácora de comunicaciones con el cliente</h3>
    <div style="margin-bottom:8px;"><button class="btn small" onclick="abrirFormNuevoEvento(${id})">+ Registrar comunicación</button></div>
    ${eventos.length===0?'<div class="empty">Sin comunicaciones registradas todavía.</div>':`<ul class="timeline">
    ${eventos.map(e=>`<li><b>${fmtFechaHora(e.creado_en)}</b> — <span class="badge ${e.direccion==='entrante'?'azul':'ambar'}">${e.direccion==='entrante'?'Cliente → taller':'Taller → cliente'}</span>
      ${e.canal?` · ${esc(e.canal)}`:''}${e.tipo_evento?` · ${esc(e.tipo_evento)}`:''}<br>${esc(e.mensaje)}
      ${e.compromiso?`<br><span class="subtle">Compromiso: ${esc(e.compromiso)}</span>`:''}
      <span class="subtle"> (${esc(e.autor_nombre||'—')})</span></li>`).join('')}
    </ul>`}
    <h3 style="margin-top:18px;">Mensajes preparados con IA</h3>
    <p class="subtle">Borradores armados con el contexto del expediente para pegar en tu ChatGPT. El envío siempre queda a tu criterio.</p>
    ${mensajesIa.length===0?'<div class="empty">Sin mensajes preparados todavía.</div>':`
    <table><thead><tr><th>Hito</th><th>Borrador</th><th>Estado</th><th></th></tr></thead><tbody>
    ${mensajesIa.map(m=>`<tr>
      <td>${esc(m.hito_titulo||'General')}</td>
      <td style="max-width:280px;white-space:pre-wrap;">${esc((m.borrador||'').slice(0,180))}${(m.borrador||'').length>180?'…':''}</td>
      <td><span class="badge ${ESTADOS_IA[m.estado]||'gris'}">${esc(m.estado)}</span></td>
      <td>
        ${m.estado==='generado'?`<button class="btn small secondary" onclick="cambiarEstadoMensajeIa(${m.id},'aprobado')">Marcar revisado</button>`:''}
        ${m.estado!=='enviado'?`<button class="btn small" onclick="cambiarEstadoMensajeIa(${m.id},'enviado')">Marcar enviado</button>`:''}
      </td>
    </tr>`).join('')}
    </tbody></table>`}`;
  } else if(state.subtabSiniestro==='admision'){
    const hallazgos = await api('GET','/api/danos-evidencia?siniestro_id='+id);
    const archivosDisp = await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+id);
    const puedeAdmision = currentUser && ['atencion_cliente','vanessa','admin','jefe'].includes(currentUser.rol);
    const puedeTecnica = currentUser && ['orlando','vanessa','admin','jefe'].includes(currentUser.rol);
    const puedeCaptura = currentUser && ['orlando','vanessa','admin','jefe'].includes(currentUser.rol);
    // Puntos 5-8 del documento PORTAL SC (Orlando, 8-sep-2026): flujo de Autosurtidos -- solo se consulta
    // la tabla de piezas si el expediente en verdad es autosurtido, para no gastar una llamada de más en
    // el resto de los expedientes.
    const puedeDanielaAutosurtido = currentUser && ['operativo','admin','jefe'].includes(currentUser.rol);
    const puedeAlejandraAutosurtido = currentUser && ['atencion_cliente','admin','jefe'].includes(currentUser.rol);
    let piezasAutosurtido = [];
    let presupuestoArchivo = null;
    if(s.tipo_reparacion === 'AUTO_SURTIDO'){
      piezasAutosurtido = await api('GET','/api/autosurtido-piezas?siniestro_id='+id);
      presupuestoArchivo = archivosDisp.find(a=>a.tipo==='presupuesto_autosurtido') || null;
    }
    const LABEL_ADM = { admitido:'Admitido', condicionado:'Condicionado', no_admitido:'No admitido' };
    const BADGE_ADM = { admitido:'verde', condicionado:'ambar', no_admitido:'rojo' };
    const LABEL_REV = { en_revision:'En revisión', requiere_desarme:'Requiere desarme', revision_terminada:'Revisión terminada' };
    const LABEL_EVID = { evidencia_completa:'Evidencia completa', desarme_parcial:'Desarme parcial', dano_oculto_detectado:'Daño oculto detectado' };
    body = `
    <h3>Recepción y admisión</h3>
    <p class="subtle">Secciones 5.1/5.2 y regla de circulando vs. grúa del documento maestro.</p>
    <table class="kv"><tbody>
      <tr><td>Ingreso</td><td>${s.ingreso_tipo?`<span class="badge ${s.ingreso_tipo==='grua'?'ambar':s.ingreso_tipo==='permanece'?'ambar':'gris'}">${esc({ grua:'Grúa', circulando:'Circulando', permanece:'Se queda todo el proceso' }[s.ingreso_tipo]||s.ingreso_tipo)}</span>${s.ingreso_seguro===0?' <span class="badge rojo">No seguro</span>':''}`:'—'}</td></tr>
      <tr><td>Cita</td><td>${esc(s.cita_fecha||'—')}</td></tr>
      ${s.ingreso_tipo==='grua'?`<tr><td>Grúa</td><td>${esc(s.grua_operador||'—')} ${s.grua_hora?('· '+esc(s.grua_hora)):''}</td></tr>`:''}
      <tr><td>Fecha de admisión</td><td>${esc(s.fecha_admision||'—')}</td></tr>
      <tr><td>Kilometraje / combustible</td><td>${esc(s.kilometraje||'—')} ${s.combustible_nivel?('· '+esc(s.combustible_nivel)):''}</td></tr>
      ${s.requiere_dado_seguridad?`<tr><td>Dado de seguridad</td><td>${s.dado_seguridad_colocado?'<span class="badge verde">Colocado</span>':'<span class="badge rojo">Falta colocar</span>'}</td></tr>`:''}
      <tr><td>¿Aplica deducible?</td><td>${s.deducible_aplica==null?'<span class="badge gris">Sin definir</span>':(s.deducible_aplica?'<span class="badge ambar">Sí aplica</span>':'<span class="badge gris">No aplica</span>')}</td></tr>
      <tr><td>Pertenencias</td><td>${esc(s.pertenencias||'—')}</td></tr>
      <tr><td>Estado de admisión</td><td><span class="badge ${BADGE_ADM[s.estado_admision]||'gris'}">${LABEL_ADM[s.estado_admision]||'Pendiente'}</span>${s.motivo_admision?` — ${esc(s.motivo_admision)}`:''}</td></tr>
      <tr><td>Disponible para revisión</td><td>${s.fecha_hora_disponible_revision?`<span class="badge verde">Sí</span> · ${esc(s.fecha_hora_disponible_revision)}`:`<span class="badge ambar">Aún no</span>${(s.admision_faltantes&&s.admision_faltantes.length)?` — falta: ${s.admision_faltantes.map(esc).join(', ')}`:''}`}</td></tr>
      <tr><td>Grupo de WhatsApp</td><td>${s.grupo_whatsapp_creado?'<span class="badge verde">Creado</span>':'<span class="badge gris">Sin crear</span>'}</td></tr>
    </tbody></table>
    ${puedeAdmision?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormAdmision(${id})">Capturar / editar admisión</button> <button class="btn small secondary" onclick="abrirMensajeBienvenida(${id})">Mensaje de bienvenida (WhatsApp)</button> <button class="btn small secondary" onclick="imprimirInventarioFisico(${id})">Imprimir inventario para el cliente</button></div>`:''}

    <h4 style="margin-top:14px;">📷 Fotos de recepción <span class="badge ${archivosDisp.filter(a=>a.tipo==='foto'&&a.etapa==='recepcion').length?'verde':'gris'}">${archivosDisp.filter(a=>a.tipo==='foto'&&a.etapa==='recepcion').length}</span></h4>
    <div class="fg-botones"><button class="btn small" onclick="FotosSC.abrirSubirFotos(${id}, 'recepcion')">+ Agregar fotos de recepción</button> <button class="btn small secondary" onclick="setSubtabSiniestro('fotos')">Ver todas las fotos</button></div>
    <h4 style="margin-top:14px;">Inventario y orden de admisión cargados</h4>
    ${(()=>{ const docsAdmision = archivosDisp.filter(a=>['inventario_fisico','orden_admision'].includes(a.tipo)); return docsAdmision.length===0 ? '<div class="empty">Sin inventario ni orden de admisión cargados todavía.</div>' :
      `<table><thead><tr><th>Documento</th><th>Archivo</th><th>Subido</th></tr></thead><tbody>
      ${docsAdmision.map(a=>`<tr><td>${esc({inventario_fisico:'Inventario físico/fotográfico',orden_admision:'Orden de admisión'}[a.tipo]||a.tipo)}</td><td><a class="link" href="/api/archivos/${a.id}/descargar" target="_blank">${esc(a.nombre_original)}</a></td><td class="subtle">${esc(a.creado_en||'—')}</td></tr>`).join('')}
      </tbody></table>`; })()}

    <h3 style="margin-top:20px;">Revisión técnica (Orlando)</h3>
    <p class="subtle">Secciones 5.3/5.4 del documento maestro: daño relacionado/no relacionado, visible/oculto, y si requiere desarme.</p>
    <table class="kv"><tbody>
      <tr><td>Estado de revisión</td><td><span class="badge ${s.estado_revision_tecnica==='revision_terminada'?'verde':s.estado_revision_tecnica==='requiere_desarme'?'ambar':'gris'}">${LABEL_REV[s.estado_revision_tecnica]||'Sin iniciar'}</span>${s.estado_revision_tecnica==='revision_terminada'&&s.revision_tecnica_terminada_en?` <span class="subtle">— terminada el ${fmtFechaHora(s.revision_tecnica_terminada_en)}</span>`:''}</td></tr>
      <tr><td>Riesgo de seguridad</td><td>${s.riesgo_seguridad?`<span class="badge rojo">No seguro</span> — ${esc(s.riesgo_seguridad_motivo||'')}`:'No'}</td></tr>
      <tr><td>Estado de evidencia</td><td>${s.estado_evidencia?esc(LABEL_EVID[s.estado_evidencia]||s.estado_evidencia):'—'}</td></tr>
    </tbody></table>
    ${puedeTecnica?`<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
      ${s.estado_revision_tecnica!=='revision_terminada'?`<button class="btn small" onclick="marcarRevisionTerminada(${id})">Revisión terminada</button>`:''}
      ${s.estado_revision_tecnica!=='requiere_desarme'?`<button class="btn small secondary" onclick="marcarRequiereDesarme(${id})">Requiere desarme</button>`:''}
      <button class="btn small ghost" onclick="abrirFormRevisionTecnica(${id})">Más detalles (riesgo, evidencia, tipo de reparación)</button>
    </div>`:''}

    <details style="margin-top:16px;">
      <summary style="cursor:pointer;color:var(--muted,#666);">Daños y hallazgos (${hallazgos.length}) ▾</summary>
      ${hallazgos.length===0?'<div class="empty">Sin hallazgos registrados todavía.</div>':`
      <table><thead><tr><th>Zona/pieza</th><th>Tipo de daño</th><th>Visibilidad</th><th>Relacionado</th><th>Severidad</th><th>Foto</th><th>Autor</th><th></th></tr></thead><tbody>
      ${hallazgos.map(h=>`<tr>
        <td>${esc(h.zona_pieza)}${h.observaciones?`<div class="subtle">${esc(h.observaciones)}</div>`:''}</td>
        <td>${esc(h.tipo_dano||'—')}</td>
        <td><span class="badge ${h.visibilidad==='oculto'?'rojo':'gris'}">${h.visibilidad==='oculto'?'Oculto':'Visible'}</span></td>
        <td>${h.relacionado?'Sí':'No'}</td>
        <td>${esc(h.severidad||'—')}</td>
        <td>${h.archivo_id?`<a class="link" href="/api/archivos/${h.archivo_id}/descargar" target="_blank">Ver</a>`:'—'}</td>
        <td class="subtle">${esc(h.autor_nombre||'—')}</td>
        <td>${puedeTecnica?`<button class="btn small secondary" onclick="abrirFormEditarHallazgo(${h.id})">Editar</button>`:''}</td>
      </tr>`).join('')}
      </tbody></table>`}
      ${puedeTecnica?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevoHallazgo(${id})">+ Agregar hallazgo</button></div>`:''}
    </details>

    <h3 style="margin-top:20px;">Captura y envío (Orlando + Vanessa)</h3>
    <p class="subtle">Continuación del flujo de Vanessa: Excel capturado, fotos/carpeta completas y envío al propietario. Cualquiera de los dos puede capturarlo — el sistema no distingue quién lo hizo.</p>
    <table class="kv"><tbody>
      <tr><td>Fecha de entrega del borrador a captura</td><td>${fmtFecha(s.fecha_borrador_captura)||'—'}</td></tr>
      <tr><td>Excel capturado</td><td>${s.excel_capturado?`<span class="badge verde">Sí</span> · ${fmtFecha(s.excel_capturado_fecha)}`:'<span class="badge gris">No</span>'}</td></tr>
      <tr><td>Fotos/carpeta completas</td><td>${s.fotos_completas?`<span class="badge verde">Sí</span> · ${fmtFecha(s.fotos_completas_fecha)}`:'<span class="badge gris">No</span>'}</td></tr>
      <tr><td>${s.tipo_reparacion==='AUTO_SURTIDO'?'Enviado a Daniela':'Enviado al propietario'}</td><td>${s.enviado_propietario?`<span class="badge verde">Sí</span> · ${fmtFecha(s.enviado_propietario_fecha)}`:'<span class="badge gris">No</span>'}</td></tr>
    </tbody></table>
    ${puedeCaptura?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormCapturaEnvio(${id})">Actualizar captura / envío</button></div>`:''}

    ${s.tipo_reparacion !== 'AUTO_SURTIDO' ? '' : `
    <h3 style="margin-top:20px;">Autosurtido -- piezas, cotización y reingreso</h3>
    <p class="subtle">Puntos 5-8 del documento PORTAL SC (Orlando, 8-sep-2026). El expediente aparece en "Autosurtidos" (tablero de Daniela) cuando esté enviado y TODAS las piezas de esta tabla tengan pieza, costo, tiempo de entrega y proveedor completos.</p>
    <table><thead><tr><th>Pieza</th><th>Costo</th><th>Tiempo de entrega</th><th>Proveedor</th><th></th><th></th></tr></thead><tbody>
    ${piezasAutosurtido.length===0?'<tr><td colspan="6" class="empty">Sin piezas capturadas todavía.</td></tr>':piezasAutosurtido.map(p=>`
      <tr>
        <td>${esc(p.pieza||'—')}</td>
        <td>${p.costo!=null?fmtMoney(p.costo):'—'}</td>
        <td>${esc(p.tiempo_entrega||'—')}</td>
        <td>${esc(p.proveedor_nombre||'—')}${p.proveedor_origen?` (${esc(p.proveedor_origen)})`:''}${p.proveedor_link?` · <a class="link" href="${esc(p.proveedor_link)}" target="_blank">link</a>`:''}</td>
        <td>${!p.requisitada?'<span class="badge ambar">Falta completar</span>':'<span class="badge verde">Completa</span>'}</td>
        <td>${puedeCaptura?`<button class="btn small secondary" onclick="abrirFormEditarPiezaAutosurtido(${p.id},${id})">Editar</button> <button class="btn small ghost" onclick="eliminarPiezaAutosurtido(${p.id},${id})">Eliminar</button>`:puedeDanielaAutosurtido?`<button class="btn small secondary" onclick="abrirFormEditarPiezaAutosurtido(${p.id},${id})">Completar</button>`:''}</td>
      </tr>`).join('')}
    </tbody></table>
    ${puedeCaptura?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevaPiezaAutosurtido(${id})">+ Agregar pieza</button></div>`:''}
    <table class="kv" style="margin-top:12px;"><tbody>
      <tr><td>Presupuesto (Excel)</td><td>${presupuestoArchivo?`<a class="link" href="/api/archivos/${presupuestoArchivo.id}/descargar" target="_blank">${esc(presupuestoArchivo.nombre_original)}</a>`:'<span class="badge gris">Sin subir -- ver pestaña Archivos</span>'}</td></tr>
      <tr><td>Cotización de Daniela</td><td>${s.autosurtido_cotizado_en?`<span class="badge verde">Terminada · ${fmtFecha(s.autosurtido_cotizado_en)}</span>`:'<span class="badge ambar">Pendiente</span>'}</td></tr>
      <tr><td>Reingreso físico</td><td>${s.autosurtido_reingreso_en?`<span class="badge verde">Registrado · ${fmtFecha(s.autosurtido_reingreso_en)}</span>`:'<span class="badge gris">Sin registrar</span>'}</td></tr>
      <tr><td>Carga de inventario condicional</td><td>${s.autosurtido_inventario_cargado?`<span class="badge verde">Cargado · ${fmtFecha(s.autosurtido_inventario_cargado_en)}</span>`:'<span class="badge ambar">Pendiente</span>'}</td></tr>
    </tbody></table>
    <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
      ${puedeDanielaAutosurtido && !s.autosurtido_cotizado_en ? `<button class="btn small secondary" onclick="marcarAutosurtidoCotizado(${id})">Marcar cotización terminada (Daniela)</button>` : ''}
      ${puedeAlejandraAutosurtido && s.autosurtido_cotizado_en && !s.autosurtido_reingreso_en ? `<button class="btn small secondary" onclick="marcarAutosurtidoReingreso(${id})">Marcar reingreso físico (Alejandra)</button>` : ''}
      ${puedeAlejandraAutosurtido && s.autosurtido_reingreso_en && !s.autosurtido_inventario_cargado ? `<button class="btn small secondary" onclick="marcarAutosurtidoInventario(${id})">Marcar carga de inventario (Alejandra)</button>` : ''}
    </div>`}`;
  } else if(state.subtabSiniestro==='expediente'){
    const documentos = await api('GET','/api/documentos-expediente?siniestro_id='+id);
    const puedeExpediente = currentUser && ['vanessa','orlando','admin','jefe'].includes(currentUser.rol);
    const LABEL_EXP = { en_captura:'En captura', incompleto:'Incompleto', listo_para_valuacion:'Listo para valuación' };
    const LABEL_DOC = { faltante:'Faltante', recibido:'Recibido', no_legible:'No legible', no_aplica:'No aplica' };
    const BADGE_DOC = { faltante:'rojo', recibido:'verde', no_legible:'ambar', no_aplica:'gris' };
    const LABEL_REV_RESUMEN = { en_revision:'En revisión', requiere_desarme:'Requiere desarme', revision_terminada:'Revisión terminada' };
    body = `
    <h3>Expediente digital</h3>
    <p class="subtle">Sección 5.5 del documento maestro: checklist documental, versiones, legibilidad y sistema de valuación (módulo de Vanessa).</p>
    <h4>Proceso de revisión y captura</h4>
    <table class="kv"><tbody>
      <tr><td>Revisión técnica</td><td><span class="badge ${s.estado_revision_tecnica==='revision_terminada'?'verde':s.estado_revision_tecnica==='requiere_desarme'?'ambar':'gris'}">${LABEL_REV_RESUMEN[s.estado_revision_tecnica]||'Sin iniciar'}</span></td></tr>
      <tr><td>Fotos de revisión entregadas</td><td>${s.fotos_completas?'<span class="badge verde">Sí</span>':'<span class="badge gris">No</span>'}</td></tr>
      <tr><td>Envío del expediente al propietario</td><td>${s.enviado_propietario?'<span class="badge verde">Sí</span>':'<span class="badge gris">No</span>'}</td></tr>
    </tbody></table>
    <h4 style="margin-top:14px;">Expediente digital</h4>
    <table class="kv"><tbody>
      <tr><td>Estado del expediente</td><td><span class="badge ${s.estado_expediente==='listo_para_valuacion'?'verde':s.estado_expediente==='incompleto'?'rojo':'ambar'}">${LABEL_EXP[s.estado_expediente]||'Sin iniciar'}</span></td></tr>
      <tr><td>Sistema de valuación</td><td>${esc(s.sistema_valuacion||'—')}</td></tr>
      <tr><td>Folio de expediente</td><td>${esc(s.expediente_folio||'—')}</td></tr>
    </tbody></table>
    ${puedeExpediente?`<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
      ${s.estado_expediente!=='listo_para_valuacion'?`<button class="btn small" onclick="marcarExpedienteListo(${id})">Expediente listo</button>`:''}
      <button class="btn small ghost" onclick="abrirFormExpedienteDigital(${id})">Más detalles (sistema de valuación, folio)</button>
    </div>`:''}

    <details style="margin-top:16px;">
      <summary style="cursor:pointer;color:var(--muted,#666);">Carpeta de Google Drive ▾</summary>
      <p class="subtle">Punto 10 (Orlando): la carpeta real vive en Google Drive (Aseguradora &gt; Mes &gt; Siniestro). Aquí solo se vincula y se descarga su contenido.</p>
      ${renderCarpetaDrive(s, driveEstadoExp, driveArchivosExp, puedeExpediente)}
    </details>

    <details style="margin-top:16px;">
      <summary style="cursor:pointer;color:var(--muted,#666);">Checklist documental (${documentos.length}) ▾</summary>
      ${documentos.length===0?'<div class="empty">Sin documentos registrados todavía.</div>':`
      <table><thead><tr><th>Documento</th><th>Versión</th><th>Estado</th><th>Folio</th><th>Archivo</th><th>Autor</th><th></th></tr></thead><tbody>
      ${documentos.map(d=>`<tr>
        <td>${esc(d.tipo_documento)}${d.notas?`<div class="subtle">${esc(d.notas)}</div>`:''}</td>
        <td>${d.version}</td>
        <td><span class="badge ${BADGE_DOC[d.estado]||'gris'}">${LABEL_DOC[d.estado]||d.estado}</span></td>
        <td>${esc(d.folio||'—')}</td>
        <td>${d.archivo_id?`<a class="link" href="/api/archivos/${d.archivo_id}/descargar" target="_blank">Ver</a>`:'—'}</td>
        <td class="subtle">${esc(d.autor_nombre||'—')}</td>
        <td>${puedeExpediente?`<button class="btn small secondary" onclick="abrirFormEditarDocumento(${d.id})">Editar</button>`:''}</td>
      </tr>`).join('')}
      </tbody></table>`}
      ${puedeExpediente?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevoDocumento(${id})">+ Agregar documento</button></div>`:''}
    </details>`;
  } else if(state.subtabSiniestro==='valuacion'){
    const puedeValuacion = currentUser && ['orlando','admin','jefe'].includes(currentUser.rol) && !currentUser.supervisa; // 3-dic-2026: valuar es de Roberto
    const puedeSolicitarReautorizacion = currentUser && ['admin','jefe'].includes(currentUser.rol) && !currentUser.supervisa; // 3-dic-2026
    const LABEL_VAL = { borrador:'Borrador', enviada:'Enviada', observada:'Observada', ajustada:'Ajustada', autorizada_parcial:'Autorizada parcial', autorizada_total:'Autorizada total', rechazada:'Rechazada' };
    const LABEL_AUT = { en_autorizacion:'En autorización', autorizada:'Autorizada', parcial:'Parcial', rechazada:'Rechazada', por_aclarar:'Por aclarar' };
    const reautorizaciones = await api('GET','/api/complementos?siniestro_id='+id+'&tipo=no_autorizado_inicial');
    // Fase 1, punto 10 PORTAL SC (Orlando, 8-sep-2026): Roberto necesita ver y descargar el contenido de
    // la carpeta de Drive desde su propio tablero (pestaña Valuación), sin poder vincular/desvincular --
    // eso es tarea de Orlando/Vanessa en la pestaña Expediente.
    const driveEstadoVal = await api('GET','/api/google-drive/estado', null, {silent:true}).catch(()=>null);
    let driveArchivosVal = null;
    if(s.drive_carpeta_id && driveEstadoVal && driveEstadoVal.configurado && driveEstadoVal.autorizado){
      driveArchivosVal = await api('GET','/api/google-drive/siniestros/'+id+'/archivos', null, {silent:true}).catch(e=>({__error: e.message}));
    }
    body = `
    <h3>Valuación</h3>
    <p class="subtle">Sección 5.6 del documento maestro. Sistema de valuación tomado del expediente digital (${esc(s.sistema_valuacion||'sin definir')}).</p>
    <table class="kv"><tbody>
      <tr><td>Estado de valuación</td><td>${esc(LABEL_VAL[s.estado_valuacion]||'Sin iniciar')}</td></tr>
      <tr><td>Folio / versión</td><td>${esc(s.valuacion_folio||'—')} ${s.valuacion_version?('· v'+s.valuacion_version):''}</td></tr>
      <tr><td>Importe</td><td>${s.valuacion_importe!=null?fmtMoney(s.valuacion_importe):'—'}</td></tr>
      <tr><td>Fecha de envío</td><td>${esc(s.valuacion_fecha_envio||'—')}</td></tr>
      <tr><td>Fecha de regreso (evaluación autorizada)</td><td>${esc(s.valuacion_fecha_respuesta||'—')}</td></tr>
      <tr><td>Observaciones</td><td>${esc(s.valuacion_observaciones||'—')}</td></tr>
    </tbody></table>
    ${puedeValuacion?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormValuacion(${id})">Actualizar valuación</button></div>`:''}

    <h3 style="margin-top:20px;">Carpeta de Google Drive</h3>
    <p class="subtle">Contenido de la carpeta vinculada en la pestaña Expediente (fotos, Excel de revisión, etc.), para descarga directa.</p>
    ${renderCarpetaDrive(s, driveEstadoVal, driveArchivosVal, false)}

    <h3 style="margin-top:20px;">Autorización</h3>
    <p class="subtle">Sección 5.7. Las piezas autorizadas a cambio alimentan la regla GNP 1-3 = autosurtido obligatorio.</p>
    <table class="kv"><tbody>
      <tr><td>Estado de autorización</td><td><span class="badge ${s.estado_autorizacion==='autorizada'?'verde':s.estado_autorizacion==='rechazada'?'rojo':'ambar'}">${esc(LABEL_AUT[s.estado_autorizacion]||'Sin iniciar')}</span></td></tr>
      <tr><td>Piezas autorizadas a cambio</td><td>${s.piezas_autorizadas_cambio!=null?s.piezas_autorizadas_cambio:'—'}</td></tr>
      <tr><td>Ruta de refacciones aplicada</td><td>${esc(s.aseguradora_ruta_refacciones||'—')}<div class="subtle">${esc(s.aseguradora_regla_aplicada||'')}</div></td></tr>
      <tr><td>Autorizador</td><td>${esc(s.autorizador||'—')}</td></tr>
      <tr><td>Fecha envío / respuesta</td><td>${esc(s.autorizacion_fecha_envio||'—')} / ${esc(s.autorizacion_fecha_respuesta||'—')}</td></tr>
      <tr><td>Importe autorizado</td><td>${s.autorizacion_importe!=null?fmtMoney(s.autorizacion_importe):'—'}</td></tr>
      <tr><td>Restricciones</td><td>${esc(s.autorizacion_restricciones||'—')}</td></tr>
    </tbody></table>
    ${puedeValuacion?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormAutorizacion(${id})">Actualizar autorización</button></div>`:''}

    <h3 style="margin-top:20px;">Piezas no autorizadas / reautorización</h3>
    <p class="subtle">Sección 7 del proceso completo: cuando la evaluación regresa piezas no autorizadas, hay un plazo de 24h para mandar fotos editadas y pedirle al valuador que reconsidere, antes de soltar el expediente al equipo.</p>
    ${reautorizaciones.length===0?'<div class="empty">Sin solicitudes de reautorización registradas.</div>':`
    <table><thead><tr><th>Piezas no autorizadas</th><th>Plazo</th><th>Decisión</th><th></th></tr></thead><tbody>
    ${reautorizaciones.map(rc=>`<tr>
      <td>${esc(rc.pieza_operacion)}${rc.causa?`<div class="subtle">${esc(rc.causa)}</div>`:''}</td>
      <td>${rc.decision==='pendiente'?(rc.vencido?`<span class="badge rojo">Vencido (${fmtFechaHora(rc.fecha_limite)})</span>`:`<span class="badge ambar">Antes de ${fmtFechaHora(rc.fecha_limite)}</span>`):'—'}</td>
      <td><span class="badge ${rc.decision==='autorizado'?'verde':rc.decision==='rechazado'?'rojo':rc.decision==='parcial'?'ambar':'gris'}">${esc(rc.decision)}</span></td>
      <td>${puedeValuacion?`<button class="btn small secondary" onclick="abrirFormEditarComplemento(${rc.id})">Actualizar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeSolicitarReautorizacion?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevaReautorizacion(${id})">+ Solicitar reautorización</button></div>`:''}

    <h3 style="margin-top:20px;">Avisos al equipo</h3>
    <p class="subtle">Secciones 8-9 del proceso completo: reemplaza los correos que hoy manda Roberto para avisar del estado de los proveedores y para soltar el expediente ya completo.</p>
    <table class="kv"><tbody>
      <tr><td>Proveedores pendientes</td><td>${s.proveedores_aviso_pendiente_en?`<span class="badge verde">Avisado el ${esc(s.proveedores_aviso_pendiente_en.slice(0,16).replace('T',' '))}</span>`:(puedeSolicitarReautorizacion?`<button class="btn small secondary" onclick="avisarProveedoresPendientes(${id})">Avisar proveedores pendientes</button>`:'<span class="subtle">—</span>')}</td></tr>
      <tr><td>Expediente completo</td><td>${s.expediente_completo_enviado_en?`<span class="badge verde">Enviado el ${esc(s.expediente_completo_enviado_en.slice(0,16).replace('T',' '))}</span>`:(puedeSolicitarReautorizacion?`<button class="btn small" onclick="enviarExpedienteCompleto(${id})">Enviar expediente completo al equipo</button>`:'<span class="subtle">—</span>')}</td></tr>
    </tbody></table>`;
  } else if(state.subtabSiniestro==='produccion'){
    const puedeProduccion = currentUser && ['beto','orlando','vanessa','admin','jefe'].includes(currentUser.rol);
    // Pedido de Roberto (2-sep-2026): Alejandra también necesita poder subir la foto obligatoria de cada
    // etapa (llega a recibir fotos de los técnicos, o está presente en el taller), sin darle el resto de
    // permisos de producción (no debe poder cambiar estado/avance/técnico de la operación, eso lo dejamos
    // igual de restringido para beto/orlando/admin/jefe).
    const puedeFotosOperacion = puedeProduccion || (currentUser && currentUser.rol === 'atencion_cliente');
    // Propuesta Orlando/Vanessa/Beto: Daniela/Alejandra adjuntan la OT (papel escaneado o digital) desde
    // la pestaña Archivos con tipo "Orden de trabajo"; aqui se muestra de una vez para que Beto no tenga
    // que ir a buscarla a otra pestaña.
    const documentosOt = (await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+id)).filter(a=>a.tipo==='Orden de trabajo');
    const ots = await api('GET','/api/ordenes-trabajo?siniestro_id='+id);
    let operaciones = [];
    for(const ot of ots){ const ops = await api('GET','/api/ot-operaciones?ot_id='+ot.id); ops.forEach(op=>operaciones.push({op,ot})); }
    const complementosLista = await api('GET','/api/complementos?siniestro_id='+id);
    const retrabajosLista = await api('GET','/api/retrabajos?siniestro_id='+id);
    const LABEL_PROD = { programado:'Programado', mecanica:'Mecánica', en_laminado:'Hojalatería', preparacion:'Preparación', pintura:'Pintura', armado:'Armado', pulido:'Pulido', lavado:'Lavado', detenido:'Detenido', terminado:'Terminado' };
    const LABEL_OT = { borrador:'Borrador', emitida:'Emitida', actualizada:'Actualizada', suspendida:'Suspendida', terminada:'Terminada' };
    const LABEL_OP = { programado:'Programado', en_proceso:'En proceso', detenido:'Detenido', terminado:'Terminado' };
    const LABEL_DECISION = { pendiente:'Pendiente', autorizado:'Autorizado', rechazado:'Rechazado', parcial:'Parcial' };
    const LABEL_RETRABAJO = { abierto:'Abierto', en_correccion:'En corrección', reinspeccion:'Reinspección', cerrado:'Cerrado' };
    body = `
    <h3>Producción</h3>
    <h4>Documentos de OT adjuntos</h4>
    ${documentosOt.length===0?'<div class="empty">Sin documentos de OT adjuntos. Daniela o Alejandra pueden subir la foto o el PDF desde la pestaña "Archivos" con tipo "Orden de trabajo".</div>':`
    <table><thead><tr><th>Nombre</th><th>Fecha</th><th></th></tr></thead><tbody>
    ${documentosOt.map(a=>`<tr><td>${esc(a.nombre_original)}</td><td>${fmtFechaHora(a.creado_en)}</td><td><a class="link" href="/api/archivos/${a.id}/descargar?ver=1" target="_blank">Ver</a> · <a class="link" href="/api/archivos/${a.id}/descargar">Descargar</a> · <button class="btn small" onclick="FotosSC.compartirOt(${a.id}, '${esc(s.numero)}')">📤 WhatsApp</button></td></tr>`).join('')}
    </tbody></table>`}
    <table class="kv" style="margin-top:12px;"><tbody>
      <tr><td>Etapa de producción</td><td><span class="badge ${s.estado_produccion==='terminado'?'verde':s.estado_produccion==='detenido'?'rojo':'ambar'}">${esc(LABEL_PROD[s.estado_produccion]||'Sin iniciar')}</span></td></tr>
      <tr><td>Fecha de entrega prevista</td><td>${esc(s.fecha_entrega_prevista||'—')} ${s.entrega_compromiso_gnp?'<span class="badge rojo">Compromiso obligatorio GNP</span>':''}</td></tr>
    </tbody></table>
    ${puedeProduccion?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormEtapaProduccion(${id})">Actualizar etapa</button></div>`:''}

    <h4 style="margin-top:16px;">Órdenes de trabajo</h4>
    ${ots.length===0?'<div class="empty">Sin OT registradas.</div>':`
    <table><thead><tr><th>Número</th><th>Versión</th><th>Estado</th><th>Alcance</th><th></th></tr></thead><tbody>
    ${ots.map(ot=>`<tr>
      <td>${esc(ot.numero)}</td><td>${ot.version}</td>
      <td><span class="badge ${ot.estado==='terminada'?'verde':ot.estado==='suspendida'?'rojo':'ambar'}">${LABEL_OT[ot.estado]||ot.estado}</span></td>
      <td>${esc(ot.alcance||'—')}</td>
      <td>${puedeProduccion?`<button class="btn small secondary" onclick="abrirFormEditarOt(${ot.id})">Editar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeProduccion?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevaOt(${id})">+ Nueva OT</button></div>`:''}

    <h4 style="margin-top:16px;">Operaciones</h4>
    ${operaciones.length===0?'<div class="empty">Sin operaciones registradas.</div>':`
    <table><thead><tr><th>OT</th><th>Operación</th><th>Área</th><th>Técnico</th><th>Estado</th><th>Avance</th><th>Bloqueo</th><th></th></tr></thead><tbody>
    ${operaciones.map(o=>`<tr>
      <td>${esc(o.ot.numero)}</td>
      <td>${esc(o.op.descripcion)}${o.op.pieza?`<div class="subtle">${esc(o.op.pieza)}</div>`:''}</td>
      <td>${esc(o.op.area||'—')}</td>
      <td>${esc(o.op.tecnico||'—')}</td>
      <td><span class="badge ${o.op.estado==='terminado'?'verde':o.op.estado==='detenido'?'rojo':'ambar'}">${LABEL_OP[o.op.estado]||o.op.estado}</span></td>
      <td>${o.op.avance}%</td>
      <td>${esc(o.op.causa_bloqueo||'—')}</td>
      <td>
        ${puedeProduccion?`<button class="btn small secondary" onclick="abrirFormEditarOperacion(${o.op.id})">Editar</button>`:''}
        ${puedeFotosOperacion?`<button class="btn small secondary" onclick="abrirFotosOperacion(${o.op.id})">Fotos</button>`:''}
      </td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeProduccion && ots.length>0?`<div style="margin-top:8px;"><select id="opOtSel">${ots.map(ot=>`<option value="${ot.id}">OT ${esc(ot.numero)} v${ot.version}</option>`).join('')}</select> <button class="btn small" onclick="abrirFormNuevaOperacion()">+ Agregar operación</button></div>`:''}

    <h4 style="margin-top:16px;">Complementos por daño oculto</h4>
    ${complementosLista.length===0?'<div class="empty">Sin complementos registrados.</div>':`
    <table><thead><tr><th>Causa</th><th>Fecha</th><th>Decisión</th><th>Estado</th><th>Importe</th><th></th></tr></thead><tbody>
    ${complementosLista.map(c=>`<tr>
      <td>${esc(c.causa)}${c.pieza_operacion?`<div class="subtle">${esc(c.pieza_operacion)}</div>`:''}</td>
      <td>${esc(c.fecha||'—')}</td>
      <td><span class="badge ${c.decision==='autorizado'?'verde':c.decision==='rechazado'?'rojo':'ambar'}">${LABEL_DECISION[c.decision]||c.decision}</span></td>
      <td>${esc(c.estado)}</td>
      <td>${c.importe!=null?fmtMoney(c.importe):'—'}</td>
      <td>${puedeProduccion?`<button class="btn small secondary" onclick="abrirFormEditarComplemento(${c.id})">Editar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeProduccion?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevoComplemento(${id})">+ Agregar complemento</button></div>`:''}

    <h4 style="margin-top:16px;">Retrabajos</h4>
    ${retrabajosLista.length===0?'<div class="empty">Sin retrabajos registrados.</div>':`
    <table><thead><tr><th>Origen</th><th>Severidad</th><th>Responsable</th><th>Estado</th><th></th></tr></thead><tbody>
    ${retrabajosLista.map(r=>`<tr>
      <td>${esc(r.origen)}${r.correccion?`<div class="subtle">Corrección: ${esc(r.correccion)}</div>`:''}</td>
      <td><span class="badge ${r.severidad==='critica'?'rojo':r.severidad==='media'?'ambar':'gris'}">${esc(r.severidad)}</span></td>
      <td>${esc(r.responsable||'—')}</td>
      <td><span class="badge ${r.estado==='cerrado'?'verde':'ambar'}">${LABEL_RETRABAJO[r.estado]||r.estado}</span></td>
      <td>${puedeProduccion?`<button class="btn small secondary" onclick="abrirFormEditarRetrabajo(${r.id})">Editar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeProduccion?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevoRetrabajo(${id})">+ Agregar retrabajo</button></div>`:''}`;
  } else if(state.subtabSiniestro==='calidad'){
    const puedeCalidad = currentUser && ['beto','orlando','vanessa','admin','jefe'].includes(currentUser.rol);
    // Flujo de reparación (31-ago-2026), punto 5 autorizado por Roberto: "el checklist lo puede hacer
    // cualquiera de oficina" -- Beto sigue siendo el responsable principal, pero ya no es el único que
    // puede capturar los 7 rubros (a diferencia de "Actualizar estado de calidad", que sigue restringido).
    const puedeChecklist = currentUser && ['beto','orlando','atencion_cliente','operativo','vanessa','admin','jefe'].includes(currentUser.rol);
    const puedeEntregaDetalle = currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol);
    const puedeFiniquito = currentUser && ['atencion_cliente','admin','jefe'].includes(currentUser.rol);
    const checklist = await api('GET','/api/checklist-calidad?siniestro_id='+id);
    const revDigital = await api('GET','/api/calidad/'+id).catch(()=>({ puntos: [], tiene_ot:false })); // 12-nov-2026: checklist digital por OT
    const contestados = revDigital.puntos.filter(p => p.resultado);
    const LABEL_DIG = { cumple:['Cumple','verde'], no_cumple:['No cumple','rojo'], no_aplica:['No aplica','gris'] };
    const valesLista = await api('GET','/api/vales-pendientes?siniestro_id='+id+'&estado=todos').catch(()=>[]);
    const LABEL_CAL = { en_inspeccion:'En inspección', rechazado_a_retrabajo:'Rechazado a retrabajo', reinspeccion:'Reinspección', liberado:'Liberado' };
    const LABEL_RES = { pendiente:'Pendiente', aprobado:'Aprobado', rechazado:'Rechazado' };
    const LABEL_ENTREGA = { listo:'Listo', cita_confirmada:'Cita confirmada', entregado_con_observacion:'Entregado con observación', entregado:'Entregado' };
    const LABEL_FINIQUITO = { pendiente:'Pendiente', firmado:'Firmado', inconformidad_abierta:'Inconformidad abierta' };
    const LABEL_ENCUESTA = { pendiente:'Pendiente', enviada:'Enviada', respondida:'Respondida', no_solicitar:'No se pidió (inconforme en la entrega)' };
    body = `
    <h3>Control de calidad</h3>
    <table class="kv"><tbody>
      <tr><td>Estado de calidad</td><td><span class="badge ${s.estado_calidad==='liberado'?'verde':'ambar'}">${esc(LABEL_CAL[s.estado_calidad]||'Sin iniciar')}</span></td></tr>
    </tbody></table>
    ${puedeCalidad?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormEstadoCalidad(${id})">Actualizar estado de calidad</button></div>`:''}

    <h4 style="margin-top:16px;">Checklist de calidad ${revDigital.tiene_ot ? '(por OT)' : '(puntos generales; sin piezas de la OT)'}</h4>
    ${!contestados.length ? '<div class="empty">Todavía no se revisa.</div>' : `
    <p class="subtle" style="margin:0 0 6px;">Revisó ${esc(contestados[0].inspector_nombre || '—')} · ${esc(String(contestados[0].fecha || '').slice(0,16))}</p>
    <table><thead><tr><th>Punto</th><th>Resultado</th><th>Qué corregir</th></tr></thead><tbody>
    ${revDigital.puntos.map(p=>`<tr>
      <td style="${p.critico?'color:var(--danger,#c00000);font-weight:700;':''}">${esc(p.texto)}</td>
      <td>${p.resultado?`<span class="badge ${LABEL_DIG[p.resultado][1]}">${LABEL_DIG[p.resultado][0]}</span>`:'—'}</td>
      <td>${esc(p.observacion||'')}</td>
    </tr>`).join('')}
    </tbody></table>`}
    ${puedeChecklist?`<div style="margin-top:8px;"><button class="btn small" onclick="abrirRevisionCalidad(${id})">🔍 Revisar calidad</button></div>`:''}

    ${checklist.length===0?'':`<h4 style="margin-top:16px;">Checklist anterior (7 dimensiones)</h4>`}
    ${checklist.length===0?'':`
    <table><thead><tr><th>Dimensión</th><th>Resultado</th><th>Hallazgo</th><th>Inspector</th><th></th></tr></thead><tbody>
    ${checklist.map(c=>`<tr>
      <td>${esc(c.dimension)}</td>
      <td><span class="badge ${c.resultado==='aprobado'?'verde':c.resultado==='rechazado'?'rojo':'gris'}">${LABEL_RES[c.resultado]||c.resultado}</span></td>
      <td>${esc(c.hallazgo||'—')}</td>
      <td class="subtle">${esc(c.inspector_nombre||'—')}</td>
      <td>${puedeChecklist?`<button class="btn small secondary" onclick="abrirFormEditarChecklistCalidad(${c.id})">Editar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}

    <h3 style="margin-top:20px;">Entrega</h3>
    <table class="kv"><tbody>
      <tr><td>Fecha de entrega</td><td>${s.fecha_entrega_real?esc(s.fecha_entrega_real):'<span class="badge ambar">Sin registrar</span>'}</td></tr>
      <tr><td>Estado de entrega</td><td>${esc(LABEL_ENTREGA[s.estado_entrega]||'—')}</td></tr>
      <tr><td>Receptor</td><td>${esc(s.entrega_receptor||'—')} ${s.entrega_identificacion?('· '+esc(s.entrega_identificacion)):''}</td></tr>
      <tr><td>Kilometraje / combustible</td><td>${esc(s.entrega_kilometraje||'—')} ${s.entrega_combustible?('· '+esc(s.entrega_combustible)):''}</td></tr>
      <tr><td>Llaves entregadas</td><td>${s.entrega_llaves_entregadas?'Sí':'No'}</td></tr>
      <tr><td>Deducible informado (monto)</td><td>${s.deducible!=null?fmtMoney(s.deducible):'—'}</td></tr>
      <tr><td>¿Cubre deducible? (validado y en firme)</td><td>${s.cubre_deducible==null?'<span class="badge ambar">Sin validar con la aseguradora</span>':(s.cubre_deducible?'<span class="badge verde">Sí, en firme</span>':'<span class="badge gris">No</span>')}</td></tr>
      <tr><td>Deducible pagado y confirmado</td><td>${s.deducible_pagado_confirmado_en?`<span class="badge verde">Sí</span> · ${esc(s.deducible_pagado_confirmado_en)}`:'<span class="badge ambar">Aún no</span>'}</td></tr>
      ${s.aseguradora==='GNP'?`<tr><td>Encuesta GNP solicitada en el momento</td><td>${s.entrega_encuesta_gnp_solicitada?'<span class="badge verde">Sí</span>':'<span class="badge ambar">No</span>'}</td></tr>`:''}
      <tr><td>Observación</td><td>${esc(s.entrega_observacion||'—')}</td></tr>
    </tbody></table>
    <p class="subtle" style="margin-top:6px;">La fecha de entrega se registra con el botón "Registrar entrega" del encabezado. Aquí se captura el detalle (tabla 18 del documento maestro).</p>
    ${s.aseguradora==='GNP'?'<p class="subtle">Modificación 4 (GNP): el deducible debe quedar pagado y confirmado, idealmente un día antes de la entrega; además, pídele al cliente que revise su correo y conteste ahí mismo la encuesta de satisfacción — quien la contesta después, a solas, tiende a calificar peor.</p>':''}
    ${puedeEntregaDetalle?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormDetalleEntrega(${id})">Capturar detalle de entrega</button></div>`:''}

    <h3 style="margin-top:20px;">Finiquito y encuesta</h3>
    <table class="kv"><tbody>
      <tr><td>Finiquito</td><td><span class="badge ${s.finiquito_estado==='firmado'?'verde':s.finiquito_estado==='inconformidad_abierta'?'rojo':'ambar'}">${esc(LABEL_FINIQUITO[s.finiquito_estado]||'Pendiente')}</span> ${s.finiquito_fecha?('· '+esc(s.finiquito_fecha)):''}</td></tr>
      <tr><td>Observación de finiquito</td><td>${esc(s.finiquito_observacion||'—')}</td></tr>
      <tr><td>Encuesta</td><td>${esc(LABEL_ENCUESTA[s.encuesta_estado]||'Pendiente')} ${s.encuesta_calificacion!=null?('· calificación '+s.encuesta_calificacion):''}</td></tr>
      <tr><td>Comentarios de encuesta</td><td>${esc(s.encuesta_comentarios||'—')}</td></tr>
    </tbody></table>
    ${puedeFiniquito?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="abrirFormFiniquito(${id})">Actualizar finiquito / encuesta</button></div>`:''}

    <h3 style="margin-top:20px;">Seguimiento posventa</h3>
    <p class="subtle">Modificación 4: llamada de seguimiento 2-3 días después de la entrega (importa especialmente con MAPFRE, GNP y AFIRME, que envían encuesta de satisfacción al cliente).</p>
    <table class="kv"><tbody>
      <tr><td>Programado para</td><td>${esc(s.postventa_programada||'—')}</td></tr>
      <tr><td>Resultado del contacto</td><td>${s.postventa_resultado==='contactado'?'<span class="badge verde">Contactado</span>':s.postventa_resultado==='no_contesta'?'<span class="badge rojo">No contesta</span>':'<span class="badge ambar">Pendiente</span>'}${s.postventa_completada?' · '+esc(s.postventa_completada):''}</td></tr>
    </tbody></table>
    ${puedeFiniquito?`<div style="margin-top:8px;"><button class="btn small secondary" onclick="registrarPostventa(${id},'contactado')">Marcar contactado</button> <button class="btn small secondary" onclick="registrarPostventa(${id},'no_contesta')">Marcar no contesta</button></div>`:''}

    <h3 style="margin-top:20px;">Vales pendientes</h3>
    <p class="subtle">Lo que quedó pendiente al entregar (ej. una moldura). Mientras siga pendiente la unidad sale en "Entregadas con pendiente" y no se archiva.</p>
    ${valesLista.length===0?'<div class="empty">Sin vales pendientes registrados.</div>':`
    <table><thead><tr><th>Pieza pendiente</th><th>F. entrega vehículo</th><th>F. estimada llegada</th><th>Estado</th><th></th></tr></thead><tbody>
    ${valesLista.map(v=>`<tr>
      <td>${esc(v.pieza_pendiente)}${v.notas?`<div class="subtle">${esc(v.notas)}</div>`:''}</td>
      <td>${esc(v.fecha_entrega_vehiculo||'—')}</td>
      <td>${esc(v.fecha_estimada_llegada||'—')}</td>
      <td><span class="badge ${v.estado==='surtido'?'verde':v.estado==='cancelado'?'gris':'ambar'}">${esc(({ pendiente:'Pendiente', surtido:'Resuelto (instalado)', cancelado:'Cancelado' })[v.estado] || v.estado)}</span>${v.resuelto_en?`<div class="subtle">${esc(String(v.resuelto_en).slice(0,10))}</div>`:''}</td>
      <td>${v.estado==='pendiente'?`<button class="btn small" onclick="valeResolver(${v.id}, ${JSON.stringify(String(v.pieza_pendiente)).replace(/"/g, '&quot;')})">✅ Ya se instaló</button> <button class="btn small secondary" onclick="abrirFormEditarVale(${v.id})">Actualizar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    <div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevoVale(${id})">+ Registrar vale pendiente</button> <button class="btn small ghost" onclick="FotosSC.abrirSubirFotos(${id}, 'vale', { titulo:'Foto del vale' })">📷 Foto del vale</button></div>`;
  } else if(state.subtabSiniestro==='pedidos'){
    body = `<table><thead><tr><th>Pedido</th><th>F. creación</th><th>F. prevista</th><th>Estatus Inpart</th><th>Estatus operativo</th><th></th></tr></thead><tbody>
    ${peds.map(p=>`<tr><td>${esc(p.numero)}</td><td>${esc(p.fecha_creacion)}</td><td>${esc(p.fecha_prevista)}</td><td>${esc(p.estatus_inpart)}<div class="subtle" style="font-size:11px;">${p.estatus_inpart_actualizado_en?'Actualizado: '+fmtFechaHora(p.estatus_inpart_actualizado_en):'Sin fecha de última actualización de Inpart'}</div></td><td>
      <select onchange="cambiarEstatusOperativo(${p.id}, this.value, '${esc(p.estatus_operativo)}', this)">${ESTATUS_OPERATIVO.map(e=>`<option ${e===p.estatus_operativo?'selected':''}>${e}</option>`).join('')}</select>
    </td>
    <td><button class="btn small" onclick="abrirGenerador(${p.id})">Generar correo</button></td></tr>`).join('')}
    </tbody></table>
    ${peds.length===0?'<div class="empty">Este siniestro todavía no tiene pedidos.</div>':''}`;
  } else if(state.subtabSiniestro==='piezas'){
    let allz = [];
    for(const p of peds){ const zs = await api('GET','/api/piezas?pedido_id='+p.id); zs.forEach(z=>allz.push({z,p})); }
    const proveedoresNombre = {};
    (await api('GET','/api/proveedores')).forEach(pv=>{ proveedoresNombre[pv.id] = pv.razon_social; });
    const discrepancias = await api('GET','/api/discrepancias-proveedor?siniestro_id='+id);
    body = `<table><thead><tr><th>Pedido</th><th>Pieza</th><th>Proveedor</th><th>F. prometida</th><th>Estatus</th><th>Recepción</th><th></th></tr></thead><tbody>
    ${allz.map(o=>`<tr>
      <td>${esc(o.p.numero)}</td><td>${esc(o.z.descripcion)}${o.z.observaciones?`<div class="subtle">${esc(o.z.observaciones)}</div>`:''}</td>
      <td>${o.z.proveedor_id?esc(proveedoresNombre[o.z.proveedor_id]||('#'+o.z.proveedor_id)):'<span class="badge ambar">Por asignar</span>'}</td>
      <td>${esc(o.z.fecha_prometida||'')}</td>
      <td>${esc(etiquetaEstatusPieza(o.z.estatus))}</td>
      <td>${o.z.fecha_recepcion?fmtFechaHora(o.z.fecha_recepcion):'—'}</td>
      <td>
        ${!['Recibida físicamente','Cancelada'].includes(o.z.estatus)?`<button class="btn small secondary" onclick="marcarRecibida(${o.z.id})">Marcar recibida</button>`:''}
        <button class="btn small secondary" onclick="abrirFormIncidencia(${o.z.id})">Incidencia</button>
        <button class="btn small secondary" onclick="abrirFormEditarPieza(${o.z.id})">Editar</button>
      </td>
    </tr>`).join('')}
    </tbody></table>
    ${peds.length>0?`<div style="margin-top:10px"><select id="piezaPedidoSel">${peds.map(p=>`<option value="${p.id}">Pedido ${esc(p.numero)}</option>`).join('')}</select> <button class="btn small" onclick="abrirFormNuevaPieza()">+ Agregar pieza</button></div>`:'<div class="empty">Da de alta un pedido primero para poder agregar piezas.</div>'}
    <h4 style="margin-top:20px;">Discrepancias con proveedor</h4>
    <p class="subtle">Cuando un proveedor marca una pieza "entregada" en Impart sin haberla enviado (Modificación 2, 28-ago-2026): queda el respaldo de la fecha que marcó el sistema vs. la fecha real de llegada, para responder a la aseguradora.</p>
    ${discrepancias.length===0?'<div class="empty">Sin discrepancias registradas.</div>':`
    <table><thead><tr><th>Descripción</th><th>F. marcado entregado</th><th>F. real / no llegó</th><th>Correo avisado</th><th>Estado</th><th></th></tr></thead><tbody>
    ${discrepancias.map(d=>`<tr>
      <td>${esc(d.descripcion)}${d.proveedor_nombre?`<div class="subtle">${esc(d.proveedor_nombre)}</div>`:''}</td>
      <td>${esc(d.fecha_marcado_entregado||'—')}</td>
      <td>${d.no_llego?'<span class="badge rojo">No llegó</span>':esc(d.fecha_real_llegada||'—')}</td>
      <td>${esc(d.correo_enviado_en||'—')}</td>
      <td><span class="badge ${d.estado==='resuelta'?'verde':'ambar'}">${esc(d.estado)}</span></td>
      <td>${d.estado==='abierta'?`<button class="btn small secondary" onclick="abrirFormEditarDiscrepancia(${d.id})">Actualizar</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`}
    <div style="margin-top:8px;"><button class="btn small" onclick="abrirFormNuevaDiscrepancia(${id})">+ Registrar discrepancia</button></div>`;
  } else if(state.subtabSiniestro==='incidencias'){
    let todas = [];
    for(const p of peds){ const zs = await api('GET','/api/piezas?pedido_id='+p.id); for(const z of zs){ const incs = await api('GET','/api/incidencias?pieza_id='+z.id); incs.forEach(i=>todas.push({i,z,p})); } }
    body = todas.length===0?'<div class="empty">Sin incidencias registradas para este siniestro.</div>':`
    <table><thead><tr><th>Pieza</th><th>Tipo</th><th>Acción</th><th>Fecha compromiso</th><th>Estado</th><th>Resolución</th><th></th></tr></thead><tbody>
    ${todas.map(o=>`<tr>
      <td>${esc(o.z.descripcion)}</td><td>${esc(o.i.tipo)}</td><td>${esc(o.i.accion_solicitada||'—')}</td><td>${esc(o.i.fecha_compromiso||'—')}</td>
      <td><span class="badge ${o.i.estado==='abierta'?'rojo':o.i.estado==='resuelta'?'verde':'ambar'}">${esc(o.i.estado)}</span></td>
      <td>${esc(o.i.resolucion||'—')}</td>
      <td>${o.i.estado==='abierta'||o.i.estado==='en_proceso'?`<button class="btn small secondary" onclick="abrirFormResolverIncidencia(${o.i.id})">Resolver</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`;
  } else if(state.subtabSiniestro==='comunicaciones'){
    let todas = [];
    for(const p of peds){ const cs = await api('GET','/api/comunicaciones?pedido_id='+p.id); cs.forEach(c=>todas.push(c)); }
    body = `<table><thead><tr><th>Fecha</th><th>Asunto</th><th>Destinatario</th><th>Respuesta</th><th></th></tr></thead><tbody>
    ${todas.length===0?'<tr><td colspan="5" class="empty">Sin comunicaciones registradas.</td></tr>':todas.map(c=>`<tr>
      <td>${fmtFechaHora(c.fecha_envio)}</td><td>${esc(c.asunto)}</td><td>${esc(c.destinatarios)}</td>
      <td>${c.respuesta_texto?esc(c.respuesta_texto):'<span class="badge ambar">Pendiente</span>'}</td>
      <td>${!c.respuesta_texto?`<button class="btn small secondary" onclick="abrirFormRespuesta(${c.id})">Registrar respuesta</button>`:''}</td>
    </tr>`).join('')}
    </tbody></table>`;
  } else if(state.subtabSiniestro==='fotos'){
    // Fotos de la unidad (4-nov-2026): recepción y avance por etapa, visibles y descargables para todos -- ver public/fotos.js.
    body = await FotosSC.renderFotosSiniestro(id);
  } else if(state.subtabSiniestro==='archivos'){
    const archivos = await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+id);
    const papelera = await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+id+'&incluir_eliminados=1');
    const enPapelera = papelera.filter(a=>a.eliminado);
    body = `<table><thead><tr><th>Tipo</th><th>Nombre</th><th>Versión</th><th>Fecha</th><th></th></tr></thead><tbody>
    ${archivos.length===0?'<tr><td colspan="5" class="empty">Sin archivos.</td></tr>':archivos.map(a=>`<tr><td>${esc(a.tipo)}</td><td>${esc(a.nombre_original)}</td><td>v${a.version}</td><td>${fmtFechaHora(a.creado_en)}</td><td>
      <a class="link" href="/api/archivos/${a.id}/descargar" target="_blank">Descargar</a>
      <button class="btn small secondary" onclick="abrirFormSustituirArchivo(${a.id})">Sustituir</button>
      <button class="btn small danger" onclick="eliminarArchivo(${a.id})">Eliminar</button>
    </td></tr>`).join('')}
    </tbody></table>
    <form id="formArchivo" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;" onsubmit="return subirArchivo(event, ${id})">
      <input type="file" id="archivoInput" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.xlsx,.xls,.csv" required>
      <select id="archivoTipo"><option>Evidencia</option><option>Valuación</option><option>Orden de trabajo</option><option>Comparativo</option><option>Pedido</option><option value="orden_admision">Orden de admisión</option><option value="inventario_fisico">Inventario físico/fotográfico</option><option value="presupuesto_autosurtido">Presupuesto autosurtido (Excel)</option></select>
      <button class="btn small" type="submit">Subir archivo real</button>
    </form>
    ${enPapelera.length>0?`<h4 style="margin-top:16px;">Papelera (${enPapelera.length})</h4>
    <table><thead><tr><th>Nombre</th><th>Eliminado</th><th></th></tr></thead><tbody>
    ${enPapelera.map(a=>`<tr><td>${esc(a.nombre_original)}</td><td>${fmtFechaHora(a.eliminado_en)}</td><td><button class="btn small secondary" onclick="restaurarArchivo(${a.id})">Restaurar</button></td></tr>`).join('')}
    </tbody></table>`:''}`;
  } else if(state.subtabSiniestro==='timeline'){
    const eventos = await api('GET','/api/auditoria?entidad_tipo=siniestro&entidad_id='+id);
    let pedEventos = [];
    for(const p of peds){ const e = await api('GET','/api/auditoria?entidad_tipo=pedido&entidad_id='+p.id); pedEventos.push(...e); }
    const todos = [...eventos, ...pedEventos].sort((a,b)=> b.id - a.id);
    body = todos.length===0?'<div class="empty">Sin eventos.</div>':`<ul class="timeline">${todos.map(e=>`<li><b>${fmtFechaHora(e.fecha)}</b> — ${esc(LABEL_ACCION[e.accion]||e.accion)}${e.campo?` (${esc(LABEL_CAMPO[e.campo]||e.campo)}: ${esc(e.valor_anterior)} → ${esc(e.valor_nuevo)})`:e.valor_nuevo?': '+esc(e.valor_nuevo):''} <span class="subtle">(${esc(e.usuario_nombre)})</span></li>`).join('')}</ul>`;
  }

  const puedeCerrar = currentUser && ['operativo','jefe','admin'].includes(currentUser.rol);
  const puedeEntregar = currentUser && (['operativo','atencion_cliente','admin'].includes(currentUser.rol) || currentUser.rol_base === 'operativo');
  const puedeNoReparar = currentUser && ROLES_NO_REPARAR.includes(currentUser.rol); // 27-nov-2026
  return `
  <button class="btn ghost small no-print" onclick="goTo(state.origenSiniestro||'inicio')">← Volver</button>
  <div class="section" style="margin-top:10px;">
    ${s.completo===0?`<div class="banner ambar">Este siniestro está <b>Pendiente de completar</b> (faltan vehículo o placas). <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${s.id})">Completar datos</button></div>`:''}
    ${s.estatus_general==='Cerrado'?`<div class="banner verde">Siniestro cerrado.</div>`:''}
    ${s.estatus_general==='No reparar'?`<div class="banner rojo">🚫 <b>No se repara</b>${s.no_reparar_por ? ' · lo marcó ' + esc(s.no_reparar_por) : ''}${s.no_reparar_en ? ' el ' + esc(fechaCorta(s.no_reparar_en)) : ''}<br>Motivo: ${esc(s.no_reparar_motivo || '')}
      ${puedeCerrar ? ` <button class="btn small secondary no-print" onclick="regresarAProceso(${s.id})">Regresar a proceso</button>` : ''}</div>`:''}
    ${s.estatus_general==='Archivada'?`<div class="banner ambar">📦 <b>Archivada</b> · Motivo: ${esc(s.archivado_motivo || '')}
      ${puedeCerrar ? ` <button class="btn small secondary no-print" onclick="regresarAProceso(${s.id})">Regresar a proceso</button>` : ''}</div>`:''}
    ${archivadaSinMotivo(s)?`<div class="banner ambar">📦 <b>Archivada sin motivo.</b> ${puedeCerrar ? `<button class="btn small no-print" onclick="abrirArchivar(${s.id})">Poner motivo</button> <button class="btn small secondary no-print" onclick="regresarAProceso(${s.id})">Regresar a proceso</button>` : 'Dani o Roberto deben ponerle el motivo.'}</div>`:''}
    ${faltaDeducible(s) && !s.archivado && (s.estado_produccion === 'terminado' || s.estado_calidad === 'liberado') ? `<div class="banner rojo">💰 <b>Falta cobrar el deducible.</b> Sin confirmar el pago no se puede registrar la entrega.
      ${currentUser && ['atencion_cliente','beto','admin','jefe'].includes(currentUser.rol) ? `<button class="btn small no-print" onclick="deducibleConfirmar(${s.id})">Ya pagó</button>` : ''}
      ${currentUser && currentUser.rol === 'admin' ? `<button class="btn small secondary no-print" onclick="deducibleExcepcion(${s.id})">Autorizar sin pago</button>` : ''}</div>` : ''}
    ${s.deducible_excepcion_motivo ? `<div class="banner ambar">💰 ${esc(s.deducible_excepcion_por || 'Roberto')} autorizó entregar sin el deducible pagado: ${esc(s.deducible_excepcion_motivo)}</div>` : ''}
    ${s.volante_origen && !s.volante_confirmado_en ? `<div class="banner ambar">📄 <b>Alta por volante (${esc(s.volante_origen)})</b> · datos por confirmar${s.volante_vigencia ? ' · volante vigente hasta ' + esc(String(s.volante_vigencia).slice(0,10)) : ''}<br><span style="font-size:13px;">${esc(VOLANTE_EXPLICACION)}</span> <button class="btn small secondary no-print" onclick="volanteConfirmar(${s.id})">Confirmar datos</button></div>` : ''}
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;">
      <div>
        <h2 style="margin-bottom:2px;">Siniestro ${esc(s.numero)} <span class="badge azul">${esc(s.aseguradora)}</span> <span class="badge ${s.estatus_general==='Cerrado'?'verde':'gris'}">${esc(s.estatus_general)}</span></h2>
        <p class="subtle">${esc(s.vehiculo||'')} ${esc(s.anio_modelo||'')} · Placas ${esc(s.placas||'')} · Ingreso: ${esc(s.fecha_ingreso||'')} · Responsable: ${esc(s.responsable||'')}</p>
        ${s.cliente_nombre?`<p class="subtle">Cliente: ${esc(s.cliente_nombre)}${s.cliente_telefono?' · '+esc(s.cliente_telefono):''}${s.etapa_actual?' · Etapa: '+esc(s.etapa_actual):''}</p>`:''}
        <p class="subtle">Entrega de unidad: ${s.fecha_entrega_real?esc(s.fecha_entrega_real):'<span class="badge ambar">Sin registrar</span>'}</p>
        <p class="subtle">Fecha de entrega prometida: ${s.fecha_entrega_prevista?`<b>${esc(s.fecha_entrega_prevista)}</b>`:'<span class="badge ambar">Sin capturar</span>'}
          ${!s.fecha_entrega_real && currentUser && (s.fecha_entrega_prevista ? ['operativo','admin','jefe'] : ['beto','atencion_cliente','operativo','orlando','vanessa','admin','jefe']).includes(currentUser.rol)
            ? `<button class="btn small secondary no-print" onclick="abrirFormFechaEntrega(${s.id})">${s.fecha_entrega_prevista?'Cambiar fecha':'Capturar fecha'}</button>`:''}</p>
        <p class="subtle" style="margin-top:4px;">${renderSemaforo(s.semaforo)}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;">
        ${puedeEntregar && s.estatus_general!=='Cerrado'?`<button class="btn small secondary" onclick="abrirFormEntrega(${s.id}, '${esc(String(s.fecha_entrega_real || '').slice(0, 10))}')">${s.fecha_entrega_real?'Editar entrega':'Registrar entrega'}</button>`:''}
        ${puedeCerrar && s.estatus_general!=='Cerrado' && s.estatus_general!=='No reparar' && s.estatus_general!=='Archivada'?`<button class="btn small" onclick="intentarCerrarSiniestro(${s.id})">Cerrar siniestro</button>`:''}
        ${puedeNoReparar && !s.archivado && s.estatus_general!=='Cerrado' && !s.fecha_entrega_real?`<button class="btn small ghost no-print" onclick="abrirNoReparar(${s.id})">🚫 No reparar</button>`:''}
        ${puedeCerrar && !s.archivado && s.estatus_general!=='Cerrado' && !s.fecha_entrega_real?`<button class="btn small ghost no-print" onclick="abrirArchivar(${s.id})">📦 Archivar</button>`:''}
        <button class="btn small secondary" onclick="abrirFormEditarSiniestro(${s.id})">Editar</button>
      </div>
    </div>
  </div>
  <div class="tabs-sub no-print">${subtabs.map(t=>`<button class="${state.subtabSiniestro===t[0]?'active':''}" onclick="setSubtabSiniestro('${t[0]}')">${t[1]}</button>`).join('')}</div>
  <div class="section">${body}</div>`;
}
// 29-dic-2026: ya no hay camino corto. "Registrar entrega" abre el mismo paso a paso que usa Alejandra; esta ventana
// queda solo para corregir la fecha (o agregar un vale) de una unidad que ya estaba entregada.
function abrirFormEntrega(siniestroId, fechaActual){
  if(!fechaActual) return aleEntregar(siniestroId);
  showModal(`
    <h3>Editar entrega de la unidad</h3>
    <div class="field"><label>Fecha de entrega</label><input id="fent_fecha" type="date" value="${esc(fechaActual)}"></div>
    <div class="field"><label>¿Quedó algo pendiente con vale? (opcional)</label><input id="fent_vale" placeholder="Ej. instalar moldura central de fascia trasera"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEntrega(${siniestroId})">Guardar</button></div>
  `);
}
// Falta confirmar el deducible (misma regla que server/deducibleEntrega.js).
const faltaDeducible = s => Number(s.deducible_aplica) === 1 && !s.fecha_entrega_real && !s.deducible_pagado_confirmado_en && !s.deducible_excepcion_motivo;
async function deducibleConfirmar(id){
  if(!confirm('¿Ya viste el comprobante y el deducible está pagado?')) return;
  try{ await api('PATCH', '/api/siniestros/' + id, { deducible_pagado_confirmado_en: hoyLocalISO() }); toast('Deducible confirmado.', 'success'); render(); }catch(e){}
}
function deducibleExcepcion(id){
  showModal(`<h3 style="margin-top:0;">Entregar sin deducible pagado</h3><p class="subtle" style="margin-top:0;">Queda guardado que lo autorizaste y por qué.</p>
    <div class="field"><label>Motivo</label><textarea id="ded_motivo" rows="3" maxlength="300" placeholder="Ej. paga el viernes por transferencia"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarDeducibleExcepcion(${id})">Autorizar entrega</button></div>`);
}
async function guardarDeducibleExcepcion(id){
  try{ await api('POST', `/api/siniestros/${id}/deducible-excepcion`, { motivo: (document.getElementById('ded_motivo') || {}).value || '' });
    closeModal(); toast('Autorizado. Ya se puede registrar la entrega.', 'success'); render(); }catch(e){}
}
async function guardarEntrega(siniestroId){
  const fecha = document.getElementById('fent_fecha').value;
  if(!fecha){ toast('Indica la fecha de entrega.', 'error'); return; }
  try{
    await api('PATCH', `/api/siniestros/${siniestroId}/entrega`, { fecha_entrega_real: fecha });
    const vale = (document.getElementById('fent_vale').value || '').trim(); // 18-nov-2026
    if(vale) await api('POST', '/api/vales-pendientes', { siniestro_id: siniestroId, pieza_pendiente: vale, fecha_entrega_vehiculo: fecha });
    toast(vale ? 'Entrega registrada con vale pendiente.' : 'Entrega registrada.', 'success');
    closeModal(); render();
  }catch(e){}
}
// Proceso_Completo_Servicio_Cristian.docx (sección 2): "Alejandra elabora un inventario manual del
// vehículo y se lo entrega al cliente" -- se genera ya llenado con lo capturado en admisión (kilometraje,
// combustible, llaves, pertenencias) en una ventana limpia para imprimir/firmar, en vez de escribirlo a
// mano aparte. Esto es evidencia adicional; el requisito de subir el inventario ya existía (tipo
// 'inventario_fisico' en Archivos) y sigue igual.
async function imprimirInventarioFisico(siniestroId){
  const s = await api('GET','/api/siniestros/'+siniestroId);
  const hoy = new Date().toLocaleString('es-MX');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inventario físico — ${esc(s.numero)}</title>
    <style>
      body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#111;}
      h1{font-size:18px;margin-bottom:4px;} h2{font-size:14px;color:#444;margin-top:0;}
      table{width:100%;border-collapse:collapse;margin-top:16px;}
      td,th{border:1px solid #ccc;padding:8px;text-align:left;font-size:13px;}
      th{background:#f2f2f2;width:35%;}
      .firma{margin-top:60px;display:flex;justify-content:space-between;}
      .firma div{width:45%;border-top:1px solid #333;text-align:center;padding-top:6px;font-size:12px;}
    </style></head><body>
    <h1>Servicio Cristian — Inventario físico de recepción</h1>
    <h2>Generado ${esc(hoy)}</h2>
    <table>
      <tr><th>Siniestro</th><td>${esc(s.numero)} · ${esc(s.aseguradora)}</td></tr>
      <tr><th>Vehículo</th><td>${esc(s.vehiculo||'—')} ${s.anio_modelo?('· '+esc(s.anio_modelo)):''}</td></tr>
      <tr><th>Placas / VIN</th><td>${esc(s.placas||'—')} ${s.vin?('· VIN '+esc(s.vin)):''}</td></tr>
      <tr><th>Tipo de ingreso</th><td>${s.ingreso_tipo==='grua'?'Grúa (no circula)':s.ingreso_tipo==='circulando'?'Circulando':s.ingreso_tipo==='permanece'?'Se queda todo el proceso':'Sin definir'}</td></tr>
      <tr><th>Fecha de admisión</th><td>${esc(s.fecha_admision||'—')}</td></tr>
      <tr><th>Kilometraje</th><td>${esc(s.kilometraje||'—')}</td></tr>
      <tr><th>Nivel de combustible</th><td>${esc(s.combustible_nivel||'—')}</td></tr>
      <tr><th>Llaves entregadas</th><td>${s.llaves_entregadas?'Sí':'No'}</td></tr>
      ${s.requiere_dado_seguridad?`<tr><th>Dado de seguridad</th><td>${s.dado_seguridad_colocado?'Colocado':'Pendiente de colocar'}</td></tr>`:''}
      <tr><th>Pertenencias dentro del vehículo</th><td>${esc(s.pertenencias||'Sin pertenencias registradas')}</td></tr>
    </table>
    <div class="firma">
      <div>Firma del cliente</div>
      <div>Firma de Servicio Cristian</div>
    </div>
    </body></html>`;
  const ventana = window.open('', '_blank', 'width=800,height=900');
  if(!ventana){ toast('El navegador bloqueó la ventana de impresión; permite pop-ups para este sitio.', 'warn'); return; }
  ventana.document.write(html);
  ventana.document.close();
  ventana.focus();
  setTimeout(()=>ventana.print(), 300);
}
// Documento de Alejandra (2-sep-2026): "Operador de grúa"/"Hora de grúa" solo se piden si la unidad
// llega en horario hábil (L-V 9:00-18:00, sábado 9:00-14:00, domingo cerrado).
function dentroHorarioHabilGrua(){
  const d = new Date();
  const dia = d.getDay(); // 0=domingo ... 6=sábado
  const hora = d.getHours() + d.getMinutes()/60;
  if(dia === 0) return false;
  if(dia === 6) return hora >= 9 && hora < 14;
  return dia >= 1 && dia <= 5 && hora >= 9 && hora < 18;
}
function abrirFormAdmision(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    const dadoValor = !s.requiere_dado_seguridad ? 'no_lleva' : (s.dado_seguridad_colocado ? 'si' : 'no');
    const mostrarGrua = s.ingreso_tipo === 'grua' && dentroHorarioHabilGrua();
    showModal(`
      <h3>Recepción y admisión</h3>
      <div class="row-flex">
        <div class="field"><label>Ingreso</label><select id="fad_ingreso_tipo">
          <option value="" ${!s.ingreso_tipo?'selected':''}>Sin definir</option>
          <option value="circulando" ${s.ingreso_tipo==='circulando'?'selected':''}>Circulando</option>
          <option value="grua" ${s.ingreso_tipo==='grua'?'selected':''}>Grúa</option>
          <option value="permanece" ${s.ingreso_tipo==='permanece'?'selected':''}>Se queda todo el proceso</option>
        </select></div>
        <div class="field"><label>¿Es seguro que circule?</label><select id="fad_ingreso_seguro">
          <option value="" ${s.ingreso_seguro===null||s.ingreso_seguro===undefined?'selected':''}>Sin definir</option>
          <option value="1" ${s.ingreso_seguro===1?'selected':''}>Sí</option>
          <option value="0" ${s.ingreso_seguro===0?'selected':''}>No</option>
        </select></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Cita</label><input id="fad_cita_fecha" type="date" value="${esc(s.cita_fecha||'')}"></div>
        <div class="field"><label>Fecha de admisión</label>${s.fecha_admision
          ? `<div>${esc(s.fecha_admision)} <span class="subtle">(ya registrada)</span></div>`
          : `<button type="button" class="btn small secondary" onclick="marcarFechaAdmisionHoy(${siniestroId})">Marcar como recibido hoy</button>`}</div>
      </div>
      <div class="row-flex" id="fad_grua_wrap" style="display:${mostrarGrua?'flex':'none'}">
        <div class="field"><label>Operador de grúa</label><input id="fad_grua_operador" value="${esc(s.grua_operador||'')}"></div>
        <div class="field"><label>Hora de grúa</label><input id="fad_grua_hora" type="time" value="${esc(s.grua_hora||'')}"></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Kilometraje</label><input id="fad_kilometraje" value="${esc(s.kilometraje||'')}"></div>
        <div class="field"><label>Nivel de combustible</label><input id="fad_combustible" value="${esc(s.combustible_nivel||'')}" placeholder="Ej. 1/2"></div>
      </div>
      <div class="field"><label>Dado de seguridad</label><select id="fad_dado_seguridad">
        <option value="no_lleva" ${dadoValor==='no_lleva'?'selected':''}>No lleva</option>
        <option value="si" ${dadoValor==='si'?'selected':''}>Sí (colocado)</option>
        <option value="no" ${dadoValor==='no'?'selected':''}>No (falta colocar)</option>
      </select></div>
      <div class="field"><label>Pertenencias del vehículo</label><textarea id="fad_pertenencias">${esc(s.pertenencias||'')}</textarea></div>
      <div class="field"><label>Estado de admisión</label><select id="fad_estado_admision" onchange="document.getElementById('fad_motivo_wrap').style.display=(this.value==='condicionado'||this.value==='no_admitido')?'block':'none'">
        <option value="" ${!s.estado_admision?'selected':''}>Pendiente</option>
        <option value="admitido" ${s.estado_admision==='admitido'?'selected':''}>Admitido</option>
        <option value="condicionado" ${s.estado_admision==='condicionado'?'selected':''}>Condicionado por faltante</option>
        <option value="no_admitido" ${s.estado_admision==='no_admitido'?'selected':''}>No admitido</option>
      </select></div>
      <div id="fad_motivo_wrap" class="field" style="display:${['condicionado','no_admitido'].includes(s.estado_admision)?'block':'none'}"><label>Motivo</label><textarea id="fad_motivo_admision">${esc(s.motivo_admision||'')}</textarea></div>
      <div class="field"><label><input id="fad_whatsapp" type="checkbox" ${s.grupo_whatsapp_creado?'checked':''}> Grupo de WhatsApp ya creado</label></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarAdmision(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function marcarFechaAdmisionHoy(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { fecha_admision: new Date().toISOString().slice(0,10) });
    toast('Fecha de admisión registrada.', 'success');
    abrirFormAdmision(siniestroId);
  }catch(e){}
}
async function guardarAdmision(siniestroId){
  const dadoSeguridad = document.getElementById('fad_dado_seguridad').value;
  const payload = {
    ingreso_tipo: document.getElementById('fad_ingreso_tipo').value,
    ingreso_seguro: document.getElementById('fad_ingreso_seguro').value === '' ? null : Number(document.getElementById('fad_ingreso_seguro').value),
    cita_fecha: document.getElementById('fad_cita_fecha').value,
    grua_operador: document.getElementById('fad_grua_operador') ? document.getElementById('fad_grua_operador').value : '',
    grua_hora: document.getElementById('fad_grua_hora') ? document.getElementById('fad_grua_hora').value : '',
    kilometraje: document.getElementById('fad_kilometraje').value,
    combustible_nivel: document.getElementById('fad_combustible').value,
    // Dado de seguridad (documento de Alejandra, 2-sep-2026): 1 campo de 3 opciones en la pantalla, que
    // aquí se traduce a las 2 columnas reales que ya existían (requiere_dado_seguridad + dado_seguridad_colocado).
    requiere_dado_seguridad: dadoSeguridad === 'no_lleva' ? 0 : 1,
    dado_seguridad_colocado: dadoSeguridad === 'si' ? 1 : 0,
    pertenencias: document.getElementById('fad_pertenencias').value,
    estado_admision: document.getElementById('fad_estado_admision').value,
    motivo_admision: document.getElementById('fad_motivo_admision').value,
    grupo_whatsapp_creado: document.getElementById('fad_whatsapp').checked ? 1 : 0
  };
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, payload);
    toast('Admisión actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

// Reactivación simplificada (28-sep-2026, autorizado por Roberto): dos acciones de un clic para el
// primer nivel de adopción de Orlando -- "Pendiente de revisión -> Revisado" y, aparte, "Requiere
// desarme" (un valor más de estado_revision_tecnica, NO relacionado con la tabla `complementos` que se
// usa en Producción/Valuación -- Roberto fue explícito: son situaciones distintas y no se fusionan).
// El formulario completo (abrirFormRevisionTecnica, más abajo) sigue existiendo tal cual para riesgo de
// seguridad, evidencia y tipo de reparación, disponible cuando Orlando lo necesite.
async function marcarRevisionTerminada(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { estado_revision_tecnica:'revision_terminada' });
    toast('Revisión marcada como terminada.', 'success');
    render();
  }catch(e){}
}
async function marcarRequiereDesarme(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { estado_revision_tecnica:'requiere_desarme' });
    toast('Marcado como "requiere desarme".', 'success');
    render();
  }catch(e){}
}
function abrirFormRevisionTecnica(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Revisión técnica</h3>
      <div class="field"><label>Estado de revisión</label><select id="frt_estado">
        <option value="" ${!s.estado_revision_tecnica?'selected':''}>Sin iniciar</option>
        <option value="en_revision" ${s.estado_revision_tecnica==='en_revision'?'selected':''}>En revisión</option>
        <option value="requiere_desarme" ${s.estado_revision_tecnica==='requiere_desarme'?'selected':''}>Requiere desarme</option>
        <option value="revision_terminada" ${s.estado_revision_tecnica==='revision_terminada'?'selected':''}>Revisión terminada</option>
      </select></div>
      <div class="field"><label>Estado de evidencia</label><select id="frt_evidencia">
        <option value="" ${!s.estado_evidencia?'selected':''}>Sin definir</option>
        <option value="evidencia_completa" ${s.estado_evidencia==='evidencia_completa'?'selected':''}>Evidencia completa</option>
        <option value="desarme_parcial" ${s.estado_evidencia==='desarme_parcial'?'selected':''}>Desarme parcial</option>
        ${s.estado_evidencia==='dano_oculto_detectado'?`<option value="dano_oculto_detectado" selected>Daño oculto detectado (valor anterior -- ya no se puede volver a elegir aquí)</option>`:''}
      </select></div>
      <!-- Corrección de Orlando (documento PORTAL SC, 8-sep-2026): "la opción de daño oculto en este panel,
           cómo aplicaría? se supone que un daño oculto es durante la reparación que requiera mandar
           evidencia autorizable a la aseguradora -- favor de eliminar de este listado, y colocarla en el
           lugar correcto: durante el proceso de producción." Esa opción correcta ya existe -- el botón
           "+ Agregar complemento" (daño oculto) de la sección de Producción, visible solo para quien
           puede capturar producción, que registra causa/fecha/pieza/importe/impacto y sigue el flujo real
           de complementos hacia la aseguradora. Aquí, en Revisión técnica (captura inicial de Orlando),
           ya no se puede ELEGIR "Daño oculto detectado" -- si un expediente antiguo ya lo tenía guardado,
           se sigue mostrando (no se pierde el dato), pero no puede volver a seleccionarse.
      <div class="field"><label>¿Riesgo de seguridad (vehículo no seguro)?</label><select id="frt_riesgo" onchange="document.getElementById('frt_riesgo_motivo_wrap').style.display=this.value==='1'?'block':'none'">
        <option value="0" ${!s.riesgo_seguridad?'selected':''}>No</option>
        <option value="1" ${s.riesgo_seguridad?'selected':''}>Sí</option>
      </select></div>
      <div id="frt_riesgo_motivo_wrap" class="field" style="display:${s.riesgo_seguridad?'block':'none'}"><label>Motivo técnico del riesgo</label><textarea id="frt_riesgo_motivo">${esc(s.riesgo_seguridad_motivo||'')}</textarea></div>
      <div class="field"><label>Tipo reparación</label><select id="frt_tipo_reparacion">
        <option value="" ${!s.tipo_reparacion?'selected':''}>Sin definir</option>
        <option value="TRADICIONAL" ${s.tipo_reparacion==='TRADICIONAL'?'selected':''}>Tradicional</option>
        <option value="EXPRES" ${s.tipo_reparacion==='EXPRES'?'selected':''}>Exprés</option>
        <option value="AUTO_SURTIDO" ${s.tipo_reparacion==='AUTO_SURTIDO'?'selected':''}>Auto surtido</option>
        <option value="BDEO" ${s.tipo_reparacion==='BDEO'?'selected':''}>BDEO</option>
        <option value="PDD" ${s.tipo_reparacion==='PDD'?'selected':''}>PDD</option>
        <option value="CE" ${s.tipo_reparacion==='CE'?'selected':''}>CE</option>
      </select></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarRevisionTecnica(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarRevisionTecnica(siniestroId){
  const payload = {
    estado_revision_tecnica: document.getElementById('frt_estado').value,
    estado_evidencia: document.getElementById('frt_evidencia').value,
    riesgo_seguridad: Number(document.getElementById('frt_riesgo').value),
    riesgo_seguridad_motivo: document.getElementById('frt_riesgo_motivo').value,
    tipo_reparacion: document.getElementById('frt_tipo_reparacion').value
  };
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, payload);
    toast('Revisión técnica actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

async function abrirFormNuevoHallazgo(siniestroId){
  const archivos = await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+siniestroId);
  showModal(`
    <h3>Agregar hallazgo</h3>
    <div class="row-flex">
      <div class="field"><label>Zona / pieza</label><input id="fh_zona" placeholder="Ej. puerta delantera derecha"></div>
      <div class="field"><label>Tipo de daño</label><input id="fh_tipo"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Visibilidad</label><select id="fh_visibilidad"><option value="visible">Visible</option><option value="oculto">Oculto</option></select></div>
      <div class="field"><label>¿Relacionado con el siniestro?</label><select id="fh_relacionado"><option value="1">Sí</option><option value="0">No</option></select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Severidad</label><input id="fh_severidad" placeholder="Leve / media / severa"></div>
      <div class="field"><label>Operación preliminar</label><input id="fh_operacion"></div>
    </div>
    <div class="field"><label>Foto asociada (opcional, ya subida en Archivos)</label><select id="fh_archivo">
      <option value="">Sin foto</option>
      ${archivos.map(a=>`<option value="${a.id}">${esc(a.nombre_original)}</option>`).join('')}
    </select></div>
    <div class="field"><label>Observaciones</label><textarea id="fh_observaciones"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoHallazgo(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoHallazgo(siniestroId){
  const zona = document.getElementById('fh_zona').value.trim();
  if(!zona){ toast('Indica la zona o pieza afectada.', 'error'); return; }
  try{
    await api('POST','/api/danos-evidencia', {
      siniestro_id: siniestroId, zona_pieza: zona, tipo_dano: document.getElementById('fh_tipo').value,
      visibilidad: document.getElementById('fh_visibilidad').value, relacionado: Number(document.getElementById('fh_relacionado').value),
      severidad: document.getElementById('fh_severidad').value, operacion_preliminar: document.getElementById('fh_operacion').value,
      archivo_id: document.getElementById('fh_archivo').value || null, observaciones: document.getElementById('fh_observaciones').value
    });
    toast('Hallazgo agregado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarHallazgo(hallazgoId){
  const todos = await api('GET','/api/danos-evidencia');
  const h = todos.find(x=>x.id===hallazgoId);
  if(!h){ toast('Hallazgo no encontrado.', 'error'); return; }
  const archivos = await api('GET','/api/archivos?entidad_tipo=siniestro&entidad_id='+h.siniestro_id);
  showModal(`
    <h3>Editar hallazgo</h3>
    <div class="row-flex">
      <div class="field"><label>Zona / pieza</label><input id="fhe_zona" value="${esc(h.zona_pieza)}"></div>
      <div class="field"><label>Tipo de daño</label><input id="fhe_tipo" value="${esc(h.tipo_dano||'')}"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Visibilidad</label><select id="fhe_visibilidad">
        <option value="visible" ${h.visibilidad==='visible'?'selected':''}>Visible</option>
        <option value="oculto" ${h.visibilidad==='oculto'?'selected':''}>Oculto</option>
      </select></div>
      <div class="field"><label>¿Relacionado?</label><select id="fhe_relacionado">
        <option value="1" ${h.relacionado?'selected':''}>Sí</option>
        <option value="0" ${!h.relacionado?'selected':''}>No</option>
      </select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Severidad</label><input id="fhe_severidad" value="${esc(h.severidad||'')}"></div>
      <div class="field"><label>Operación preliminar</label><input id="fhe_operacion" value="${esc(h.operacion_preliminar||'')}"></div>
    </div>
    <div class="field"><label>Foto asociada</label><select id="fhe_archivo">
      <option value="">Sin foto</option>
      ${archivos.map(a=>`<option value="${a.id}" ${h.archivo_id===a.id?'selected':''}>${esc(a.nombre_original)}</option>`).join('')}
    </select></div>
    <div class="field"><label>Observaciones</label><textarea id="fhe_observaciones">${esc(h.observaciones||'')}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionHallazgo(${hallazgoId})">Guardar</button></div>
  `);
}
async function guardarEdicionHallazgo(hallazgoId){
  const zona = document.getElementById('fhe_zona').value.trim();
  if(!zona){ toast('Indica la zona o pieza afectada.', 'error'); return; }
  try{
    await api('PATCH','/api/danos-evidencia/'+hallazgoId, {
      zona_pieza: zona, tipo_dano: document.getElementById('fhe_tipo').value,
      visibilidad: document.getElementById('fhe_visibilidad').value, relacionado: Number(document.getElementById('fhe_relacionado').value),
      severidad: document.getElementById('fhe_severidad').value, operacion_preliminar: document.getElementById('fhe_operacion').value,
      archivo_id: document.getElementById('fhe_archivo').value || null, observaciones: document.getElementById('fhe_observaciones').value
    });
    toast('Hallazgo actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

// ===================== Fase 1, punto 10 PORTAL SC (Orlando, 8-sep-2026): carpeta de Google Drive del
// expediente. Ver server/routes/googleDrive.js para el detalle de diseño (Picker + drive.file, proxy de
// descarga vía backend). Mientras no haya credenciales reales configuradas en el servidor, /estado
// responde configurado:false y aquí se muestra el aviso correspondiente en vez de intentar cargar los
// scripts de Google.
let _driveScriptsPromise = null;
function cargarScriptsGoogleDrive(){
  if(_driveScriptsPromise) return _driveScriptsPromise;
  const cargarScript = src => new Promise((resolve,reject)=>{
    const el = document.createElement('script');
    el.src = src; el.async = true; el.defer = true;
    el.onload = resolve; el.onerror = ()=>reject(new Error('No se pudo cargar '+src));
    document.head.appendChild(el);
  });
  _driveScriptsPromise = Promise.all([
    cargarScript('https://accounts.google.com/gsi/client'),
    cargarScript('https://apis.google.com/js/api.js')
  ]);
  return _driveScriptsPromise;
}

function renderCarpetaDrive(s, driveEstado, driveArchivos, puedeEditar){
  let html = '';
  if(s.drive_carpeta_id){
    html += `<table class="kv"><tbody>
      <tr><td>Carpeta vinculada</td><td>${s.drive_carpeta_link?`<a class="link" href="${esc(s.drive_carpeta_link)}" target="_blank">${esc(s.drive_carpeta_nombre||s.drive_carpeta_id)}</a>`:esc(s.drive_carpeta_nombre||s.drive_carpeta_id)}</td></tr>
      <tr><td>Vinculada el</td><td>${fmtFecha((s.drive_carpeta_vinculada_en||'').slice(0,10))}</td></tr>
    </tbody></table>`;
    if(!driveEstado || !driveEstado.configurado || !driveEstado.autorizado){
      html += `<p class="subtle">${esc((driveEstado&&driveEstado.motivo)||'Integración de Google Drive no configurada todavía.')}</p>`;
    } else if(driveArchivos && driveArchivos.__error){
      html += `<p class="subtle">No se pudo cargar el contenido de la carpeta: ${esc(driveArchivos.__error)}</p>`;
    } else if(Array.isArray(driveArchivos)){
      html += driveArchivos.length===0 ? '<div class="empty">La carpeta no tiene archivos todavía.</div>' : `
      <table><thead><tr><th>Archivo</th><th>Modificado</th><th></th></tr></thead><tbody>
      ${driveArchivos.map(f=>`<tr>
        <td>${esc(f.name)}</td>
        <td class="subtle">${f.modifiedTime?fmtFecha(f.modifiedTime.slice(0,10)):'—'}</td>
        <td><a class="link" href="/api/google-drive/siniestros/${s.id}/archivos/${encodeURIComponent(f.id)}/descargar" target="_blank">Descargar</a></td>
      </tr>`).join('')}
      </tbody></table>`;
    }
    if(puedeEditar){
      html += `<div style="margin-top:8px;"><button class="btn small danger" onclick="desvincularCarpetaDrive(${s.id})">Desvincular carpeta</button></div>`;
    }
  } else if(puedeEditar){
    html += `<p class="subtle">Sin carpeta vinculada todavía.</p><div style="margin-top:8px;"><button class="btn small" onclick="abrirVincularCarpetaDrive(${s.id})">Vincular carpeta de Google Drive</button></div>`;
  } else {
    html += `<div class="empty">Sin carpeta de Google Drive vinculada todavía.</div>`;
  }
  return html;
}

async function abrirVincularCarpetaDrive(siniestroId){
  let estado;
  try{ estado = await api('GET','/api/google-drive/estado'); }catch(e){ return; }
  if(!estado.configurado){
    showModal(`<h3>Conectar Google Drive</h3><p class="subtle">${esc(estado.motivo)}</p><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button></div>`);
    return;
  }
  if(!estado.autorizado){
    showModal(`<h3>Conectar Google Drive</h3><p class="subtle">${esc(estado.motivo||'Configurado, pero nadie ha autorizado el conector todavía.')}</p><p class="subtle">Solo Orlando puede autorizarlo, con su propia cuenta de Google (una sola vez, desde su sesión en el tablero).</p><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button>${(currentUser&&['orlando','admin','jefe'].includes(currentUser.rol))?`<button class="btn" onclick="window.location='/api/google-drive/oauth/iniciar'">Autorizar con Google</button>`:''}</div>`);
    return;
  }
  let config;
  try{ config = await api('GET','/api/google-drive/config-publica'); }catch(e){ return; }
  try{
    await cargarScriptsGoogleDrive();
  }catch(e){
    toast('No se pudieron cargar los scripts de Google. Revisa tu conexión e inténtalo de nuevo.', 'error');
    return;
  }
  gapi.load('picker', ()=>{
    google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (tokenResponse)=>{
        if(!tokenResponse || !tokenResponse.access_token){ toast('No se obtuvo autorización de Google.', 'error'); return; }
        const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS).setSelectFolderEnabled(true).setIncludeFolders(true);
        const picker = new google.picker.PickerBuilder()
          .addView(view)
          .setOAuthToken(tokenResponse.access_token)
          .setDeveloperKey(config.apiKey)
          .setAppId(config.appId||'')
          .setCallback(async (data)=>{
            if(data.action === google.picker.Action.PICKED){
              const doc = data.docs[0];
              try{
                await api('POST','/api/google-drive/siniestros/'+siniestroId+'/carpeta', { carpeta_id: doc.id, carpeta_nombre: doc.name, carpeta_link: doc.url });
                toast('Carpeta vinculada.', 'success');
                render();
              }catch(e){}
            }
          })
          .build();
        picker.setVisible(true);
      }
    }).requestAccessToken();
  });
}

async function desvincularCarpetaDrive(siniestroId){
  const ok = await confirmDialog('¿Desvincular la carpeta de Google Drive de este expediente? El contenido en Drive no se borra, solo deja de estar ligado aquí.', {titulo:'Desvincular carpeta', textoOk:'Desvincular', peligro:true});
  if(!ok) return;
  try{
    await api('DELETE','/api/google-drive/siniestros/'+siniestroId+'/carpeta');
    toast('Carpeta desvinculada.', 'success');
    render();
  }catch(e){}
}

// Reactivación simplificada (28-sep-2026, autorizado por Roberto): acción de un clic para el primer
// nivel de adopción de Vanessa -- "Pendiente de captura/preparación -> Expediente listo". El backend
// sigue validando lo mismo que ya validaba (documentos faltantes/no legibles bloquean el guardado);
// aquí solo se reutiliza el mismo manejo de error para mostrarlo igual que el formulario completo.
async function marcarExpedienteListo(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { estado_expediente:'listo_para_valuacion' });
    toast('Expediente marcado como listo.', 'success');
    render();
  }catch(e){
    if(e.data && e.data.detalle){
      showModal(`<h3>No se puede marcar como listo</h3><p class="subtle">Faltan o no son legibles estos documentos:</p><ul>${e.data.detalle.map(d=>`<li>${esc(d)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button></div>`);
    }
  }
}
function abrirFormExpedienteDigital(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Actualizar expediente digital</h3>
      <div class="field"><label>Estado del expediente</label><select id="fex_estado">
        <option value="" ${!s.estado_expediente?'selected':''}>Sin iniciar</option>
        <option value="en_captura" ${s.estado_expediente==='en_captura'?'selected':''}>En captura</option>
        <option value="incompleto" ${s.estado_expediente==='incompleto'?'selected':''}>Incompleto</option>
        <option value="listo_para_valuacion" ${s.estado_expediente==='listo_para_valuacion'?'selected':''}>Listo para valuación</option>
      </select></div>
      <div class="field"><label>Sistema de valuación</label><select id="fex_sistema">
        <option value="" ${!s.sistema_valuacion?'selected':''}>Sin definir</option>
        <option value="ACG" ${s.sistema_valuacion==='ACG'?'selected':''}>ACG</option>
        <option value="BDEO" ${s.sistema_valuacion==='BDEO'?'selected':''}>BDEO</option>
        <option value="Sistema propio (Zurich)" ${s.sistema_valuacion==='Sistema propio (Zurich)'?'selected':''}>Sistema propio (Zurich)</option>
      </select><p class="subtle" style="margin:4px 0 0;">Sugerido según aseguradora; confírmalo o corrígelo si el caso lo requiere.</p></div>
      <div class="field"><label>Folio de expediente</label><input id="fex_folio" value="${esc(s.expediente_folio||'')}"></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarExpedienteDigital(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarExpedienteDigital(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, {
      estado_expediente: document.getElementById('fex_estado').value,
      sistema_valuacion: document.getElementById('fex_sistema').value,
      expediente_folio: document.getElementById('fex_folio').value
    });
    toast('Expediente actualizado.', 'success');
    closeModal(); render();
  }catch(e){
    if(e.data && e.data.detalle){
      showModal(`<h3>No se puede marcar como listo</h3><p class="subtle">Faltan o no son legibles estos documentos:</p><ul>${e.data.detalle.map(d=>`<li>${esc(d)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button></div>`);
    }
  }
}

async function abrirFormNuevoDocumento(siniestroId){
  showModal(`
    <h3>Agregar documento</h3>
    <div class="row-flex">
      <div class="field"><label>Tipo de documento</label><input id="fdoc_tipo" placeholder="Ej. tarjeta de circulación, identificación, póliza"></div>
      <div class="field"><label>Versión</label><input id="fdoc_version" type="number" value="1" min="1"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Estado</label><select id="fdoc_estado">
        <option value="faltante">Faltante</option><option value="recibido">Recibido</option><option value="no_legible">No legible</option><option value="no_aplica">No aplica</option>
      </select></div>
      <div class="field"><label>Folio</label><input id="fdoc_folio"></div>
    </div>
    <div class="field"><label>Notas</label><textarea id="fdoc_notas"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoDocumento(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoDocumento(siniestroId){
  const tipo = document.getElementById('fdoc_tipo').value.trim();
  if(!tipo){ toast('Indica el tipo de documento.', 'error'); return; }
  try{
    await api('POST','/api/documentos-expediente', {
      siniestro_id: siniestroId, tipo_documento: tipo, version: Number(document.getElementById('fdoc_version').value)||1,
      estado: document.getElementById('fdoc_estado').value, folio: document.getElementById('fdoc_folio').value,
      notas: document.getElementById('fdoc_notas').value
    });
    toast('Documento agregado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarDocumento(documentoId){
  const todos = await api('GET','/api/documentos-expediente');
  const d = todos.find(x=>x.id===documentoId);
  if(!d){ toast('Documento no encontrado.', 'error'); return; }
  showModal(`
    <h3>Editar documento</h3>
    <div class="row-flex">
      <div class="field"><label>Tipo de documento</label><input id="fdoce_tipo" value="${esc(d.tipo_documento)}"></div>
      <div class="field"><label>Versión</label><input id="fdoce_version" type="number" min="1" value="${d.version}"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Estado</label><select id="fdoce_estado">
        <option value="faltante" ${d.estado==='faltante'?'selected':''}>Faltante</option>
        <option value="recibido" ${d.estado==='recibido'?'selected':''}>Recibido</option>
        <option value="no_legible" ${d.estado==='no_legible'?'selected':''}>No legible</option>
        <option value="no_aplica" ${d.estado==='no_aplica'?'selected':''}>No aplica</option>
      </select></div>
      <div class="field"><label>Folio</label><input id="fdoce_folio" value="${esc(d.folio||'')}"></div>
    </div>
    <div class="field"><label>Notas</label><textarea id="fdoce_notas">${esc(d.notas||'')}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionDocumento(${documentoId})">Guardar</button></div>
  `);
}
async function guardarEdicionDocumento(documentoId){
  const tipo = document.getElementById('fdoce_tipo').value.trim();
  if(!tipo){ toast('Indica el tipo de documento.', 'error'); return; }
  try{
    await api('PATCH','/api/documentos-expediente/'+documentoId, {
      tipo_documento: tipo, version: Number(document.getElementById('fdoce_version').value)||1,
      estado: document.getElementById('fdoce_estado').value, folio: document.getElementById('fdoce_folio').value,
      notas: document.getElementById('fdoce_notas').value
    });
    toast('Documento actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormValuacion(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Actualizar valuación</h3>
      <p class="subtle">Sistema: ${esc(s.sistema_valuacion||'sin definir en el expediente digital')}</p>
      <div class="field"><label>Estado de valuación</label><select id="fval_estado">
        <option value="" ${!s.estado_valuacion?'selected':''}>Sin iniciar</option>
        <option value="borrador" ${s.estado_valuacion==='borrador'?'selected':''}>Borrador</option>
        <option value="enviada" ${s.estado_valuacion==='enviada'?'selected':''}>Enviada</option>
        <option value="observada" ${s.estado_valuacion==='observada'?'selected':''}>Observada</option>
        <option value="ajustada" ${s.estado_valuacion==='ajustada'?'selected':''}>Ajustada</option>
        <option value="autorizada_parcial" ${s.estado_valuacion==='autorizada_parcial'?'selected':''}>Autorizada parcial</option>
        <option value="autorizada_total" ${s.estado_valuacion==='autorizada_total'?'selected':''}>Autorizada total</option>
        <option value="rechazada" ${s.estado_valuacion==='rechazada'?'selected':''}>Rechazada</option>
      </select></div>
      <div class="row-flex">
        <div class="field"><label>Folio</label><input id="fval_folio" value="${esc(s.valuacion_folio||'')}"></div>
        <div class="field"><label>Versión</label><input id="fval_version" type="number" min="1" value="${s.valuacion_version||1}"></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Importe</label><input id="fval_importe" type="number" step="0.01" value="${s.valuacion_importe!=null?s.valuacion_importe:''}"></div>
        <div class="field"><label>Fecha de envío</label><input id="fval_fecha" type="date" value="${esc(s.valuacion_fecha_envio||'')}"></div>
      </div>
      <div class="field"><label>Fecha de regreso (evaluación autorizada)</label><input id="fval_fecha_respuesta" type="date" value="${esc(s.valuacion_fecha_respuesta||'')}"></div>
      <div class="field"><label>Observaciones</label><textarea id="fval_observaciones">${esc(s.valuacion_observaciones||'')}</textarea></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarValuacion(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarValuacion(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, {
      estado_valuacion: document.getElementById('fval_estado').value,
      valuacion_folio: document.getElementById('fval_folio').value,
      valuacion_version: Number(document.getElementById('fval_version').value)||1,
      valuacion_importe: document.getElementById('fval_importe').value===''?null:Number(document.getElementById('fval_importe').value),
      valuacion_fecha_envio: document.getElementById('fval_fecha').value,
      valuacion_fecha_respuesta: document.getElementById('fval_fecha_respuesta').value,
      valuacion_observaciones: document.getElementById('fval_observaciones').value
    });
    toast('Valuación actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormAutorizacion(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Actualizar autorización</h3>
      <div class="field"><label>Estado de autorización</label><select id="faut_estado">
        <option value="" ${!s.estado_autorizacion?'selected':''}>Sin iniciar</option>
        <option value="en_autorizacion" ${s.estado_autorizacion==='en_autorizacion'?'selected':''}>En autorización</option>
        <option value="autorizada" ${s.estado_autorizacion==='autorizada'?'selected':''}>Autorizada</option>
        <option value="parcial" ${s.estado_autorizacion==='parcial'?'selected':''}>Parcial</option>
        <option value="rechazada" ${s.estado_autorizacion==='rechazada'?'selected':''}>Rechazada</option>
        <option value="por_aclarar" ${s.estado_autorizacion==='por_aclarar'?'selected':''}>Por aclarar</option>
      </select></div>
      <div class="field"><label>Piezas autorizadas a cambio</label><input id="faut_piezas" type="number" min="0" value="${s.piezas_autorizadas_cambio!=null?s.piezas_autorizadas_cambio:''}">
        <p class="subtle" style="margin:4px 0 0;">Con GNP: 1 a 3 piezas activa autosurtido obligatorio; más de 3, Inpart. Se recalcula al guardar.</p></div>
      <div class="row-flex">
        <div class="field"><label>Fecha de envío</label><input id="faut_fecha_envio" type="date" value="${esc(s.autorizacion_fecha_envio||'')}"></div>
        <div class="field"><label>Fecha de respuesta</label><input id="faut_fecha_respuesta" type="date" value="${esc(s.autorizacion_fecha_respuesta||'')}"></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Autorizador</label><input id="faut_autorizador" value="${esc(s.autorizador||'')}" placeholder="Ajustador / plataforma / propietario"></div>
        <div class="field"><label>Importe autorizado</label><input id="faut_importe" type="number" step="0.01" value="${s.autorizacion_importe!=null?s.autorizacion_importe:''}"></div>
      </div>
      <div class="field"><label>Restricciones</label><textarea id="faut_restricciones">${esc(s.autorizacion_restricciones||'')}</textarea></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarAutorizacion(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarAutorizacion(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, {
      estado_autorizacion: document.getElementById('faut_estado').value,
      piezas_autorizadas_cambio: document.getElementById('faut_piezas').value===''?null:Number(document.getElementById('faut_piezas').value),
      autorizacion_fecha_envio: document.getElementById('faut_fecha_envio').value,
      autorizacion_fecha_respuesta: document.getElementById('faut_fecha_respuesta').value,
      autorizador: document.getElementById('faut_autorizador').value,
      autorizacion_importe: document.getElementById('faut_importe').value===''?null:Number(document.getElementById('faut_importe').value),
      autorizacion_restricciones: document.getElementById('faut_restricciones').value
    });
    toast('Autorización actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

// Reactivación simplificada (28-sep-2026, autorizado por Roberto): "el cambio de etapa debe requerir
// el mínimo posible de clics". Un solo botón avanza a la siguiente etapa de la secuencia ya confirmada
// (mecánica -> hojalatería -> pintura -> armado -> pulido -> lavado -> terminado), sin tocar la fecha de
// entrega ni el candado de compromiso GNP (eso sigue solo en el formulario completo, sin cambios). No
// se ofrece avance rápido si la etapa actual es "Detenido": ese caso se resuelve a propósito, con el
// formulario completo, no con un clic.
const SECUENCIA_PRODUCCION = ['programado','mecanica','en_laminado','preparacion','pintura','armado','pulido','lavado','terminado'];
function siguienteEtapaProduccion(actual){
  const i = SECUENCIA_PRODUCCION.indexOf(actual || '');
  if(actual === 'detenido' || actual === 'terminado') return null;
  return SECUENCIA_PRODUCCION[i+1] || SECUENCIA_PRODUCCION[0];
}
async function avanzarEtapaProduccion(siniestroId, estadoActual){
  const siguiente = siguienteEtapaProduccion(estadoActual);
  if(!siguiente) return;
  try{
    // Fotos obligatorias por etapa (4-nov-2026): si faltan, se abre la ventana de fotos y se reintenta solo.
    await FotosSC.cambiarEtapaConFotos(siniestroId, { estado_produccion: siguiente });
  }catch(e){}
}
function abrirFormEtapaProduccion(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    // Flujo de reparación (31-ago-2026), punto 6 autorizado por Roberto: en GNP + unidad en piso, la
    // fecha de entrega la fija el supervisor de la aseguradora y "se debe cumplir sí o sí". Se sugiere
    // marcado por default en ese caso (editable), pero una vez guardado el candado lo aplica el backend.
    const yaComprometida = s.entrega_compromiso_gnp === 1;
    const sugerirGnpPiso = s.aseguradora === 'GNP' && !!s.fecha_admision;
    const esRoberto = currentUser && ['admin','jefe'].includes(currentUser.rol) && !currentUser.supervisa; // 3-dic-2026
    // 5-nov-2026 (Roberto): la fecha la captura Beto (o Alejandra/Daniela); ya capturada, solo Daniela o Roberto la cambian.
    const tieneFecha = !!s.fecha_entrega_prevista;
    const puedeCambiarFecha = currentUser && ['operativo','admin','jefe'].includes(currentUser.rol);
    const fechaBloqueada = (yaComprometida && !esRoberto) || (tieneFecha && !puedeCambiarFecha);
    showModal(`
      <h3>Actualizar etapa de producción</h3>
      <div class="field"><label>Etapa</label><select id="fprod_estado" onchange="document.getElementById('fprod_det_wrap').style.display=this.value==='detenido'?'block':'none'">
        <option value="" ${!s.estado_produccion?'selected':''}>Sin iniciar</option>
        <option value="programado" ${s.estado_produccion==='programado'?'selected':''}>Programado</option>
        <option value="mecanica" ${s.estado_produccion==='mecanica'?'selected':''}>Mecánica</option>
        <option value="en_laminado" ${s.estado_produccion==='en_laminado'?'selected':''}>Hojalatería</option>
        <option value="preparacion" ${s.estado_produccion==='preparacion'?'selected':''}>Preparación</option>
        <option value="pintura" ${s.estado_produccion==='pintura'?'selected':''}>Pintura</option>
        <option value="armado" ${s.estado_produccion==='armado'?'selected':''}>Armado</option>
        <option value="pulido" ${s.estado_produccion==='pulido'?'selected':''}>Pulido</option>
        <option value="lavado" ${s.estado_produccion==='lavado'?'selected':''}>Lavado</option>
        <option value="detenido" ${s.estado_produccion==='detenido'?'selected':''}>Detenido</option>
        <option value="terminado" ${s.estado_produccion==='terminado'?'selected':''}>Terminado</option>
      </select></div>
      <p class="subtle" style="margin-top:4px;">Orden confirmado por Roberto: mecánica → hojalatería → pintura → armado → pulido → lavado → entrega.</p>
      <div id="fprod_det_wrap" style="display:${s.estado_produccion==='detenido'?'block':'none'};background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:10px 12px;margin-top:8px;">
        <label style="font-weight:700;">¿Por qué está detenida?</label>
        ${Object.entries(MOTIVOS_DETENIDO).map(([k, m]) => `<label style="display:flex;align-items:center;gap:8px;margin:6px 0;"><input type="radio" name="fprod_det" value="${k}" ${s.detenido_motivo===k?'checked':''}> <span><b>${m.etiqueta}</b> <span class="subtle">· le avisa a ${m.quien}</span></span></label>`).join('')}
        <input id="fprod_det_nota" placeholder="Nota corta (obligatoria si es 'Otro')" value="${esc(s.detenido_nota||'')}" style="margin-top:4px;">
      </div>
      <div class="field" style="margin-top:12px;"><label>Fecha de entrega prevista</label><input id="fprod_fecha_entrega" type="date" value="${esc(s.fecha_entrega_prevista||'')}" ${fechaBloqueada?'disabled':''}></div>
      ${tieneFecha && !fechaBloqueada?`<div class="field"><label>Motivo del cambio (solo si cambias la fecha)</label><input id="fprod_motivo_fecha" placeholder="Ej. llegó tarde una pieza, complemento autorizado…"></div>`:''}
      ${fechaBloqueada && !(yaComprometida && !esRoberto)?`<p class="subtle">La fecha ya está capturada. Solo Daniela o Roberto pueden cambiarla.</p>`:''}
      ${(yaComprometida && !esRoberto)?`<p class="subtle" style="color:#b91c1c;">Compromiso obligatorio de GNP establecido el ${esc((s.entrega_compromiso_establecido_en||'').slice(0,10))}. Solo Roberto puede moverla.</p>`:`
      <label style="display:flex;align-items:center;gap:6px;margin-top:6px;"><input type="checkbox" id="fprod_compromiso_gnp" ${(yaComprometida||sugerirGnpPiso)?'checked':''}> Compromiso obligatorio de GNP (fecha fijada por el supervisor, no se debe mover)</label>`}
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEtapaProduccion(${siniestroId})">Guardar</button></div>
    `);
  });
}
// Captura / cambio de la fecha de entrega prometida (5-nov-2026). Beto, Alejandra o Daniela la capturan;
// ya capturada, solo Daniela o Roberto la cambian y deben anotar el motivo (queda en la línea de tiempo).
function abrirFormFechaEntrega(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    const esCambio = !!s.fecha_entrega_prevista;
    showModal(`
      <h3>${esCambio?'Cambiar':'Capturar'} fecha de entrega</h3>
      ${esCambio?`<p class="subtle">Fecha actual: <b>${esc(s.fecha_entrega_prevista)}</b></p>`:''}
      <div class="field"><label>Nueva fecha de entrega</label><input id="ffe_fecha" type="date" value="${esc(s.fecha_entrega_prevista||'')}"></div>
      ${esCambio?`<div class="field"><label>Motivo del cambio</label><input id="ffe_motivo" placeholder="Ej. llegó tarde una pieza, complemento autorizado…"></div>`:''}
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarFechaEntrega(${siniestroId}, ${esCambio})">Guardar</button></div>`);
  });
}
async function guardarFechaEntrega(siniestroId, esCambio){
  const fecha = document.getElementById('ffe_fecha').value;
  if(!fecha){ toast('Elige la fecha.', 'error'); return; }
  const body = { fecha_entrega_prevista: fecha };
  if(esCambio){
    const m = document.getElementById('ffe_motivo').value.trim();
    if(!m){ toast('Escribe el motivo del cambio de fecha.', 'error'); return; }
    body.motivo_cambio_fecha = m;
  }
  try{ await api('PATCH','/api/siniestros/'+siniestroId, body); toast('Fecha de entrega guardada.', 'success'); closeModal(); render(); }catch(e){}
}
async function guardarEtapaProduccion(siniestroId){
  try{
    const body = { estado_produccion: document.getElementById('fprod_estado').value };
    if(body.estado_produccion === 'detenido'){
      const sel = document.querySelector('input[name="fprod_det"]:checked');
      if(!sel){ toast('Indica por qué está detenida la unidad.', 'error'); return; }
      body.detenido_motivo = sel.value;
      body.detenido_nota = document.getElementById('fprod_det_nota').value.trim();
      if(sel.value === 'otro' && !body.detenido_nota){ toast('Escribe brevemente por qué está detenida.', 'error'); return; }
    }
    const fechaInput = document.getElementById('fprod_fecha_entrega');
    if(fechaInput && !fechaInput.disabled && fechaInput.value !== (fechaInput.defaultValue || '')){
      body.fecha_entrega_prevista = fechaInput.value;
      const motivo = document.getElementById('fprod_motivo_fecha');
      if(motivo){
        if(!motivo.value.trim()){ toast('Escribe el motivo del cambio de fecha.', 'error'); return; }
        body.motivo_cambio_fecha = motivo.value.trim();
      }
    }
    const compromisoInput = document.getElementById('fprod_compromiso_gnp');
    if(compromisoInput) body.entrega_compromiso_gnp = compromisoInput.checked ? 1 : 0;
    await FotosSC.cambiarEtapaConFotos(siniestroId, body);
  }catch(e){}
}

function abrirFormNuevaOt(siniestroId){
  showModal(`
    <h3>Nueva orden de trabajo</h3>
    <div class="row-flex">
      <div class="field"><label>Número de OT</label><input id="fot_numero"></div>
      <div class="field"><label>Versión</label><input id="fot_version" type="number" min="1" value="1"></div>
    </div>
    <div class="field"><label>Alcance autorizado</label><textarea id="fot_alcance"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaOt(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevaOt(siniestroId){
  const numero = document.getElementById('fot_numero').value.trim();
  if(!numero){ toast('Indica el número de OT.', 'error'); return; }
  try{
    await api('POST','/api/ordenes-trabajo', { siniestro_id: siniestroId, numero, version: Number(document.getElementById('fot_version').value)||1, alcance: document.getElementById('fot_alcance').value });
    toast('OT creada.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarOt(otId){
  const todas = await api('GET','/api/ordenes-trabajo');
  const ot = todas.find(x=>x.id===otId);
  if(!ot){ toast('OT no encontrada.', 'error'); return; }
  showModal(`
    <h3>Editar OT ${esc(ot.numero)}</h3>
    <div class="field"><label>Estado</label><select id="fote_estado">
      <option value="borrador" ${ot.estado==='borrador'?'selected':''}>Borrador</option>
      <option value="emitida" ${ot.estado==='emitida'?'selected':''}>Emitida</option>
      <option value="actualizada" ${ot.estado==='actualizada'?'selected':''}>Actualizada</option>
      <option value="suspendida" ${ot.estado==='suspendida'?'selected':''}>Suspendida</option>
      <option value="terminada" ${ot.estado==='terminada'?'selected':''}>Terminada</option>
    </select></div>
    <div class="field"><label>Alcance autorizado</label><textarea id="fote_alcance">${esc(ot.alcance||'')}</textarea></div>
    <div class="field"><label>Notas</label><textarea id="fote_notas">${esc(ot.notas||'')}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionOt(${otId})">Guardar</button></div>
  `);
}
async function guardarEdicionOt(otId){
  try{
    await api('PATCH','/api/ordenes-trabajo/'+otId, { estado: document.getElementById('fote_estado').value, alcance: document.getElementById('fote_alcance').value, notas: document.getElementById('fote_notas').value });
    toast('OT actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

// Flujo de reparación (31-ago-2026), punto 7 autorizado por Roberto: catálogo fijo de técnicos por área
// (en vez de texto libre), y el mismo hojalatero pasa a armado / el mismo pintor pasa a pulido de forma
// automática (sugerida, siempre editable por si de verdad lo hizo alguien más).
// 12-nov-2026 (Roberto): Fernando y Antonio "ya no trabajan" -> se quitan; se agrega Pedro (hojalatero con usuario).
const TECNICOS_POR_AREA = {
  'Mecánica': ['Jesús Palomares','Proveedor externo'],
  'Hojalatería': ['Marcelo','José','Vicente','Fidel','Jaime','Pedro'],
  'Armado': ['Marcelo','José','Vicente','Fidel','Jaime','Pedro'],
  'Pintura': ['Adrián','Gerardo','Ángel','Marco','Ramiro'],
  'Pulido': ['Adrián','Gerardo','Ángel','Marco','Ramiro'],
  'Lavado': []
};
const AREA_HEREDA_TECNICO_DE = { 'Armado':'Hojalatería', 'Pulido':'Pintura' };
function opcionesTecnicoHtml(area, seleccionado){
  const lista = TECNICOS_POR_AREA[area] || [];
  if(!area) return '<option value="">Elige primero el área</option>';
  if(lista.length===0) return '<option value="">No aplica</option>';
  const extra = (seleccionado && !lista.includes(seleccionado)) ? `<option value="${esc(seleccionado)}" selected>${esc(seleccionado)} (capturado antes)</option>` : '';
  return '<option value="">Selecciona…</option>' + extra + lista.map(t=>`<option value="${esc(t)}" ${seleccionado===t?'selected':''}>${esc(t)}</option>`).join('');
}
async function actualizarTecnicoPorArea(otId){
  const area = document.getElementById('fop_area').value;
  let heredado = '';
  const areaOrigen = AREA_HEREDA_TECNICO_DE[area];
  if(areaOrigen && otId){
    const ops = await api('GET','/api/ot-operaciones?ot_id='+otId);
    const previa = [...ops].reverse().find(o=>o.area===areaOrigen && o.tecnico);
    if(previa) heredado = previa.tecnico;
  }
  document.getElementById('fop_tecnico').innerHTML = opcionesTecnicoHtml(area, heredado);
  const aviso = document.getElementById('fop_tecnico_aviso');
  if(aviso) aviso.textContent = heredado ? `Sugerido: ${heredado} hizo ${areaOrigen.toLowerCase()} en esta misma OT.` : '';
}
function abrirFormNuevaOperacion(){
  const otId = document.getElementById('opOtSel').value;
  showModal(`
    <h3>Agregar operación</h3>
    <div class="field"><label>Descripción</label><input id="fop_desc" placeholder="Ej. cambio de puerta delantera"></div>
    <div class="row-flex">
      <div class="field"><label>Pieza</label><input id="fop_pieza"></div>
      <div class="field"><label>Área</label><select id="fop_area" onchange="actualizarTecnicoPorArea(${otId})">
        <option value="">Selecciona…</option>
        ${Object.keys(TECNICOS_POR_AREA).map(a=>`<option value="${a}">${a}</option>`).join('')}
      </select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Técnico</label><select id="fop_tecnico">${opcionesTecnicoHtml('', '')}</select>
        <div id="fop_tecnico_aviso" class="subtle"></div>
      </div>
      <div class="field"><label>Secuencia</label><input id="fop_secuencia" type="number" min="1"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Horas estimadas</label><input id="fop_horas" type="number" step="0.5"></div>
      <div class="field"><label>Fecha inicio</label><input id="fop_fecha_inicio" type="date"></div>
      <div class="field"><label>Fecha fin prevista</label><input id="fop_fecha_fin" type="date"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaOperacion(${otId})">Guardar</button></div>
  `);
}
async function guardarNuevaOperacion(otId){
  const desc = document.getElementById('fop_desc').value.trim();
  if(!desc){ toast('Describe la operación.', 'error'); return; }
  try{
    await api('POST','/api/ot-operaciones', {
      ot_id: otId, descripcion: desc, pieza: document.getElementById('fop_pieza').value, area: document.getElementById('fop_area').value,
      tecnico: document.getElementById('fop_tecnico').value, secuencia: document.getElementById('fop_secuencia').value||null,
      horas_estimadas: document.getElementById('fop_horas').value||null, fecha_inicio: document.getElementById('fop_fecha_inicio').value,
      fecha_fin_prevista: document.getElementById('fop_fecha_fin').value
    });
    toast('Operación agregada.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarOperacion(operacionId){
  const todas = await api('GET','/api/ot-operaciones');
  const op = todas.find(x=>x.id===operacionId);
  if(!op){ toast('Operación no encontrada.', 'error'); return; }
  // Fotos obligatorias por etapa (2-sep-2026): se necesita el siniestro_id de la OT para poder subir
  // la foto ligada tanto al siniestro (aparece en su galería general) como a esta operación concreta.
  const ots = await api('GET','/api/ordenes-trabajo');
  const ot = ots.find(o=>o.id===op.ot_id);
  const fotos = await api('GET', '/api/archivos?ot_operacion_id=' + operacionId);
  showModal(`
    <h3>Editar operación</h3>
    <div class="field"><label>Descripción</label><input id="fope_desc" value="${esc(op.descripcion)}"></div>
    <div class="row-flex">
      <div class="field"><label>Estado</label><select id="fope_estado" onchange="document.getElementById('fope_bloqueo_wrap').style.display=this.value==='detenido'?'block':'none'">
        <option value="programado" ${op.estado==='programado'?'selected':''}>Programado</option>
        <option value="en_proceso" ${op.estado==='en_proceso'?'selected':''}>En proceso</option>
        <option value="detenido" ${op.estado==='detenido'?'selected':''}>Detenido</option>
        <option value="terminado" ${op.estado==='terminado'?'selected':''}>Terminado</option>
      </select></div>
      <div class="field"><label>Avance (%)</label><input id="fope_avance" type="number" min="0" max="100" value="${op.avance}"></div>
    </div>
    <div id="fope_bloqueo_wrap" class="field" style="display:${op.estado==='detenido'?'block':'none'}"><label>Causa de bloqueo</label><select id="fope_causa">
      <option value="">Sin definir</option>
      <option value="pieza_faltante" ${op.causa_bloqueo==='pieza_faltante'?'selected':''}>Pieza faltante</option>
      <option value="complemento_pendiente" ${op.causa_bloqueo==='complemento_pendiente'?'selected':''}>Complemento pendiente</option>
      <option value="capacidad" ${op.causa_bloqueo==='capacidad'?'selected':''}>Capacidad</option>
      <option value="falla_equipo" ${op.causa_bloqueo==='falla_equipo'?'selected':''}>Falla de equipo</option>
      <option value="ausencia" ${op.causa_bloqueo==='ausencia'?'selected':''}>Ausencia</option>
      <option value="retrabajo" ${op.causa_bloqueo==='retrabajo'?'selected':''}>Retrabajo</option>
    </select></div>
    <div class="field"><label>Siguiente acción</label><input id="fope_siguiente" value="${esc(op.siguiente_accion||'')}"></div>
    <div class="field">
      <label>Fotos de esta etapa ${fotos.length===0?'<span class="badge rojo">Sin fotos — no se podrá marcar Terminado</span>':`<span class="badge verde">${fotos.length}</span>`}</label>
      <p class="subtle" style="margin:2px 0 6px;">Las aseguradoras las piden para pagar la factura. Súbelas aquí en el momento, no al final.</p>
      ${fotos.length>0?`<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">${fotos.map(f=>`<a class="link" href="/api/archivos/${f.id}/descargar" target="_blank" style="font-size:12px;">${esc(f.nombre_original)}</a>`).join(' · ')}</div>`:''}
      <input type="file" id="fope_foto" accept=".jpg,.jpeg,.png,.webp,.heic" capture="environment">
      <button type="button" class="btn small secondary" onclick="subirFotoOperacion(${operacionId}, ${ot?ot.siniestro_id:'null'}, 'fope_foto', ()=>abrirFormEditarOperacion(${operacionId}))">Subir foto</button>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionOperacion(${operacionId})">Guardar</button></div>
  `);
}
// Pedido de Roberto (2-sep-2026): modal ligero solo para subir/ver fotos de la etapa, sin exponer el
// resto del formulario de edición de la operación (Alejandra no debe poder cambiar estado/avance/técnico).
async function abrirFotosOperacion(operacionId){
  const todas = await api('GET','/api/ot-operaciones');
  const op = todas.find(x=>x.id===operacionId);
  if(!op){ toast('Operación no encontrada.', 'error'); return; }
  const ots = await api('GET','/api/ordenes-trabajo');
  const ot = ots.find(o=>o.id===op.ot_id);
  const fotos = await api('GET', '/api/archivos?ot_operacion_id=' + operacionId);
  showModal(`
    <h3>Fotos de la etapa: ${esc(op.descripcion)}</h3>
    <p class="subtle">${fotos.length===0?'Sin fotos todavía. Las aseguradoras las piden para pagar la factura -- súbelas en el momento, no al final.':`${fotos.length} foto(s) subida(s).`}</p>
    ${fotos.length>0?`<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">${fotos.map(f=>`<a class="link" href="/api/archivos/${f.id}/descargar" target="_blank" style="font-size:12px;">${esc(f.nombre_original)}</a>`).join(' · ')}</div>`:''}
    <div class="field">
      <input type="file" id="fotop_foto" accept=".jpg,.jpeg,.png,.webp,.heic" capture="environment">
      <button type="button" class="btn small" onclick="subirFotoOperacion(${operacionId}, ${ot?ot.siniestro_id:'null'}, 'fotop_foto', ()=>abrirFotosOperacion(${operacionId}))">Subir foto</button>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `);
}
async function subirFotoOperacion(operacionId, siniestroId, inputId, alTerminar){
  const input = document.getElementById(inputId);
  if(!input.files[0]){ toast('Selecciona o toma una foto primero.', 'error'); return; }
  if(!siniestroId){ toast('No se encontró el expediente de esta operación.', 'error'); return; }
  const fd = new FormData();
  fd.append('archivo', input.files[0]);
  fd.append('entidad_tipo', 'siniestro');
  fd.append('entidad_id', siniestroId);
  fd.append('tipo', 'Evidencia');
  fd.append('ot_operacion_id', operacionId);
  const res = await fetch('/api/archivos', { method:'POST', body: fd });
  const data = await res.json().catch(()=>({}));
  if(!res.ok){ toast(data.error || 'No se pudo subir la foto.', 'error'); return; }
  toast('Foto subida.', 'success');
  if(alTerminar) alTerminar(); else render();
}
async function guardarEdicionOperacion(operacionId){
  try{
    await api('PATCH','/api/ot-operaciones/'+operacionId, {
      descripcion: document.getElementById('fope_desc').value, estado: document.getElementById('fope_estado').value,
      avance: Number(document.getElementById('fope_avance').value)||0, causa_bloqueo: document.getElementById('fope_causa') ? document.getElementById('fope_causa').value||null : null,
      siguiente_accion: document.getElementById('fope_siguiente').value
    });
    toast('Operación actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

// 13-nov-2026 (Roberto: "como es una reincidencia te pediría que tenga 12 horas"): regresa la
// reautorización a la lista de Orlando con plazo de 12 h desde ahora.
async function robReincidencia(id, nombre){
  const ok = await confirmDialog(`¿Reactivar la reautorización de ${nombre} como REINCIDENCIA? Orlando tendrá 12 horas desde ahora.`, {titulo:'Reincidencia', textoOk:'Reactivar (12 h)'});
  if(!ok) return;
  try{
    await api('POST', '/api/complementos/' + id + '/reincidencia', {});
    toast('Reactivada: Orlando tiene 12 horas.', 'success');
    render();
  }catch(e){}
}

// Proceso_Completo_Servicio_Cristian.docx (sección 7): solicitud de reautorización por piezas no
// autorizadas -- exclusiva de admin/jefe (Roberto), plazo de 24h calculado por el backend.
// 6-nov-2026: buscar el expediente por número de siniestro o placas sin salir de Valuación (las unidades ya
// autorizadas no están en la bandeja, y es justo cuando aparecen las piezas no autorizadas).
function abrirBuscarReautorizacion(){
  showModal(`
    <h3>Solicitar reautorización</h3>
    <div class="field"><label>Siniestro o placas</label><input id="freaut_q" placeholder="Ej. 04-1234 o YKC789" oninput="buscarParaReautorizacion()"></div>
    <div id="freaut_res" class="subtle">Escribe al menos 3 caracteres.</div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>`);
  setTimeout(() => { const el = document.getElementById('freaut_q'); if(el) el.focus(); }, 50);
}
let buscarReautTimer = null;
function buscarParaReautorizacion(){
  clearTimeout(buscarReautTimer);
  buscarReautTimer = setTimeout(async () => {
    const q = (document.getElementById('freaut_q') || {}).value || '';
    const cont = document.getElementById('freaut_res'); if(!cont) return;
    if(q.trim().length < 3){ cont.innerHTML = 'Escribe al menos 3 caracteres.'; return; }
    const lista = await api('GET', '/api/siniestros?q=' + encodeURIComponent(q.trim()), null, { silent:true }).catch(() => []);
    cont.innerHTML = lista.length === 0 ? 'Sin coincidencias.' : lista.slice(0, 8).map(s => `<div class="result-item" style="cursor:pointer;padding:8px 0;border-bottom:1px solid var(--border);" onclick="abrirFormNuevaReautorizacion(${s.id})">
      <b>${esc(s.numero)}</b> · ${esc(s.vehiculo || '')} · ${esc(s.placas || '')} · ${esc(s.aseguradora || '')}</div>`).join('');
  }, 250);
}
async function abrirFormNuevaReautorizacion(siniestroId){
  const sx = await api('GET', '/api/siniestros/' + siniestroId).catch(() => null);
  showModal(`
    <h3>Solicitar reautorización</h3>
    ${sx ? `<p style="margin-top:0;"><b>${esc(sx.numero)}</b> · ${esc(sx.vehiculo || '')} · ${esc(sx.placas || '')}</p>` : ''}
    <p class="subtle">Piezas que la evaluación no autorizó. Se crea un aviso automático para Orlando con el plazo de 24h para mandar fotos editadas.</p>
    <div class="field"><label>Piezas no autorizadas</label><textarea id="freaut_piezas" placeholder="Ej. defensa delantera, faro derecho"></textarea></div>
    <div class="field"><label>Detalle / mano de obra requerida</label><textarea id="freaut_causa" placeholder="Qué se le pide al valuador que reconsidere"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaReautorizacion(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevaReautorizacion(siniestroId){
  const piezas = document.getElementById('freaut_piezas').value.trim();
  if(!piezas){ toast('Indica qué piezas no fueron autorizadas.', 'error'); return; }
  try{
    await api('POST','/api/complementos', {
      siniestro_id: siniestroId, tipo: 'no_autorizado_inicial', pieza_operacion: piezas,
      causa: document.getElementById('freaut_causa').value.trim() || 'Piezas no autorizadas en la evaluación inicial.'
    });
    toast('Reautorización solicitada. Orlando tiene 24h para mandar fotos.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormNuevoComplemento(siniestroId){
  const ots = await api('GET','/api/ordenes-trabajo?siniestro_id='+siniestroId);
  showModal(`
    <h3>Agregar complemento (daño oculto)</h3>
    <div class="field"><label>Causa / hallazgo</label><textarea id="fcomp_causa" placeholder="Descripción del daño oculto detectado"></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Fecha</label><input id="fcomp_fecha" type="date" value="${todayISO()}"></div>
      <div class="field"><label>Pieza / operación afectada</label><input id="fcomp_pieza"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Importe estimado</label><input id="fcomp_importe" type="number" step="0.01"></div>
      <div class="field"><label>Impacto en días</label><input id="fcomp_impacto" type="number" min="0"></div>
    </div>
    <div class="field"><label>OT relacionada (opcional)</label><select id="fcomp_ot"><option value="">Sin ligar todavía</option>${ots.map(ot=>`<option value="${ot.id}">OT ${esc(ot.numero)} v${ot.version}</option>`).join('')}</select></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoComplemento(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoComplemento(siniestroId){
  const causa = document.getElementById('fcomp_causa').value.trim();
  if(!causa){ toast('Describe la causa del complemento.', 'error'); return; }
  try{
    await api('POST','/api/complementos', {
      siniestro_id: siniestroId, causa, fecha: document.getElementById('fcomp_fecha').value, pieza_operacion: document.getElementById('fcomp_pieza').value,
      importe: document.getElementById('fcomp_importe').value||null, impacto_dias: document.getElementById('fcomp_impacto').value||null,
      ot_id: document.getElementById('fcomp_ot').value||null
    });
    toast('Complemento registrado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarComplemento(complementoId){
  const todos = await api('GET','/api/complementos');
  const c = todos.find(x=>x.id===complementoId);
  if(!c){ toast('Complemento no encontrado.', 'error'); return; }
  const esReautorizacion = c.tipo === 'no_autorizado_inicial';
  showModal(`
    <h3>${esReautorizacion?'Actualizar reautorización':'Editar complemento'}</h3>
    ${esReautorizacion?`<p class="subtle">Piezas: ${esc(c.pieza_operacion||'—')}. ${c.decision==='pendiente'?(c.vencido?`<span style="color:#b91c1c;">Plazo vencido (${fmtFechaHora(c.fecha_limite)}).</span>`:`Plazo hasta ${fmtFechaHora(c.fecha_limite)}.`):''}</p>`:''}
    <div class="field"><label>Causa / hallazgo</label><textarea id="fcompe_causa">${esc(c.causa)}</textarea></div>
    <div class="row-flex">
      <div class="field"><label>Decisión</label><select id="fcompe_decision">
        <option value="pendiente" ${c.decision==='pendiente'?'selected':''}>Pendiente</option>
        <option value="autorizado" ${c.decision==='autorizado'?'selected':''}>Autorizado</option>
        <option value="rechazado" ${c.decision==='rechazado'?'selected':''}>Rechazado</option>
        <option value="parcial" ${c.decision==='parcial'?'selected':''}>Parcial</option>
      </select></div>
      <div class="field"><label>Estado</label><select id="fcompe_estado">
        <option value="detectado" ${c.estado==='detectado'?'selected':''}>Detectado</option>
        <option value="documentando" ${c.estado==='documentando'?'selected':''}>Documentando</option>
        <option value="enviado" ${c.estado==='enviado'?'selected':''}>Enviado</option>
        <option value="en_autorizacion" ${c.estado==='en_autorizacion'?'selected':''}>En autorización</option>
        <option value="autorizado" ${c.estado==='autorizado'?'selected':''}>Autorizado</option>
        <option value="rechazado" ${c.estado==='rechazado'?'selected':''}>Rechazado</option>
        <option value="incorporado_a_ot" ${c.estado==='incorporado_a_ot'?'selected':''}>Incorporado a OT</option>
      </select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Importe</label><input id="fcompe_importe" type="number" step="0.01" value="${c.importe!=null?c.importe:''}"></div>
      <div class="field"><label>Folio</label><input id="fcompe_folio" value="${esc(c.folio||'')}"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionComplemento(${complementoId})">Guardar</button></div>
  `);
}
async function guardarEdicionComplemento(complementoId){
  try{
    await api('PATCH','/api/complementos/'+complementoId, {
      causa: document.getElementById('fcompe_causa').value, decision: document.getElementById('fcompe_decision').value, estado: document.getElementById('fcompe_estado').value,
      importe: document.getElementById('fcompe_importe').value||null, folio: document.getElementById('fcompe_folio').value
    });
    toast('Complemento actualizado.', 'success');
    closeModal(); render();
  }catch(e){
    if(e.message){ /* el toast del error ya se mostró */ }
  }
}

function abrirFormNuevoRetrabajo(siniestroId){
  showModal(`
    <h3>Agregar retrabajo</h3>
    <div class="field"><label>Origen (no conformidad)</label><textarea id="fret_origen" placeholder="Qué falló y dónde se detectó"></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Categoría</label><input id="fret_categoria" placeholder="Pintura / ajuste / lámina..."></div>
      <div class="field"><label>Severidad</label><select id="fret_severidad"><option value="leve">Leve</option><option value="media" selected>Media</option><option value="critica">Crítica</option></select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Responsable</label><input id="fret_responsable"></div>
      <div class="field"><label>Horas</label><input id="fret_horas" type="number" step="0.5"></div>
      <div class="field"><label>Costo</label><input id="fret_costo" type="number" step="0.01"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoRetrabajo(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoRetrabajo(siniestroId){
  const origen = document.getElementById('fret_origen').value.trim();
  if(!origen){ toast('Describe el origen del retrabajo.', 'error'); return; }
  try{
    await api('POST','/api/retrabajos', {
      siniestro_id: siniestroId, origen, categoria: document.getElementById('fret_categoria').value, severidad: document.getElementById('fret_severidad').value,
      responsable: document.getElementById('fret_responsable').value, horas: document.getElementById('fret_horas').value||null, costo: document.getElementById('fret_costo').value||null
    });
    toast('Retrabajo registrado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarRetrabajo(retrabajoId){
  const todos = await api('GET','/api/retrabajos');
  const r = todos.find(x=>x.id===retrabajoId);
  if(!r){ toast('Retrabajo no encontrado.', 'error'); return; }
  showModal(`
    <h3>Editar retrabajo</h3>
    <div class="field"><label>Estado</label><select id="frete_estado">
      <option value="abierto" ${r.estado==='abierto'?'selected':''}>Abierto</option>
      <option value="en_correccion" ${r.estado==='en_correccion'?'selected':''}>En corrección</option>
      <option value="reinspeccion" ${r.estado==='reinspeccion'?'selected':''}>Reinspección</option>
      <option value="cerrado" ${r.estado==='cerrado'?'selected':''}>Cerrado</option>
    </select></div>
    <div class="field"><label>Corrección aplicada</label><textarea id="frete_correccion">${esc(r.correccion||'')}</textarea></div>
    <div class="field"><label>Fecha de reinspección</label><input id="frete_fecha" type="date" value="${esc(r.fecha_reinspeccion||'')}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionRetrabajo(${retrabajoId})">Guardar</button></div>
  `);
}
async function guardarEdicionRetrabajo(retrabajoId){
  try{
    await api('PATCH','/api/retrabajos/'+retrabajoId, {
      estado: document.getElementById('frete_estado').value, correccion: document.getElementById('frete_correccion').value, fecha_reinspeccion: document.getElementById('frete_fecha').value
    });
    toast('Retrabajo actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormEstadoCalidad(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Actualizar estado de calidad</h3>
      <div class="field"><label>Estado</label><select id="fcal_estado">
        <option value="" ${!s.estado_calidad?'selected':''}>Sin iniciar</option>
        <option value="en_inspeccion" ${s.estado_calidad==='en_inspeccion'?'selected':''}>En inspección</option>
        <option value="rechazado_a_retrabajo" ${s.estado_calidad==='rechazado_a_retrabajo'?'selected':''}>Rechazado a retrabajo</option>
        <option value="reinspeccion" ${s.estado_calidad==='reinspeccion'?'selected':''}>Reinspección</option>
        <option value="liberado" ${s.estado_calidad==='liberado'?'selected':''}>Liberado</option>
      </select></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEstadoCalidad(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarEstadoCalidad(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { estado_calidad: document.getElementById('fcal_estado').value });
    toast('Estado de calidad actualizado.', 'success');
    closeModal(); render();
  }catch(e){
    if(e.data && e.data.detalle){
      showModal(`<h3>No se puede liberar todavía</h3><p class="subtle">Rubros rechazados sin corregir:</p><ul>${e.data.detalle.map(d=>`<li>${esc(d)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button></div>`);
    }
  }
}

function abrirFormNuevoChecklistCalidad(siniestroId){
  const DIMENSIONES = ['Alcance','Seguridad y función','Lámina/ajuste','Pintura/acabado','Armado','Presentación','Documentación'];
  showModal(`
    <h3>Agregar rubro de calidad</h3>
    <div class="field"><label>Dimensión</label><select id="fchk_dimension">${DIMENSIONES.map(d=>`<option>${d}</option>`).join('')}</select></div>
    <div class="field"><label>Resultado</label><select id="fchk_resultado"><option value="pendiente">Pendiente</option><option value="aprobado">Aprobado</option><option value="rechazado">Rechazado</option></select></div>
    <div class="field"><label>Hallazgo</label><textarea id="fchk_hallazgo"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoChecklistCalidad(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoChecklistCalidad(siniestroId){
  try{
    await api('POST','/api/checklist-calidad', {
      siniestro_id: siniestroId, dimension: document.getElementById('fchk_dimension').value,
      resultado: document.getElementById('fchk_resultado').value, hallazgo: document.getElementById('fchk_hallazgo').value
    });
    toast('Rubro agregado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarChecklistCalidad(checklistId){
  const todos = await api('GET','/api/checklist-calidad');
  const c = todos.find(x=>x.id===checklistId);
  if(!c){ toast('Rubro no encontrado.', 'error'); return; }
  showModal(`
    <h3>Editar rubro: ${esc(c.dimension)}</h3>
    <div class="field"><label>Resultado</label><select id="fchke_resultado">
      <option value="pendiente" ${c.resultado==='pendiente'?'selected':''}>Pendiente</option>
      <option value="aprobado" ${c.resultado==='aprobado'?'selected':''}>Aprobado</option>
      <option value="rechazado" ${c.resultado==='rechazado'?'selected':''}>Rechazado</option>
    </select></div>
    <div class="field"><label>Hallazgo</label><textarea id="fchke_hallazgo">${esc(c.hallazgo||'')}</textarea></div>
    <div class="field"><label>Corrección aplicada</label><textarea id="fchke_correccion">${esc(c.correccion||'')}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionChecklistCalidad(${checklistId})">Guardar</button></div>
  `);
}
async function guardarEdicionChecklistCalidad(checklistId){
  try{
    await api('PATCH','/api/checklist-calidad/'+checklistId, {
      resultado: document.getElementById('fchke_resultado').value, hallazgo: document.getElementById('fchke_hallazgo').value, correccion: document.getElementById('fchke_correccion').value
    });
    toast('Rubro actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormDetalleEntrega(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Detalle de entrega</h3>
      <div class="row-flex">
        <div class="field"><label>Receptor</label><input id="fent2_receptor" value="${esc(s.entrega_receptor||'')}"></div>
        <div class="field"><label>Identificación</label><input id="fent2_identificacion" value="${esc(s.entrega_identificacion||'')}"></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Kilometraje</label><input id="fent2_km" value="${esc(s.entrega_kilometraje||'')}"></div>
        <div class="field"><label>Combustible</label><input id="fent2_combustible" value="${esc(s.entrega_combustible||'')}"></div>
      </div>
      <div class="field"><label>¿Llaves entregadas?</label><select id="fent2_llaves">
        <option value="1" ${s.entrega_llaves_entregadas?'selected':''}>Sí</option>
        <option value="0" ${!s.entrega_llaves_entregadas?'selected':''}>No</option>
      </select></div>
      <div class="field"><label>Deducible pagado y confirmado (fecha)</label><input id="fent2_deducible_confirmado" type="date" value="${esc(s.deducible_pagado_confirmado_en||'')}">
        <p class="subtle" style="margin:2px 0 0;">Distinto de solo haberlo informado (monto ya capturado en Valuación/autorización). Idealmente un día antes de la entrega.</p></div>
      ${s.aseguradora==='GNP'?`<div class="field"><label>¿Se le pidió al cliente contestar la encuesta ahí mismo?</label><select id="fent2_encuesta_gnp">
        <option value="0" ${!s.entrega_encuesta_gnp_solicitada?'selected':''}>No</option>
        <option value="1" ${s.entrega_encuesta_gnp_solicitada?'selected':''}>Sí</option>
      </select></div>`:''}
      <div class="field"><label>Estado de entrega</label><select id="fent2_estado">
        <option value="" ${!s.estado_entrega?'selected':''}>Sin definir</option>
        <option value="listo" ${s.estado_entrega==='listo'?'selected':''}>Listo</option>
        <option value="cita_confirmada" ${s.estado_entrega==='cita_confirmada'?'selected':''}>Cita confirmada</option>
        <option value="entregado_con_observacion" ${s.estado_entrega==='entregado_con_observacion'?'selected':''}>Entregado con observación</option>
        <option value="entregado" ${s.estado_entrega==='entregado'?'selected':''}>Entregado</option>
      </select></div>
      <div class="field"><label>Observación</label><textarea id="fent2_observacion">${esc(s.entrega_observacion||'')}</textarea></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarDetalleEntrega(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarDetalleEntrega(siniestroId){
  try{
    const encuestaEl = document.getElementById('fent2_encuesta_gnp');
    await api('PATCH','/api/siniestros/'+siniestroId, {
      entrega_receptor: document.getElementById('fent2_receptor').value, entrega_identificacion: document.getElementById('fent2_identificacion').value,
      entrega_kilometraje: document.getElementById('fent2_km').value, entrega_combustible: document.getElementById('fent2_combustible').value,
      entrega_llaves_entregadas: Number(document.getElementById('fent2_llaves').value), estado_entrega: document.getElementById('fent2_estado').value,
      entrega_observacion: document.getElementById('fent2_observacion').value,
      deducible_pagado_confirmado_en: document.getElementById('fent2_deducible_confirmado').value,
      ...(encuestaEl ? { entrega_encuesta_gnp_solicitada: Number(encuestaEl.value) } : {})
    });
    toast('Detalle de entrega actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormFiniquito(siniestroId){
  api('GET','/api/siniestros/'+siniestroId).then(s=>{
    showModal(`
      <h3>Finiquito y encuesta</h3>
      <div class="row-flex">
        <div class="field"><label>Estado de finiquito</label><select id="ffin_estado">
          <option value="" ${!s.finiquito_estado?'selected':''}>Pendiente</option>
          <option value="firmado" ${s.finiquito_estado==='firmado'?'selected':''}>Firmado</option>
          <option value="inconformidad_abierta" ${s.finiquito_estado==='inconformidad_abierta'?'selected':''}>Inconformidad abierta</option>
        </select></div>
        <div class="field"><label>Fecha</label><input id="ffin_fecha" type="date" value="${esc(s.finiquito_fecha||'')}"></div>
      </div>
      <div class="field"><label>Observación</label><textarea id="ffin_observacion">${esc(s.finiquito_observacion||'')}</textarea></div>
      <div class="row-flex">
        <div class="field"><label>Estado de encuesta</label><select id="ffin_encuesta">
          <option value="" ${!s.encuesta_estado?'selected':''}>Pendiente</option>
          <option value="enviada" ${s.encuesta_estado==='enviada'?'selected':''}>Enviada</option>
          <option value="respondida" ${s.encuesta_estado==='respondida'?'selected':''}>Respondida</option>
          <option value="no_solicitar" ${s.encuesta_estado==='no_solicitar'?'selected':''}>No pedirla (cliente inconforme)</option>
        </select></div>
        <div class="field"><label>Calificación (1-5)</label><input id="ffin_calificacion" type="number" min="1" max="5" value="${s.encuesta_calificacion!=null?s.encuesta_calificacion:''}"></div>
      </div>
      <div class="field"><label>Comentarios de encuesta</label><textarea id="ffin_comentarios">${esc(s.encuesta_comentarios||'')}</textarea></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarFiniquito(${siniestroId})">Guardar</button></div>
    `);
  });
}
async function guardarFiniquito(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, {
      finiquito_estado: document.getElementById('ffin_estado').value, finiquito_fecha: document.getElementById('ffin_fecha').value,
      finiquito_observacion: document.getElementById('ffin_observacion').value, encuesta_estado: document.getElementById('ffin_encuesta').value,
      encuesta_calificacion: document.getElementById('ffin_calificacion').value||null, encuesta_comentarios: document.getElementById('ffin_comentarios').value
    });
    toast('Finiquito/encuesta actualizado.', 'success');
    closeModal(); render();
  }catch(e){
    if(e.message){ /* el toast del error ya se mostró */ }
  }
}

/* ===================== Modificaciones_Tablero_SC_Control.docx (28-ago-2026) ===================== */

// Modificación 4: resultado del seguimiento posventa (2-3 días después de la entrega).
async function registrarPostventa(siniestroId, resultado){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { postventa_resultado: resultado, postventa_completada: todayISO() });
    toast('Seguimiento posventa registrado.', 'success');
    render();
  }catch(e){}
}

/* ===================== ENTREGADAS CON PENDIENTE (18-nov-2026) =====================
   Roberto: "Hay que crear un apartado para estas unidades que se reparan y entregan dejando algo pendiente ... el
   cliente firma documentación de unidad terminada y se le entrega un vale solo por lo pendiente". Lógica en
   server/valesPendientes.js. Lo cierra cualquiera de oficina o Beto con "Ya se instaló". */
const COLOR_CITA_VALE = { no_llego:'rojo', llego:'ambar', hoy:'azul', sin_cita:'gris', futura:'verde' };
const COLOR_PIEZA_VALE = { lista:'verde', en_camino:'ambar', sin_pedido:'gris' };
/* ===================== Particulares (24-nov-2026) =====================
   Roberto: "un apartado para las unidades particulares ... algo sencillo y que tenga su proceso independiente".
   Beto lo captura con el cliente enfrente ("muchas veces se pierde el seguimiento y no recuerda Beto el monto ni lo
   autorizado a reparar"); cada tarjeta dice el siguiente paso y a quién le toca, con un solo botón. Ver server/particulares.js. */
const PART_QUIEN = { beto_ale:'Beto o Alejandra', beto:'Beto', alejandra:'Alejandra', daniela:'Daniela' }; // 9-dic-2026: beto_ale = autorización del cliente
const PART_ROL = { beto_ale:['beto','atencion_cliente'], beto:['beto'], alejandra:['atencion_cliente'], daniela:['operativo','beto'] };
let PART_CACHE = {};
let PART_HIST = false;
const partDinero = n => n == null || n === '' ? '—' : '$' + Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 });
const partFecha = f => f ? String(f).slice(0, 10).split('-').reverse().join('/') : '';
function partMio(p){ return currentUser && (['admin','jefe'].includes(currentUser.rol) || (PART_ROL[p.quien] || []).includes(currentUser.rol)); }
async function viewParticulares(){
  const r = await api('GET', '/api/particulares' + (PART_HIST ? '?historial=1' : ''));
  const l = r.unidades || [];
  PART_CACHE = {}; l.forEach(p => { PART_CACHE[p.id] = p; });
  const puedeAlta = currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol);
  const grupos = ['beto_ale','alejandra','beto','daniela'].map(q => ({ q, items: l.filter(p => p.quien === q) }));
  const tarjeta = p => cajaInicio(`<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
      <div><div style="font-weight:700;font-size:17px;">🚗 ${esc(p.vehiculo)}${p.placas ? ` <span class="subtle" style="font-weight:400;">${esc(p.placas)}</span>` : ''}</div>
      <div class="subtle">${esc(p.cliente_nombre)}${p.cliente_telefono ? ` · <a href="tel:${esc(p.cliente_telefono)}">${esc(p.cliente_telefono)}</a>` : ''}</div></div>
      <div style="text-align:right;"><b style="font-size:17px;">${partDinero(p.monto)}</b>${p.anticipo_monto ? `<div class="subtle" style="font-size:13px;">anticipo ${partDinero(p.anticipo_monto)}</div>` : ''}</div></div>
    <div style="margin:8px 0;white-space:pre-line;">🔧 ${esc(p.trabajo)}</div>
    ${p.lleva_piezas ? `<div style="margin:0 0 8px;">📦 ${esc(p.piezas || '')}${p.piezas_costo != null ? ` · ${partDinero(p.piezas_costo)} · ${p.piezas_dias} día(s) de surtido` : ''}${p.piezas_llegaron_en ? ' · <b>ya llegaron</b>' : ''}</div>` : ''}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
      <span class="badge ${p.urgente ? 'rojo' : 'ambar'}">${esc(p.texto)}</span>
      ${p.quien ? `<span class="badge gris">Le toca a ${esc(PART_QUIEN[p.quien] || p.quien)}</span>` : ''}
      ${p.fecha_entrega && p.paso !== 'reparar' ? `<span class="badge azul">Entrega ${partFecha(p.fecha_entrega)}</span>` : ''}
    </div>
    ${p.notas ? `<div class="subtle" style="margin-bottom:8px;">${esc(p.notas)}</div>` : ''}
    ${partAutorizacionInfo(p)}
    ${partFotos(p)}
    <div style="display:flex;gap:6px;flex-wrap:wrap;">${partBotones(p)}</div>`);
  // 3-dic-2026: pagos que Roberto marcó "no cuadra" (Alejandra los corrige) y, para Roberto, los que faltan por confirmar.
  const noCuadra = (r.pagos_no_cuadra || []).length && !PART_HIST ? `<h3 style="margin:18px 0 2px;">⚠️ Pagos que no cuadran <span class="badge rojo">${r.pagos_no_cuadra.length}</span></h3>
    <p class="subtle" style="margin:0 0 6px;">Roberto revisó el cobro y no le cuadra. Aclara y vuelve a registrar el pago correcto.</p>
    ${r.pagos_no_cuadra.map(x => cajaInicio(`${partLineaPago(x)}<div style="margin:6px 0 10px;"><span class="badge rojo" style="white-space:normal;">Roberto: ${esc(x.pago_no_cuadra_nota || '')}</span></div>
      ${currentUser && ['atencion_cliente','admin'].includes(currentUser.rol) ? `<button class="btn" onclick="partPago(${x.id}, ${Number(x.pagado_monto) || 0}, '${esc(x.pago_forma || '')}', '${x.concepto === 'anticipo' ? 'anticipo' : 'pago'}')">💵 Corregir ${x.concepto === 'anticipo' ? 'anticipo' : 'pago'}</button>` : ''}`)).join('')}` : '';
  const porConfirmar = !PART_HIST ? seccionPagosPorConfirmar((r.pagos_por_confirmar || []).filter(x => !x.no_cuadra)) : '';
  const cuerpo = PART_HIST ? (l.length ? l.map(p => cajaInicio(`<b>${esc(p.vehiculo)}</b> · ${esc(p.cliente_nombre)} · ${partDinero(p.monto)}<div class="subtle">${p.decision === 'rechaza' ? 'No aceptó' + (p.motivo_rechazo ? ': ' + esc(p.motivo_rechazo) : '') : 'Entregada ' + partFecha(p.entregado_en)}</div>`)).join('') : '<div class="empty">Sin historial.</div>')
    : grupos.filter(g => g.items.length).map(g => `<h3 style="margin:18px 0 2px;">${esc(PART_QUIEN[g.q])} <span class="badge gris">${g.items.length}</span></h3>${g.items.map(tarjeta).join('')}`).join('')
      || '<div class="empty">No hay particulares en proceso.</div>';
  return `<div class="section"><h2 style="margin-top:0;">🙋 Particulares <span class="badge gris">${PART_HIST ? 'historial' : l.length}</span></h2>
    <p class="subtle" style="margin:0 0 10px;">Clientes sin seguro. Cada tarjeta dice el siguiente paso y a quién le toca.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${puedeAlta && !PART_HIST ? '<button class="btn" onclick="partNuevo()">+ Particular</button>' : ''}
      <button class="btn secondary" onclick="PART_HIST=${!PART_HIST};render();">${PART_HIST ? '← En proceso' : 'Historial'}</button>
    </div></div>${porConfirmar}${noCuadra}${cuerpo}`;
}
/* ---- Pagos por confirmar (3-dic-2026) ----
   Roberto: "que yo pueda confirmarte que recibí el pago ... para llevar un control de que se entregó y yo debo ya tener el
   pago ya sea mediante transferencia o efectivo". Solo él confirma; en rojo después de un día. Ver server/particulares.js. */
const PART_FORMA = { efectivo:'💵 Efectivo', transferencia:'🏦 Transferencia', credito:'🧾 A crédito (con factura)' };
function partLineaPago(x){
  return `<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
    <div><div style="font-weight:700;font-size:16px;">🚗 ${esc(x.vehiculo)}${x.placas ? ` <span class="subtle" style="font-weight:400;">${esc(x.placas)}</span>` : ''}</div>
    <div class="subtle">${esc(x.cliente_nombre)}${x.cobro ? ' · cobró ' + esc(x.cobro) : ''} · ${esc(partFecha(x.pagado_en))}${x.entregado_en ? ' · ya entregada' : ''}</div></div>
    <div style="text-align:right;"><b style="font-size:17px;">${partDinero(x.pagado_monto)}</b><div class="subtle" style="font-size:13px;">${esc(PART_FORMA[x.pago_forma] || 'Forma sin indicar')}</div>
    <div class="subtle" style="font-size:12px;">${esc(x.etiqueta || 'Pago del saldo')}</div></div></div>`;
}
function seccionPagosPorConfirmar(items){
  if(!currentUser || currentUser.rol !== 'admin' || !items || !items.length) return '';
  return seccionInicio('pagos', '💵 Pagos por confirmar', 'Particulares que ya se cobraron. Confírmalo cuando tengas el dinero (efectivo en tu mano o la transferencia en tu cuenta). En rojo, los de más de un día; los de crédito con factura, a los 30 días.', items,
    x => cajaInicio(`${partLineaPago(x)}
      <div style="margin:8px 0 10px;"><span class="badge ${x.rojo ? 'rojo' : 'ambar'}">${x.rojo ? `Sin confirmar hace ${x.dias} día(s)` : 'Cobrado hoy'}</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn" onclick="partAccion(${x.id}, 'confirmar_pago', { concepto:'${x.concepto === 'anticipo' ? 'anticipo' : 'pago'}' }, '¿Ya tienes los ${esc(partDinero(x.pagado_monto))}?')">✅ Ya lo recibí</button>
      <button class="btn secondary" onclick="partNoCuadra(${x.id}, '${x.concepto === 'anticipo' ? 'anticipo' : 'pago'}')">⚠️ No cuadra</button></div>`));
}
function partAutorizaRoberto(id){
  showModal(`<h3 style="margin-top:0;">👍 Lo autorizo yo</h3>
    <p class="subtle" style="margin-top:0;">Para trabajos que te autorizan a ti directamente (p. ej. Costco), sin captura del cliente.</p>
    <div class="field"><label>¿Quién lo autorizó o por qué?</label><input id="ar_nota" placeholder="Ej. Mario Guevara (Costco) por teléfono"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'autoriza_roberto', { nota: partVal('ar_nota') })">Autorizar</button></div>`);
}
function partPago(id, sugerido, forma = '', concepto = 'pago'){
  showModal(`<h3 style="margin-top:0;">💵 ${concepto === 'anticipo' ? 'Anticipo de piezas' : 'Pago del saldo'}</h3>
    <div class="field"><label>Monto</label><input id="pg_monto" type="number" inputmode="decimal" value="${sugerido || ''}"></div>
    <div class="field"><label>¿Cómo pagó?</label><select id="pg_forma" style="font-size:16px;"><option value="">Elige…</option>
      <option value="efectivo" ${forma === 'efectivo' ? 'selected' : ''}>Efectivo</option><option value="transferencia" ${forma === 'transferencia' ? 'selected' : ''}>Transferencia</option>
      ${concepto === 'anticipo' ? '' : `<option value="credito" ${forma === 'credito' ? 'selected' : ''}>A crédito / con factura (la empresa paga después)</option>`}</select></div>
    <p class="subtle" style="margin:0 0 6px;">A Roberto le llega para que confirme que ya tiene el dinero.${concepto === 'anticipo' ? '' : ' Con <b>a crédito</b> se puede entregar y el cobro queda pendiente hasta que llegue el pago (pon el total con IVA).'}</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, '${concepto === 'anticipo' ? 'anticipo' : 'pago'}', { monto: partVal('pg_monto'), forma: partVal('pg_forma') })">Guardar</button></div>`);
}
function partNoCuadra(id, concepto = 'pago'){
  showModal(`<h3 style="margin-top:0;">⚠️ ${concepto === 'anticipo' ? 'El anticipo' : 'El pago'} no cuadra</h3>
    <div class="field"><label>¿Qué no cuadra? (le llega a Alejandra)</label><input id="pnc_nota" placeholder="Me entregaron $500 menos"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'pago_no_cuadra', { concepto:'${concepto === 'anticipo' ? 'anticipo' : 'pago'}', nota: partVal('pnc_nota') })">Guardar</button></div>`);
}
// 24-nov-2026. Roberto: "sería bueno que se tomaran las fotos de los daños ya que algunas veces cuando regresa tiene
// un daño adicional en la misma pieza" -> Beto las toma al presupuestar y Ale las ve al recibir la unidad.
function partFotos(p){
  const f = p.fotos || [];
  if(!f.length) return `<div style="margin:0 0 10px;"><span class="badge rojo">📷 Sin fotos del daño</span></div>`;
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px;">${f.map(id => `<img src="/api/particulares/fotos/${Number(id)}?mini=1" alt="Daño" onclick="partVerFoto(${Number(id)})" style="width:72px;height:72px;object-fit:cover;border-radius:8px;cursor:pointer;">`).join('')}</div>`;
}
function partVerFoto(id){
  showModal(`<img src="/api/particulares/fotos/${Number(id)}" alt="Foto del daño" style="max-width:100%;border-radius:10px;display:block;margin:0 auto;">
    <div class="modal-actions"><a class="btn small secondary" href="/api/particulares/fotos/${Number(id)}?descargar=1">⬇ Descargar</a><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`, true);
}
function partTomarFotos(id, aviso){ FotosSC.abrirSubirFotos({ particular:id }, 'recepcion', { titulo:'📷 Fotos del daño', aviso }); }
function partBotones(p){
  const b = [], mio = partMio(p);
  const btn = (txt, fn, cls = 'btn') => `<button class="${cls}" onclick="${fn}">${txt}</button>`;
  if(mio){
    // 9-dic-2026: autorización del cliente por WhatsApp (Beto o Alejandra).
    if(p.paso === 'autorizar') b.push(btn('📲 Mandar trabajos por WhatsApp', `partMandarWA(${p.id})`), btn('✅ Cliente autorizó', `partSubirAutorizacion(${p.id})`, p.aut_enviado_en ? 'btn' : 'btn secondary'));
    // 18-dic-2026 (Roberto: Costco "me dice trabájalo y luego me dices"): Roberto lo autoriza él, sin captura.
    if(p.paso === 'autorizar' && currentUser && currentUser.rol === 'admin') b.push(btn('👍 Lo autorizo yo', `partAutorizaRoberto(${p.id})`, 'btn secondary'));
    if(p.paso === 'adicional') b.push(btn('📲 Mandar adicional por WhatsApp', `partMandarWA(${p.id}, ${p.adicional_id})`), btn('✅ Cliente autorizó', `partSubirAutorizacion(${p.id}, ${p.adicional_id})`, 'btn secondary'),
      btn('❌ No lo quiso', `partAccion(${p.id}, 'adicional_cancelar', { adicional_id:${p.adicional_id} }, '¿Cancelar este adicional? No se va a trabajar.')`, 'btn small ghost'));
    if(p.paso === 'seguimiento') b.push(btn('✅ Ya aceptó', `partDecidir(${p.id})`), btn('❌ No aceptó', `partRechazar(${p.id})`, 'btn secondary'));
    if(p.paso === 'cotizar') b.push(btn('💲 Poner cotización', `partCotizar(${p.id})`));
    if(p.paso === 'anticipo') b.push(btn('💵 Registrar anticipo', `partPago(${p.id}, ${Number(p.piezas_costo) || 0}, '', 'anticipo')`), btn('❌ No aceptó', `partRechazar(${p.id})`, 'btn secondary'));
    if(p.paso === 'piezas') b.push(btn('📦 Ya llegaron las piezas', `partPiezasLlegaron(${p.id}, ${p.en_taller ? 1 : 0})`));
    if(p.paso === 'recibir') b.push(btn(p.en_taller ? '📝 Inventario hecho' : '🚗 Ya llegó', `partRecibir(${p.id}, '${esc(String(p.fecha_entrega || '').slice(0, 10))}')`), ...(!p.en_taller ? [btn('📅 Cita', `partCita(${p.id})`, 'btn secondary')] : []));
    if(p.paso === 'reparar') b.push(btn('✅ Terminada', `partAccion(${p.id}, 'terminado', {}, '¿Ya está terminada y revisada?')`));
    if(p.paso === 'cobrar') b.push(btn('💵 Registrar pago', `partPago(${p.id}, ${Number(p.saldo) || 0})`));
    if(p.paso === 'entregar') b.push(btn('🤝 Entregada', `partAccion(${p.id}, 'entregar', {}, '¿Ya se la llevó el cliente?')`));
  }
  if(currentUser && ['beto','atencion_cliente','operativo','admin','jefe'].includes(currentUser.rol) && ['reparar','recibir','piezas','anticipo'].includes(p.paso))
    b.push(btn('📅 Fecha de entrega', `partFechaEntrega(${p.id}, '${esc(String(p.fecha_entrega || '').slice(0, 10))}')`, 'btn small secondary'));
  if(currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol) && p.decision === 'acepta' && !p.terminado_en && p.paso !== 'adicional')
    b.push(btn('➕ Adicional', `partAdicional(${p.id})`, 'btn small secondary'));
  if(currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol) && !p.entregado_en) b.push(btn('📷 Fotos', `partTomarFotos(${p.id})`, 'btn small secondary'));
  if(currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol)) b.push(btn('✏️', `partEditar(${p.id})`, 'btn small ghost'));
  return b.join('');
}
/* ---- Autorización del cliente por WhatsApp (9-dic-2026) ----
   Roberto (problema con el cliente de la Sorento: "dice que él también pidió trabajar la facia delantera y mi jefe de
   taller asegura que no"): sin firma en pantalla; se le manda por WhatsApp la lista de trabajos y el total, contesta
   AUTORIZO y se guarda la captura. "Que ambos tengan la opción" (Beto y Alejandra). Ver server/particulares.js. */
function partAutorizacionInfo(p){
  const ads = (p.adicionales || []).map(a => `<div style="margin:2px 0;">➕ ${esc(a.trabajo)} · ${partDinero(a.monto)} ${a.autorizado_en
    ? `<span class="badge verde">✅ Autorizó ${partFecha(a.autorizado_en)}</span>${a.captura_id ? ` <a href="#" onclick="partVerFoto(${Number(a.captura_id)});return false;">ver captura</a>` : ''}`
    : `<span class="badge rojo">Sin autorizar: no trabajarlo</span>`}</div>`).join('');
  let principal = '';
  if(p.aut_cliente_en) principal = `<div style="margin:0 0 6px;"><span class="badge verde">✅ ${!p.aut_captura_id && /^Roberto/.test(p.aut_marcado_por || '') ? 'Autorizó ' + esc(p.aut_marcado_por) : 'Cliente autorizó por WhatsApp'} ${partFecha(p.aut_cliente_en)}</span>${p.aut_captura_id ? ` <a href="#" onclick="partVerFoto(${Number(p.aut_captura_id)});return false;">ver captura</a>` : ''}</div>`;
  return principal || ads ? `<div style="margin:0 0 8px;">${principal}${ads}</div>` : '';
}
function partEsCelular(){ return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''); }
function partMandarWA(id, adicionalId){
  const p = PART_CACHE[id]; if(!p) return;
  const ad = adicionalId ? (p.adicionales || []).find(a => a.id === adicionalId) : null;
  const texto = ad ? ad.mensaje : p.aut_mensaje, tel = p.wa_tel || '';
  const url = partEsCelular() ? `https://wa.me/${tel}?text=${encodeURIComponent(texto)}` : `https://web.whatsapp.com/send?${tel ? 'phone=' + tel + '&' : ''}text=${encodeURIComponent(texto)}`;
  window.open(url, '_blank');
  showModal(`<h3 style="margin-top:0;">📲 ¿Ya se lo mandaste?</h3>
    ${!tel ? '<p class="subtle">El cliente no tiene teléfono capturado: elige su chat en WhatsApp (y corrígelo con ✏️).</p>' : ''}
    <div style="white-space:pre-wrap;background:#f4f4f5;border-radius:10px;padding:10px;font-size:14px;margin:0 0 10px;">${esc(texto)}</div>
    <p class="subtle" style="margin:0 0 6px;">Cuando conteste AUTORIZO, toca "Cliente autorizó" y sube la captura de su respuesta.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Todavía no</button><button class="btn" onclick="partAccion(${id}, 'aut_enviado', ${adicionalId ? `{ adicional_id:${adicionalId} }` : '{}'})">Sí, ya se lo mandé</button></div>`);
}
function partSubirAutorizacion(id, adicionalId){
  showModal(`<h3 style="margin-top:0;">✅ El cliente autorizó</h3>
    <p>Sube la captura de pantalla donde el cliente responde <b>AUTORIZO</b> (que se vea su número o nombre y la fecha).</p>
    <div class="field"><input id="pa_captura" type="file" accept="image/*"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" id="pa_btn" onclick="partGuardarAutorizacion(${id}, ${adicionalId || 0})">Guardar</button></div>`);
}
async function partGuardarAutorizacion(id, adicionalId){
  const f = document.getElementById('pa_captura').files[0];
  if(!f){ toast('Elige la captura de la respuesta del cliente.', 'error'); return; }
  const btnG = document.getElementById('pa_btn'); if(btnG){ btnG.disabled = true; btnG.textContent = 'Subiendo…'; }
  const fd = new FormData(); fd.append('foto', f); if(adicionalId) fd.append('adicional_id', String(adicionalId));
  try{
    const r = await fetch(`/api/particulares/${id}/autorizacion`, { method:'POST', body: fd, credentials:'same-origin' });
    const d = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(d.error || 'No se pudo guardar.');
    closeModal(); toast('Autorización guardada.', 'success'); render();
  }catch(e){ toast(e.message, 'error'); if(btnG){ btnG.disabled = false; btnG.textContent = 'Guardar'; } }
}
function partAdicional(id){
  showModal(`<h3 style="margin-top:0;">➕ Trabajo adicional</h3>
    <p class="subtle" style="margin:0 0 8px;">Lo que el cliente pide fuera de lo autorizado. No se trabaja hasta que responda AUTORIZO por WhatsApp.</p>
    <div class="field"><label>¿Qué pidió?</label><input id="pad_trabajo" placeholder="Reparar y pintar fascia delantera"></div>
    <div class="field"><label>Costo adicional</label><input id="pad_monto" type="number" inputmode="decimal" placeholder="$"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'adicional', { trabajo: partVal('pad_trabajo'), monto: partVal('pad_monto') })">Guardar</button></div>`);
}
const partVal = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
function partNuevo(){
  showModal(`<h3 style="margin-top:0;">🙋 Nuevo particular</h3>
    <p class="subtle" style="margin:0 0 8px;">Captúralo con el cliente enfrente.</p>
    <div class="field"><label>Cliente</label><input id="pn_cliente" autocomplete="off"></div>
    <div class="field"><label>Teléfono</label><input id="pn_tel" type="tel" inputmode="tel"></div>
    <div class="field"><label>Vehículo (marca, modelo, año, color)</label><input id="pn_veh" placeholder="Nissan Versa 2019 blanco"></div>
    <div class="field"><label>Placas</label><input id="pn_placas"></div>
    <div class="field"><label>¿Qué se va a hacer? (un trabajo por renglón: es la lista que el cliente va a autorizar por WhatsApp)</label><textarea id="pn_trabajo" rows="4" style="width:100%;box-sizing:border-box;font-size:16px;" placeholder="Reparar y pintar cofre&#10;Reparar y pintar toldo"></textarea></div>
    <div class="field"><label>Monto total</label><input id="pn_monto" type="number" inputmode="decimal" placeholder="$"></div>
    <label style="display:flex;align-items:center;gap:10px;margin:4px 0 12px;font-weight:600;"><input type="checkbox" id="pn_piezas_si" style="width:22px;height:22px;margin:0;" onchange="document.getElementById('pn_piezas_box').style.display=this.checked?'block':'none'"> Lleva piezas a cambio</label>
    <div id="pn_piezas_box" style="display:none;">
      <div class="field"><label>¿Qué piezas?</label><input id="pn_piezas" placeholder="Faro izquierdo"></div>
      <p class="subtle" style="margin:0 0 6px;">Si ya las cotizaste, ponlo. Si no, le llega a Daniela.</p>
      <div style="display:flex;gap:8px;"><div class="field" style="flex:1;"><label>Costo piezas</label><input id="pn_pcosto" type="number" inputmode="decimal"></div>
      <div class="field" style="flex:1;"><label>Días de surtido</label><input id="pn_pdias" type="number" inputmode="numeric"></div></div>
    </div>
    <div class="field"><label>¿Qué dijo el cliente?</label>
      <select id="pn_decision" onchange="partMostrarDecision()" style="font-size:16px;">
        <option value="deja">Acepta y lo deja hoy</option><option value="cita">Acepta y lo trae otro día</option>
        <option value="pensando">Lo va a pensar</option><option value="rechaza">No acepta</option></select></div>
    <div id="pn_cita_box" style="display:none;" class="field"><label>Día que lo trae</label><input id="pn_cita" type="date"></div>
    <div id="pn_entrega_box" class="field"><label>Fecha de entrega que le diste</label><input id="pn_entrega" type="date"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partGuardarNuevo()">Guardar</button></div>`);
}
function partMostrarDecision(){
  const d = partVal('pn_decision');
  document.getElementById('pn_cita_box').style.display = d === 'cita' ? 'block' : 'none';
  document.getElementById('pn_entrega_box').style.display = d === 'deja' || d === 'cita' ? 'block' : 'none';
}
async function partGuardarNuevo(){
  const d = partVal('pn_decision'), piezas = document.getElementById('pn_piezas_si').checked;
  try{
    const nuevo = await api('POST', '/api/particulares', { cliente_nombre: partVal('pn_cliente'), cliente_telefono: partVal('pn_tel'), vehiculo: partVal('pn_veh'), placas: partVal('pn_placas'),
      trabajo: partVal('pn_trabajo'), monto: partVal('pn_monto'), lleva_piezas: piezas ? 1 : 0, piezas: piezas ? partVal('pn_piezas') : '',
      piezas_costo: piezas ? partVal('pn_pcosto') : '', piezas_dias: piezas ? partVal('pn_pdias') : '',
      decision: d === 'deja' || d === 'cita' ? 'acepta' : d, en_taller: d === 'deja' ? 1 : 0, fecha_cita: d === 'cita' ? partVal('pn_cita') : '', fecha_entrega: partVal('pn_entrega') });
    closeModal(); toast('Particular guardado.', 'success'); render();
    if(nuevo && nuevo.id && d !== 'rechaza') partTomarFotos(nuevo.id, 'Toma fotos de los daños con el cliente presente: sirven por si al regresar trae un golpe nuevo en la misma pieza.');
  }catch(e){}
}
async function partAccion(id, accion, datos = {}, confirmar){
  if(confirmar){
    showModal(`<h3 style="margin-top:0;">${esc(confirmar)}</h3><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, '${accion}', ${JSON.stringify(datos).replace(/"/g, '&quot;')})">Sí</button></div>`);
    return;
  }
  try{ await api('POST', `/api/particulares/${id}/accion`, { accion, ...datos }); closeModal(); toast('Listo.', 'success'); render(); }catch(e){}
}
function partDecidir(id){
  showModal(`<h3 style="margin-top:0;">¿El cliente aceptó?</h3>
    <div class="field"><select id="pd_tipo" style="font-size:16px;" onchange="document.getElementById('pd_cita_box').style.display=this.value==='cita'?'block':'none'"><option value="deja">Lo deja hoy</option><option value="cita">Lo trae otro día</option></select></div>
    <div id="pd_cita_box" style="display:none;" class="field"><label>Día que lo trae</label><input id="pd_cita" type="date"></div>
    <div class="field"><label>Fecha de entrega</label><input id="pd_entrega" type="date"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'decision', { decision:'acepta', en_taller: partVal('pd_tipo')==='deja'?1:0, fecha_cita: partVal('pd_cita'), fecha_entrega: partVal('pd_entrega') })">Guardar</button></div>`);
}
function partRechazar(id){
  showModal(`<h3 style="margin-top:0;">No aceptó</h3><div class="field"><label>¿Por qué? (opcional)</label><input id="pr_motivo" placeholder="Le pareció caro"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'decision', { decision:'rechaza', motivo_rechazo: partVal('pr_motivo') })">Guardar</button></div>`);
}
function partCotizar(id){
  showModal(`<h3 style="margin-top:0;">Cotización de piezas</h3>
    <div class="field"><label>Costo de las piezas</label><input id="pc_costo" type="number" inputmode="decimal"></div>
    <div class="field"><label>Días de surtido</label><input id="pc_dias" type="number" inputmode="numeric"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'cotizar', { piezas_costo: partVal('pc_costo'), piezas_dias: partVal('pc_dias') })">Guardar</button></div>`);
}
function partMonto(id, accion, titulo, sugerido){
  showModal(`<h3 style="margin-top:0;">${esc(titulo)}</h3><div class="field"><label>Monto</label><input id="pm_monto" type="number" inputmode="decimal" value="${sugerido || ''}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, '${accion}', { monto: partVal('pm_monto') })">Guardar</button></div>`);
}
function partPiezasLlegaron(id, enTaller){
  showModal(`<h3 style="margin-top:0;">📦 Ya llegaron las piezas</h3>
    ${enTaller ? '<p>La unidad ya está en el taller: Beto puede empezar.</p>' : '<p>La unidad está circulando. Si ya tiene día para traerla, ponlo (si no, Alejandra le da cita).</p><div class="field"><label>Día que la trae</label><input id="pp_cita" type="date"></div>'}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'piezas_llegaron', { fecha_cita: partVal('pp_cita') })">Guardar</button></div>`);
}
async function partRecibir(id, entrega){
  let fotos = [];
  try{ const r = await api('GET', '/api/particulares'); fotos = ((r.unidades || []).find(x => x.id === id) || {}).fotos || []; }catch(e){}
  showModal(`<h3 style="margin-top:0;">Recibir unidad</h3><p>Haz su inventario como siempre.</p>
    ${fotos.length ? `<p style="margin:6px 0;"><b>Compara con las fotos del presupuesto.</b> Si trae un daño nuevo, avísale al cliente antes de recibirla y toma foto.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">${fotos.map(f => `<a href="/api/particulares/fotos/${Number(f)}" target="_blank"><img src="/api/particulares/fotos/${Number(f)}?mini=1" alt="Daño" style="width:80px;height:80px;object-fit:cover;border-radius:8px;"></a>`).join('')}</div>`
      : '<p class="subtle">No hay fotos del presupuesto: toma fotos del daño al recibirla.</p>'}
    <div class="field"><label>Fecha de entrega</label><input id="prc_entrega" type="date" value="${esc(entrega)}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'recibir', { fecha_entrega: partVal('prc_entrega') })">Ya la recibí</button></div>`);
}
function partCita(id){
  showModal(`<h3 style="margin-top:0;">📅 Cita</h3><div class="field"><label>Día que la trae</label><input id="pci_cita" type="date"></div>
    <div class="field"><label>Fecha de entrega (opcional)</label><input id="pci_entrega" type="date"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'cita', { fecha_cita: partVal('pci_cita'), fecha_entrega: partVal('pci_entrega') })">Guardar</button></div>`);
}
function partFechaEntrega(id, actual){
  showModal(`<h3 style="margin-top:0;">📅 Fecha de entrega</h3><div class="field"><input id="pfe" type="date" value="${esc(actual)}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partAccion(${id}, 'fecha_entrega', { fecha_entrega: partVal('pfe') })">Guardar</button></div>`);
}
async function partEditar(id){
  const r = await api('GET', '/api/particulares');
  const p = (r.unidades || []).find(x => x.id === id); if(!p) return;
  const campo = (k, t, tipo = 'text') => `<div class="field"><label>${t}</label><input id="pe_${k}" type="${tipo}" value="${esc(p[k] == null ? '' : String(p[k]))}"></div>`;
  showModal(`<h3 style="margin-top:0;">✏️ Corregir datos</h3>${campo('cliente_nombre', 'Cliente')}${campo('cliente_telefono', 'Teléfono', 'tel')}${campo('vehiculo', 'Vehículo')}${campo('placas', 'Placas')}
    ${campo('trabajo', '¿Qué se va a hacer?')}${campo('monto', 'Monto total', 'number')}${p.lleva_piezas ? campo('piezas', 'Piezas') : ''}${campo('notas', 'Notas')}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="partGuardarEdicion(${id}, ${p.lleva_piezas ? 1 : 0})">Guardar</button></div>`);
}
async function partGuardarEdicion(id, conPiezas){
  const b = {}; for(const k of ['cliente_nombre','cliente_telefono','vehiculo','placas','trabajo','monto','notas'].concat(conPiezas ? ['piezas'] : [])) b[k] = partVal('pe_' + k);
  try{ await api('PATCH', '/api/particulares/' + id, b); closeModal(); toast('Guardado.', 'success'); render(); }catch(e){}
}

async function viewVales(){
  const r = await api('GET', '/api/vales-pendientes/apartado');
  const puedeCita = currentUser && ['atencion_cliente','vanessa','admin','jefe'].includes(currentUser.rol);
  const puedeLlegada = currentUser && ['beto','atencion_cliente','admin','jefe'].includes(currentUser.rol);
  const lista = r.vales || [];
  const tarjetas = lista.map(v => cajaInicio(`${encabezadoUnidad(v.siniestro_id, v.vehiculo, v.numero, [v.placas, v.aseguradora, v.cliente_nombre].filter(Boolean).map(esc).join(' · '))}
    <div style="font-size:16px;margin:4px 0 8px;">🧾 <b>Pendiente:</b> ${esc(v.pieza_pendiente)}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <span class="badge gris">Entregada ${v.entregada ? esc(fechaCorta(v.entregada)) + ' (' + diasTexto(v.dias_desde_entrega) + ')' : '—'}</span>
      <span class="badge ${COLOR_PIEZA_VALE[v.pieza.estado] || 'gris'}">${esc(v.pieza.texto)}</span>
      <span class="badge ${COLOR_CITA_VALE[v.cita.estado] || 'gris'}">${esc(v.cita.texto)}</span>
    </div>
    ${v.notas ? `<div class="subtle" style="margin-top:6px;">${esc(v.notas)}</div>` : ''}
    ${v.fotos.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${v.fotos.map(f => `<img src="/api/fotos/${Number(f)}/imagen?mini=1" alt="Vale" onclick="FotosSC.verFoto(${Number(f)})" style="width:72px;height:72px;object-fit:cover;border-radius:8px;cursor:pointer;">`).join('')}</div>` : ''}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
      <button class="btn" onclick="valeResolver(${v.id}, ${JSON.stringify(String(v.pieza_pendiente)).replace(/"/g, '&quot;')})">✅ Ya se instaló</button>
      ${puedeLlegada && v.cita.estado !== 'llego' ? `<button class="btn secondary" onclick="valeLlego(${v.siniestro_id})">🚗 Ya llegó</button>` : ''}
      ${puedeCita ? `<button class="btn small secondary" onclick="aleCambiarCita(${v.siniestro_id}, '${esc(String(v.cita_fecha || '').slice(0, 10))}')">📅 ${v.cita_fecha ? 'Cambiar cita' : 'Agendar cita'}</button>` : ''}
      ${v.cliente_telefono ? `<button class="btn small secondary" onclick="window.open(linkWhatsapp('${esc(String(v.cliente_telefono).replace(/\D/g, '').slice(-10))}', ''), '_blank')">📲 Escribirle</button>` : ''}
      <button class="btn small ghost" onclick="FotosSC.abrirSubirFotos(${v.siniestro_id}, 'vale', { titulo:'Foto del vale' })">📷 ${v.fotos.length ? 'Otra foto' : 'Foto del vale'}</button>
    </div>`)).join('');
  return `<div class="section"><h2 style="margin-top:0;">🧾 Entregadas con pendiente <span class="badge ${lista.length ? 'ambar' : 'verde'}">${lista.length}</span></h2>
    <p class="subtle" style="margin:0;">Unidades que ya se entregaron (y se pueden cobrar) pero el cliente se llevó un vale por algo pendiente. No se archivan ni se cierran hasta que se instale lo pendiente.</p></div>
    ${lista.length ? tarjetas : '<div class="empty">No hay unidades entregadas con pendiente. ✅</div>'}`;
}
function valeResolver(valeId, pieza){
  showModal(`<h3>¿Ya se instaló?</h3>
    <p><b>${esc(pieza)}</b></p>
    <div class="field"><label>Nota (opcional)</label><input id="vale_res_nota" placeholder="Ej. instalada por Fidel"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="valeGuardarResolver(${valeId})">✅ Sí, ya quedó</button></div>`);
}
async function valeGuardarResolver(valeId){
  try{
    await api('POST', '/api/vales-pendientes/' + valeId + '/resolver', { nota: document.getElementById('vale_res_nota').value });
    toast('Listo: el pendiente quedó cerrado.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function valeLlego(siniestroId){
  try{
    await api('POST', '/api/llegada/' + siniestroId);
    toast('Registrado: ya está en el taller para instalar lo pendiente.', 'success');
    render();
  }catch(e){}
}

// Modificación 3: vale pendiente por pieza que quedó fuera al momento de la entrega.
function abrirFormNuevoVale(siniestroId){
  showModal(`
    <h3>Registrar vale pendiente</h3>
    <div class="field"><label>Pieza pendiente</label><input id="fvale_pieza" placeholder="Ej. emblema trasero"></div>
    <div class="row-flex">
      <div class="field"><label>Fecha de entrega del vehículo</label><input id="fvale_fentrega" type="date" value=""><div class="subtle">Si la dejas vacía se toma la fecha de entrega de la unidad.</div></div>
      <div class="field"><label>Fecha estimada de llegada</label><input id="fvale_fllegada" type="date"></div>
    </div>
    <div class="field"><label>Notas</label><textarea id="fvale_notas"></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarVale(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarVale(siniestroId){
  const pieza = document.getElementById('fvale_pieza').value.trim();
  if(!pieza){ toast('Indica qué pieza quedó pendiente.', 'error'); return; }
  try{
    await api('POST','/api/vales-pendientes', {
      siniestro_id: siniestroId, pieza_pendiente: pieza,
      fecha_entrega_vehiculo: document.getElementById('fvale_fentrega').value,
      fecha_estimada_llegada: document.getElementById('fvale_fllegada').value,
      notas: document.getElementById('fvale_notas').value
    });
    toast('Vale pendiente registrado.', 'success');
    closeModal(); render();
  }catch(e){}
}
function abrirFormEditarVale(valeId){
  api('GET','/api/vales-pendientes?estado=todos').then(lista=>{
    const v = lista.find(x=>x.id===valeId);
    if(!v){ toast('Vale no encontrado.', 'error'); return; }
    showModal(`
      <h3>Actualizar vale pendiente</h3>
      <div class="field"><label>Pieza pendiente</label><input id="fvale2_pieza" value="${esc(v.pieza_pendiente)}"></div>
      <div class="field"><label>Fecha estimada de llegada</label><input id="fvale2_fllegada" type="date" value="${esc(v.fecha_estimada_llegada||'')}"></div>
      <div class="field"><label>Estado</label><select id="fvale2_estado">
        <option value="pendiente" ${v.estado==='pendiente'?'selected':''}>Pendiente</option>
        <option value="surtido" ${v.estado==='surtido'?'selected':''}>Resuelto (instalado)</option>
        <option value="cancelado" ${v.estado==='cancelado'?'selected':''}>Cancelado</option>
      </select></div>
      <div class="field"><label>Notas</label><textarea id="fvale2_notas">${esc(v.notas||'')}</textarea></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionVale(${valeId})">Guardar</button></div>
    `);
  });
}
async function guardarEdicionVale(valeId){
  try{
    await api('PATCH','/api/vales-pendientes/'+valeId, {
      pieza_pendiente: document.getElementById('fvale2_pieza').value,
      fecha_estimada_llegada: document.getElementById('fvale2_fllegada').value,
      estado: document.getElementById('fvale2_estado').value,
      notas: document.getElementById('fvale2_notas').value
    });
    toast('Vale actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

// Modificación 2: discrepancia con proveedor (marcó entregado sin haber enviado).
function abrirFormNuevaDiscrepancia(siniestroId){
  showModal(`
    <h3>Registrar discrepancia con proveedor</h3>
    <div class="field"><label>Descripción</label><textarea id="fdisc_descripcion" placeholder="Qué pieza, qué marcó el sistema"></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Fecha en que el sistema marcó "entregado"</label><input id="fdisc_fmarcado" type="date"></div>
      <div class="field"><label>Fecha real de llegada</label><input id="fdisc_freal" type="date"></div>
    </div>
    <div class="field"><label><input id="fdisc_nollego" type="checkbox"> No llegó (todavía)</label></div>
    <div class="field"><label>Fecha de correo avisando la discrepancia</label><input id="fdisc_fcorreo" type="date"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarDiscrepancia(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarDiscrepancia(siniestroId){
  const descripcion = document.getElementById('fdisc_descripcion').value.trim();
  if(!descripcion){ toast('Describe la discrepancia.', 'error'); return; }
  try{
    await api('POST','/api/discrepancias-proveedor', {
      siniestro_id: siniestroId, descripcion,
      fecha_marcado_entregado: document.getElementById('fdisc_fmarcado').value,
      fecha_real_llegada: document.getElementById('fdisc_freal').value,
      no_llego: document.getElementById('fdisc_nollego').checked ? 1 : 0,
      correo_enviado_en: document.getElementById('fdisc_fcorreo').value
    });
    toast('Discrepancia registrada.', 'success');
    closeModal(); render();
  }catch(e){}
}
function abrirFormEditarDiscrepancia(discrepanciaId){
  api('GET','/api/discrepancias-proveedor').then(lista=>{
    const d = lista.find(x=>x.id===discrepanciaId);
    if(!d){ toast('Discrepancia no encontrada.', 'error'); return; }
    showModal(`
      <h3>Actualizar discrepancia</h3>
      <div class="field"><label>Descripción</label><textarea id="fdisc2_descripcion">${esc(d.descripcion)}</textarea></div>
      <div class="field"><label>Fecha real de llegada</label><input id="fdisc2_freal" type="date" value="${esc(d.fecha_real_llegada||'')}"></div>
      <div class="field"><label><input id="fdisc2_nollego" type="checkbox" ${d.no_llego?'checked':''}> No llegó</label></div>
      <div class="field"><label>Fecha de correo avisando</label><input id="fdisc2_fcorreo" type="date" value="${esc(d.correo_enviado_en||'')}"></div>
      <div class="field"><label>Estado</label><select id="fdisc2_estado">
        <option value="abierta" ${d.estado==='abierta'?'selected':''}>Abierta</option>
        <option value="resuelta" ${d.estado==='resuelta'?'selected':''}>Resuelta</option>
      </select></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionDiscrepancia(${discrepanciaId})">Guardar</button></div>
    `);
  });
}
async function guardarEdicionDiscrepancia(discrepanciaId){
  try{
    await api('PATCH','/api/discrepancias-proveedor/'+discrepanciaId, {
      descripcion: document.getElementById('fdisc2_descripcion').value,
      fecha_real_llegada: document.getElementById('fdisc2_freal').value,
      no_llego: document.getElementById('fdisc2_nollego').checked ? 1 : 0,
      correo_enviado_en: document.getElementById('fdisc2_fcorreo').value,
      estado: document.getElementById('fdisc2_estado').value
    });
    toast('Discrepancia actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

async function abrirFormCapturaEnvio(siniestroId){
  const s = await api('GET','/api/siniestros/'+siniestroId);
  showModal(`
    <h3>Captura y envío (Orlando + Vanessa)</h3>
    <div class="field"><label>Fecha de borrador de captura</label><input id="fcap_borrador" type="date" value="${s.fecha_borrador_captura||''}" ${s.fecha_borrador_captura?'disabled':''}></div>
    ${s.fecha_borrador_captura?'<div class="subtle">Ya quedó registrada (gana el primer registro); no se puede cambiar.</div>':''}
    <div class="row-flex">
      <div class="field"><label><input id="fcap_excel" type="checkbox" ${s.excel_capturado?'checked':''}> Excel capturado</label>${s.excel_capturado_fecha?`<div class="subtle">Desde: ${s.excel_capturado_fecha}</div>`:''}</div>
      <div class="field"><label><input id="fcap_fotos" type="checkbox" ${s.fotos_completas?'checked':''}> Fotos completas</label>${s.fotos_completas_fecha?`<div class="subtle">Desde: ${s.fotos_completas_fecha}</div>`:''}</div>
      <div class="field"><label><input id="fcap_enviado" type="checkbox" ${s.enviado_propietario?'checked':''}> ${s.tipo_reparacion==='AUTO_SURTIDO'?'Enviado a Daniela':'Enviado al propietario'}</label>${s.enviado_propietario_fecha?`<div class="subtle">Desde: ${fmtFecha(s.enviado_propietario_fecha)}</div>`:''}</div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarCapturaEnvio(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarCapturaEnvio(siniestroId){
  try{
    const payload = {
      excel_capturado: document.getElementById('fcap_excel').checked ? 1 : 0,
      fotos_completas: document.getElementById('fcap_fotos').checked ? 1 : 0,
      enviado_propietario: document.getElementById('fcap_enviado').checked ? 1 : 0
    };
    const borradorEl = document.getElementById('fcap_borrador');
    if(borradorEl && !borradorEl.disabled && borradorEl.value){ payload.fecha_borrador_captura = borradorEl.value; }
    await api('PATCH','/api/siniestros/'+siniestroId, payload);
    toast('Captura y envío actualizados.', 'success');
    closeModal(); render();
  }catch(e){
    if(e.message){ /* el toast del error ya se mostró */ }
  }
}

/* ===================== Puntos 5-8 PORTAL SC (Orlando, 8-sep-2026): Autosurtidos ===================== */
function abrirFormNuevaPiezaAutosurtido(siniestroId){
  showModal(`
    <h3>Agregar pieza de autosurtido</h3>
    <div class="field"><label>Pieza</label><input id="fap_pieza" placeholder="Descripción de la pieza"></div>
    <div class="row-flex">
      <div class="field"><label>Costo</label><input id="fap_costo" type="number" step="0.01" placeholder="0.00"></div>
      <div class="field"><label>Tiempo de entrega</label><input id="fap_tiempo" placeholder="Ej. 3 días"></div>
    </div>
    <div class="field"><label>Origen del proveedor</label>
      <select id="fap_origen" onchange="document.getElementById('fap_link_wrap').style.display=this.value==='Mercado Libre'?'block':'none'">
        <option value="">-- Selecciona --</option>
        <option>Radec</option><option>Grimex</option><option>Agencia</option><option>Mercado Libre</option><option>Otro</option>
      </select>
    </div>
    <div class="field"><label>Nombre del proveedor</label><input id="fap_nombre" placeholder="Ej. Radec sucursal Toluca"></div>
    <div class="field" id="fap_link_wrap" style="display:none;"><label>Link del producto (Mercado Libre)</label><input id="fap_link" placeholder="https://..."><div class="subtle">El link se manda al equipo por WhatsApp de forma manual -- este sistema no lo envía solo.</div></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaPiezaAutosurtido(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevaPiezaAutosurtido(siniestroId){
  try{
    await api('POST','/api/autosurtido-piezas', {
      siniestro_id: siniestroId,
      pieza: document.getElementById('fap_pieza').value,
      costo: document.getElementById('fap_costo').value,
      tiempo_entrega: document.getElementById('fap_tiempo').value,
      proveedor_origen: document.getElementById('fap_origen').value || null,
      proveedor_nombre: document.getElementById('fap_nombre').value,
      proveedor_link: document.getElementById('fap_link') ? document.getElementById('fap_link').value : ''
    });
    toast('Pieza agregada.', 'success');
    closeModal(); render();
  }catch(e){}
}
// 26-nov-2026. Roberto: "aquí si ya tengo proveedor y fecha ¿dónde puedo agregarlo? cuando doy click me manda a su
// ficha pero no tengo donde agregar los datos" -> "Abrir para cotizar" llevaba a la pestaña Pedidos y el formulario
// estaba en "Admisión / técnica". Ahora el botón abre aquí mismo la ventanita para completar costo, entrega y proveedor.
async function danCotizarAutosurtido(siniestroId){
  const filas = await api('GET','/api/autosurtido-piezas?siniestro_id='+siniestroId);
  const faltan = filas.filter(p => !p.requisitada);
  const lista = faltan.length ? faltan : filas;
  if(!lista.length){ toast('Esta unidad no tiene piezas de autosurtido.', 'warn'); return; }
  if(lista.length === 1) return abrirFormEditarPiezaAutosurtido(lista[0].id, siniestroId);
  showModal(`<h3>🛒 Piezas por cotizar</h3>
    <p class="subtle" style="margin-top:0;">Elige la pieza para poner costo, tiempo de entrega y proveedor.</p>
    ${lista.map(p => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <span>${esc(p.pieza || '—')}${p.requisitada ? ' <span class="badge verde">Completa</span>' : ''}</span>
      <button class="btn small" onclick="abrirFormEditarPiezaAutosurtido(${p.id}, ${Number(siniestroId)})">Completar</button></div>`).join('')}
    <div class="modal-actions"><button class="btn secondary" onclick="goSiniestro(${Number(siniestroId)});closeModal();">Ver ficha</button><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`);
}
async function abrirFormEditarPiezaAutosurtido(piezaId, siniestroId){
  const filas = await api('GET','/api/autosurtido-piezas?siniestro_id='+siniestroId);
  const p = filas.find(x=>String(x.id)===String(piezaId));
  if(!p){ toast('Pieza no encontrada.', 'error'); return; }
  showModal(`
    <h3>Editar pieza de autosurtido</h3>
    <div class="field"><label>Pieza</label><input id="fap_pieza" value="${esc(p.pieza||'')}"></div>
    <div class="row-flex">
      <div class="field"><label>Costo</label><input id="fap_costo" type="number" step="0.01" value="${p.costo!=null?p.costo:''}"></div>
      <div class="field"><label>Tiempo de entrega</label><input id="fap_tiempo" value="${esc(p.tiempo_entrega||'')}"></div>
    </div>
    <div class="field"><label>Origen del proveedor</label>
      <select id="fap_origen" onchange="document.getElementById('fap_link_wrap').style.display=this.value==='Mercado Libre'?'block':'none'">
        <option value="">-- Selecciona --</option>
        ${['Radec','Grimex','Agencia','Mercado Libre','Otro'].map(o=>`<option ${p.proveedor_origen===o?'selected':''}>${o}</option>`).join('')}
      </select>
    </div>
    <div class="field"><label>Nombre del proveedor</label><input id="fap_nombre" value="${esc(p.proveedor_nombre||'')}"></div>
    <div class="field" id="fap_link_wrap" style="${p.proveedor_origen==='Mercado Libre'?'':'display:none;'}"><label>Link del producto (Mercado Libre)</label><input id="fap_link" value="${esc(p.proveedor_link||'')}"><div class="subtle">El link se manda al equipo por WhatsApp de forma manual -- este sistema no lo envía solo.</div></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionPiezaAutosurtido(${piezaId})">Guardar</button></div>
  `);
}
async function guardarEdicionPiezaAutosurtido(piezaId){
  try{
    await api('PATCH','/api/autosurtido-piezas/'+piezaId, {
      pieza: document.getElementById('fap_pieza').value,
      costo: document.getElementById('fap_costo').value,
      tiempo_entrega: document.getElementById('fap_tiempo').value,
      proveedor_origen: document.getElementById('fap_origen').value || null,
      proveedor_nombre: document.getElementById('fap_nombre').value,
      proveedor_link: document.getElementById('fap_link') ? document.getElementById('fap_link').value : ''
    });
    toast('Pieza actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function eliminarPiezaAutosurtido(piezaId, siniestroId){
  const ok = await confirmDialog('¿Eliminar esta pieza de autosurtido?', { textoOk:'Sí, eliminar' });
  if(!ok) return;
  try{
    await api('DELETE','/api/autosurtido-piezas/'+piezaId);
    toast('Pieza eliminada.', 'success');
    render();
  }catch(e){}
}
async function marcarAutosurtidoCotizado(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { autosurtido_cotizado_en: todayISO() });
    toast('Cotización marcada como terminada.', 'success');
    render();
  }catch(e){}
}
async function marcarAutosurtidoReingreso(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { autosurtido_reingreso_en: todayISO() });
    toast('Reingreso físico registrado.', 'success');
    render();
  }catch(e){}
}
async function marcarAutosurtidoInventario(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { autosurtido_inventario_cargado: 1 });
    toast('Carga de inventario condicional registrada.', 'success');
    render();
  }catch(e){}
}

async function intentarCerrarSiniestro(siniestroId){
  const ok = await confirmDialog('¿Cerrar este siniestro? Solo se puede si todos sus pedidos están recibidos/cancelados y ya se registró la entrega.', { textoOk:'Sí, cerrar' });
  if(!ok) return;
  try{
    await api('PATCH', `/api/siniestros/${siniestroId}/cerrar`, {});
    toast('Siniestro cerrado.', 'success');
    render();
  }catch(e){
    if(e.data && e.data.detalle){
      showModal(`<h3>No se puede cerrar todavía</h3><ul>${e.data.detalle.map(d=>`<li>${esc(d)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Entendido</button></div>`);
    }
  }
}

// Hallazgo A-07 (Informe Daniela): cambiar el estatus de un pedido ya no es un efecto secundario de tocar
// el <select> por accidente -- ahora es una acción explícita con confirmación y motivo, para dejar rastro
// de por qué cambió (visible después en la línea de tiempo/auditoría del expediente).
async function cambiarEstatusOperativo(pedidoId, val, estatusActual, selEl){
  if(val === estatusActual) return;
  if(val === 'Cancelado'){
    showModal(`
      <h3>Cancelar pedido</h3>
      <p class="subtle">Requerimiento de Daniela: todo pedido cancelado debe conservar su motivo.</p>
      <div class="field"><label>Motivo</label>
        <select id="fcanc_motivo_sel" onchange="document.getElementById('fcanc_motivo_otro').style.display=this.value==='Otro'?'block':'none'">
          <option>Reasignación de proveedor</option><option>Pérdida total</option><option>Unidad que no repara</option><option>Otro</option>
        </select>
        <textarea id="fcanc_motivo_otro" style="display:none;margin-top:6px;" placeholder="Describe el motivo"></textarea>
      </div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal();render()">Cancelar</button><button class="btn" onclick="guardarCancelacionPedido(${pedidoId})">Guardar</button></div>
    `);
    return;
  }
  showModal(`
    <h3>Cambiar estatus</h3>
    <p class="subtle">De <b>${esc(estatusActual)}</b> a <b>${esc(val)}</b>. Confirma para aplicar el cambio.</p>
    <div class="field"><label>Motivo (opcional, queda registrado en la línea de tiempo)</label>
      <textarea id="fce_motivo" placeholder="Ej. proveedor confirmó factura, cliente autorizó, etc."></textarea>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal();render()">Cancelar</button><button class="btn" onclick="confirmarCambioEstatusPedido(${pedidoId}, '${esc(val).replace(/'/g,"\\'")}')">Confirmar cambio</button></div>
  `);
}
async function confirmarCambioEstatusPedido(pedidoId, val){
  const motivo = document.getElementById('fce_motivo').value.trim();
  await api('PATCH','/api/pedidos/'+pedidoId, { estatus_operativo: val, motivo_estatus: motivo });
  toast('Estatus actualizado.', 'success');
  closeModal(); render();
}
async function guardarCancelacionPedido(pedidoId){
  const sel = document.getElementById('fcanc_motivo_sel').value;
  const motivo = sel === 'Otro' ? document.getElementById('fcanc_motivo_otro').value.trim() : sel;
  if(!motivo){ toast('Describe el motivo de cancelación.', 'error'); return; }
  try{
    await api('PATCH','/api/pedidos/'+pedidoId, { estatus_operativo:'Cancelado', motivo_cancelacion: motivo });
    toast('Pedido cancelado.', 'success');
    closeModal(); render();
  }catch(e){}
}

async function marcarRecibida(piezaId){
  const ok = await confirmDialog('¿Confirmas que esta pieza llegó correctamente y la recibiste tú, '+ (currentUser?currentUser.nombre:'') +'? Quedará registrada con tu usuario y la hora actual.', { textoOk:'Sí, marcar recibida' });
  if(!ok) return;
  try{
    await api('POST', `/api/piezas/${piezaId}/recibir`);
    toast('Pieza marcada como recibida.', 'success');
    render();
  }catch(e){ /* el mensaje de bloqueo por incidencia ya se mostró en el toast */ }
}

/* ===================== FORMULARIOS: PIEZAS / INCIDENCIAS / RESPUESTAS / ARCHIVOS ===================== */
// Solicitud de Daniela (7-sep-2026): 'Sin proveedor' ya no se ofrece como opción nueva al editar una
// pieza (deja de ser una categoría del tablero). OJO: el formulario de edición SIEMPRE envía el valor
// seleccionado del <select> al guardar (ver guardarEdicionPieza) -- si simplemente se quitara esta opción
// de la lista, editar una pieza que YA está en 'Sin proveedor' habría cambiado su estatus sin que nadie
// lo pidiera, la primera vez que alguien abriera y guardara ese formulario (ej. solo para corregir la
// descripción). abrirFormEditarPieza() agrega el valor actual de vuelta si no está en esta lista, para
// que el dato existente nunca se toque por accidente.
const ESTATUS_PIEZA_OPCIONES = ['Asignada','Confirmada','Facturada','En tránsito','Entregada por proveedor','Recibida físicamente','Devuelta','Incorrecta/dañada','Cancelada'];
async function abrirFormNuevaPieza(){
  const pedidoId = document.getElementById('piezaPedidoSel').value;
  const proveedores = await api('GET','/api/proveedores');
  showModal(`
    <h3>Agregar pieza</h3>
    <div class="field"><label>Descripción</label><input id="fz_desc" placeholder="Espejo lateral derecho"></div>
    <div class="row-flex">
      <div class="field"><label>Número de parte</label><input id="fz_parte"></div>
      <div class="field"><label>Tipo</label><select id="fz_tipo"><option>Original</option><option>Genérica</option><option>Usada</option></select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Proveedor</label><select id="fz_prov"><option value="">Selecciona proveedor</option>${proveedores.map(pv=>`<option value="${pv.id}">${esc(pv.razon_social)}</option>`).join('')}</select></div>
      <div class="field"><label>Cantidad</label><input id="fz_cant" type="number" value="1" min="1"></div>
    </div>
    <div class="field"><label>Fecha prometida</label><input id="fz_fecha" type="date" value="${todayISO()}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaPieza(${pedidoId})">Guardar</button></div>
  `);
}
async function guardarNuevaPieza(pedidoId){
  const descripcion = document.getElementById('fz_desc').value.trim();
  if(!descripcion){ toast('La descripción es obligatoria.', 'error'); return; }
  try{
    await api('POST','/api/piezas', {
      pedido_id: pedidoId, descripcion, numero_parte: document.getElementById('fz_parte').value,
      tipo: document.getElementById('fz_tipo').value, proveedor_id: document.getElementById('fz_prov').value || null,
      cantidad: +document.getElementById('fz_cant').value,
      fecha_prometida: document.getElementById('fz_fecha').value
    });
    toast('Pieza agregada.', 'success');
    closeModal(); render();
  }catch(e){}
}
async function abrirFormEditarPieza(id){
  const z = await api('GET','/api/piezas/'+id);
  const proveedores = await api('GET','/api/proveedores');
  showModal(`
    <h3>Editar pieza</h3>
    <div class="field"><label>Descripción</label><input id="fez_desc" value="${esc(z.descripcion)}"></div>
    <div class="row-flex">
      <div class="field"><label>Número de parte</label><input id="fez_parte" value="${esc(z.numero_parte||'')}"></div>
      <div class="field"><label>Tipo</label><select id="fez_tipo">${['Original','Genérica','Usada'].map(t=>`<option ${z.tipo===t?'selected':''}>${t}</option>`).join('')}</select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Proveedor</label><select id="fez_prov"><option value="">Selecciona proveedor</option>${proveedores.map(pv=>`<option value="${pv.id}" ${z.proveedor_id===pv.id?'selected':''}>${esc(pv.razon_social)}</option>`).join('')}</select></div>
      <div class="field"><label>Estatus</label><select id="fez_estatus">${(ESTATUS_PIEZA_OPCIONES.includes(z.estatus)?ESTATUS_PIEZA_OPCIONES:[z.estatus,...ESTATUS_PIEZA_OPCIONES]).map(o=>`<option value="${esc(o)}" ${z.estatus===o?'selected':''}>${esc(etiquetaEstatusPieza(o))}</option>`).join('')}</select></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Cantidad</label><input id="fez_cant" type="number" min="1" value="${z.cantidad}"></div>
      <div class="field"><label>Fecha prometida</label><input id="fez_fecha" type="date" value="${esc(z.fecha_prometida||'')}"></div>
    </div>
    <div class="field"><label>Observaciones</label><textarea id="fez_obs">${esc(z.observaciones||'')}</textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionPieza(${id})">Guardar cambios</button></div>
  `);
}
async function guardarEdicionPieza(id){
  try{
    await api('PATCH','/api/piezas/'+id, {
      descripcion: document.getElementById('fez_desc').value, numero_parte: document.getElementById('fez_parte').value,
      tipo: document.getElementById('fez_tipo').value, proveedor_id: document.getElementById('fez_prov').value || null,
      estatus: document.getElementById('fez_estatus').value,
      cantidad: +document.getElementById('fez_cant').value,
      fecha_prometida: document.getElementById('fez_fecha').value,
      observaciones: document.getElementById('fez_obs').value
    });
    toast('Pieza actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}

function abrirFormIncidencia(piezaId){
  showModal(`
    <h3>Registrar incidencia</h3>
    <div class="field"><label>Tipo</label><select id="fi_tipo">
      <option value="incorrecta">Pieza incorrecta</option>
      <option value="danada">Pieza dañada</option>
      <option value="incompleta">Envío incompleto</option>
      <option value="devolucion">Devolución</option>
      <option value="cancelacion">Cancelación</option>
      <option value="fecha_incumplida">Fecha incumplida</option>
    </select></div>
    <div class="field"><label>Descripción</label><textarea id="fi_desc" placeholder="Ej. el espejo entregado no corresponde al modelo del vehículo."></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Acción solicitada</label><select id="fi_accion">
        <option value="cambio">Cambio</option><option value="recoleccion">Recolección</option>
        <option value="garantia">Garantía</option><option value="reembolso">Reembolso</option>
      </select></div>
      <div class="field"><label>Fecha compromiso</label><input id="fi_fecha" type="date"></div>
    </div>
    <p class="subtle">Esta pieza NO se marcará como recibida. El pedido queda visible como "Con incidencia" en todas las vistas.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarIncidencia(${piezaId})">Registrar</button></div>
  `);
}
async function guardarIncidencia(piezaId){
  await api('POST','/api/incidencias', {
    pieza_id: piezaId, tipo: document.getElementById('fi_tipo').value, descripcion: document.getElementById('fi_desc').value,
    accion_solicitada: document.getElementById('fi_accion').value, fecha_compromiso: document.getElementById('fi_fecha').value
  });
  toast('Incidencia registrada. La pieza no se marcó como recibida.', 'success');
  closeModal(); render();
}
function abrirFormResolverIncidencia(id){
  showModal(`
    <h3>Resolver incidencia</h3>
    <div class="field"><label>Estado</label><select id="fr_estado"><option value="en_proceso">En proceso</option><option value="resuelta">Resuelta</option><option value="cancelada">Cancelada</option></select></div>
    <div class="field"><label>Resolución (obligatoria para cerrar como "Resuelta")</label><textarea id="fr_resolucion" placeholder="Ej. el proveedor va a surtir la pieza correcta."></textarea></div>
    <div class="field"><label>¿Cuándo llega la pieza correcta? (opcional)</label><input id="fr_llegada" type="date">
      <div class="subtle">Al resolverla, la pieza deja de salir como mal surtida y queda "por llegar" con esta fecha. Cuando llegue, márcala como recibida.</div></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarResolverIncidencia(${id})">Guardar</button></div>
  `);
}
async function guardarResolverIncidencia(id){
  try{
    // 19-nov-2026: fecha_llegada -> la pieza pasa a "por llegar" con esa fecha (ver server/routes/incidencias.js).
    await api('PATCH','/api/incidencias/'+id, { estado: document.getElementById('fr_estado').value, resolucion: document.getElementById('fr_resolucion').value, fecha_llegada: document.getElementById('fr_llegada').value });
    toast('Incidencia actualizada.', 'success');
    closeModal(); render();
  }catch(e){}
}
function abrirFormRespuesta(comId){
  showModal(`
    <h3>Registrar respuesta del proveedor</h3>
    <div class="field"><label>¿Qué respondió?</label><textarea id="fresp_texto"></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Fecha compromiso</label><input id="fresp_compromiso" type="date"></div>
      <div class="field"><label>Siguiente seguimiento</label><input id="fresp_siguiente" type="date"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarRespuesta(${comId})">Guardar</button></div>
  `);
}
async function guardarRespuesta(comId){
  const texto = document.getElementById('fresp_texto').value.trim();
  if(!texto){ toast('Describe la respuesta.', 'error'); return; }
  await api('PATCH', `/api/comunicaciones/${comId}/respuesta`, {
    respuesta_texto: texto, compromiso_fecha: document.getElementById('fresp_compromiso').value, siguiente_seguimiento: document.getElementById('fresp_siguiente').value
  });
  toast('Respuesta registrada.', 'success');
  closeModal(); render();
}
async function subirArchivo(ev, siniestroId){
  ev.preventDefault();
  const input = document.getElementById('archivoInput');
  if(!input.files[0]){ toast('Selecciona un archivo.', 'error'); return false; }
  const fd = new FormData();
  fd.append('archivo', input.files[0]);
  fd.append('entidad_tipo','siniestro');
  fd.append('entidad_id', siniestroId);
  fd.append('tipo', document.getElementById('archivoTipo').value);
  const res = await fetch('/api/archivos', { method:'POST', body: fd });
  const data = await res.json().catch(()=>({}));
  if(!res.ok){ toast(data.error||'No se pudo subir el archivo.', 'error'); return false; }
  toast('Archivo subido.', 'success');
  render();
  return false;
}
function abrirFormSustituirArchivo(archivoId){
  showModal(`
    <h3>Sustituir archivo</h3>
    <p class="subtle">La versión anterior no se borra, queda disponible para el administrador.</p>
    <div class="field"><input type="file" id="sustArchivoInput" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic" required></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarSustitucionArchivo(${archivoId})">Guardar</button></div>
  `);
}
async function guardarSustitucionArchivo(archivoId){
  const input = document.getElementById('sustArchivoInput');
  if(!input.files[0]){ toast('Selecciona un archivo.', 'error'); return; }
  const fd = new FormData();
  fd.append('archivo', input.files[0]);
  const res = await fetch('/api/archivos/'+archivoId+'/sustituir', { method:'PATCH', body: fd });
  const data = await res.json().catch(()=>({}));
  if(!res.ok){ toast(data.error||'No se pudo sustituir el archivo.', 'error'); return; }
  toast('Archivo sustituido.', 'success');
  closeModal(); render();
}
async function eliminarArchivo(archivoId){
  const ok = await confirmDialog('¿Eliminar este archivo? Queda en la papelera, no se borra permanentemente.', { textoOk:'Sí, eliminar' });
  if(!ok) return;
  try{
    await api('DELETE','/api/archivos/'+archivoId);
    toast('Archivo movido a la papelera.', 'success');
    render();
  }catch(e){}
}
async function restaurarArchivo(archivoId){
  try{
    await api('POST','/api/archivos/'+archivoId+'/restaurar');
    toast('Archivo restaurado.', 'success');
    render();
  }catch(e){}
}

/* ===================== GENERADOR DE CORREOS ===================== */
async function abrirGenerador(pedidoId){
  const r = await api('GET','/api/comunicaciones/generar-borrador/'+pedidoId);
  if(!r.requiereCorreo){
    showModal(`<h3>Generador de correo</h3><p><span class="badge verde">No requiere correo</span></p><p>${esc(r.mensaje)}</p><div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`);
    return;
  }
  const avisoSinProveedor = (r.piezasSinProveedor && r.piezasSinProveedor.length) ? `<div class="banner ambar">${r.piezasSinProveedor.length} pieza(s) pendientes de asignar proveedor no se incluyeron en ningún correo: ${esc(r.piezasSinProveedor.join(', '))}. Asígnales proveedor primero si también necesitan seguimiento.</div>` : '';
  const content = r.borradores.map((d,idx)=>`
    <div class="email-block" id="email-${idx}">
      <div style="display:flex;justify-content:space-between;align-items:center;"><b>${esc(d.proveedor_nombre)}</b><span class="badge ${d.tipo_plantilla==='incidencia'?'morado':'azul'}">${esc(d.tipo_plantilla)}</span></div>
      <div class="field"><label>Excluir de este envío (temporal, requiere motivo — regla R-07)</label>
        <label style="display:flex;gap:6px;align-items:center;font-weight:400;font-size:12.5px;">
          <input type="checkbox" onchange="document.getElementById('email-${idx}').classList.toggle('excluded', this.checked)"> Excluir solo este seguimiento
        </label>
        <input type="text" placeholder="Motivo de exclusión" id="motivo-${idx}" style="margin-top:4px;">
      </div>
      <div class="field"><label>Destinatario</label><input type="text" id="dest-${idx}" value="${esc(d.destinatario)}"></div>
      <div class="field"><label>Copia</label><input type="text" id="cc-${idx}" value="${esc(d.copia)}"></div>
      <div class="field"><label>Asunto</label><input type="text" id="asunto-${idx}" value="${esc(d.asunto)}"></div>
      <div class="field"><label>Cuerpo</label><textarea id="cuerpo-${idx}" style="min-height:160px;">${esc(d.cuerpo)}</textarea></div>
      <button class="btn small" ${d.proveedor_id?'':'disabled'} onclick="aprobarCorreo(${pedidoId}, ${idx}, ${d.proveedor_id||'null'})">Aprobar y registrar (borrador/sandbox)</button>
    </div>`).join('');
  showModal(`<h3>Generador de correo de seguimiento</h3><p class="subtle">Piezas recibidas o canceladas nunca aparecen aquí (regla R-04). No se envían correos reales todavía.</p>${avisoSinProveedor}${content}<div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>`, true);
}
async function aprobarCorreo(pedidoId, idx, proveedorId){
  const bloque = document.getElementById('email-'+idx);
  if(bloque.classList.contains('excluded')){
    const motivo = document.getElementById('motivo-'+idx).value.trim();
    if(!motivo){ toast('El motivo de exclusión es obligatorio (regla R-07).', 'error'); return; }
    await api('POST','/api/comunicaciones/exclusiones', { pedido_id: pedidoId, proveedor_id: proveedorId, motivo });
    toast('Proveedor excluido de este envío únicamente. Sigue disponible para pedidos futuros.', 'warn');
    return;
  }
  const destinatarios = document.getElementById('dest-'+idx).value.trim();
  if(!destinatarios){ toast('El destinatario es obligatorio.', 'error'); return; }
  await api('POST','/api/comunicaciones', {
    pedido_id: pedidoId, proveedor_id: proveedorId, destinatarios, copia: document.getElementById('cc-'+idx).value,
    asunto: document.getElementById('asunto-'+idx).value, cuerpo: document.getElementById('cuerpo-'+idx).value
  });
  toast('Correo aprobado y registrado en el historial (no se envió automáticamente).', 'success');
  closeModal(); render();
}

/* ===================== ALTA / EDICIÓN CON VALIDACIÓN DE DUPLICADOS ===================== */
function openNuevoMenu(){
  const esAtencionCliente = currentUser && (currentUser.rol==='atencion_cliente' || currentUser.rol==='admin');
  // MODIFICACIONES DE TABLERO ALEJANDRA (28-ago-2026): a Alejandra (atencion_cliente, no admin) solo le
  // corresponde dar de alta expedientes desde recepción -- Siniestro/Pedido/Proveedor son de otros roles.
  const soloExpediente = currentUser && currentUser.rol==='atencion_cliente';
  showModal(`
    <h3>¿Qué deseas registrar?</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${esAtencionCliente?`<button class="btn secondary" onclick="closeModal();formNuevoExpediente()">Expediente (recepción de cliente)</button>`:''}
      ${soloExpediente?'':`
      <button class="btn secondary" onclick="closeModal();formNuevoSiniestro()">Unidad / siniestro</button>
      <button class="btn secondary" onclick="closeModal();formNuevoPedido()">Pedido (ligado a un siniestro)</button>
      <button class="btn secondary" onclick="closeModal();formNuevoProveedor()">Proveedor</button>`}
    </div>
    <div class="modal-actions"><button class="btn ghost" onclick="closeModal()">Cancelar</button></div>
  `);
}

/* ===================== MÓDULO ALEJANDRA: expediente desde recepción ===================== */
/* MODIFICACIONES DE TABLERO ALEJANDRA (28-ago-2026): particular sin aseguradora, deducible/llaves/dado
   de seguridad capturados desde el alta, orden de admisión e inventario como archivo (ya no texto), y
   validación de los 4 requisitos de grúa antes de permitir guardar (mismos 4 que exige la revisión de Orlando). */
function formNuevoExpediente(){
  showModal(`
    <h3>Nuevo expediente (recepción de cliente)</h3>
    <div class="row-flex">
      <div class="field"><label>Nombre del cliente *</label><input id="fx_cliente_nombre" placeholder="Nombre completo"></div>
      <div class="field"><label>Teléfono / WhatsApp *</label><input id="fx_cliente_telefono" placeholder="55-0000-0000"></div>
    </div>
    <div class="field"><label>Correo *</label><input id="fx_cliente_correo" type="email"></div>
    <div class="field"><label>Notas de contacto (opcional, libre)</label><textarea id="fx_cliente_notas"></textarea></div>
    <div class="field"><label><input type="checkbox" id="fx_particular" onchange="toggleFxParticular()"> Cliente particular (sin aseguradora)</label></div>
    <div class="row-flex">
      <div class="field"><label>Número de siniestro</label><input id="fx_numero" placeholder="Si aún no lo tienes, usa un folio propio"></div>
      <div class="field"><label>Aseguradora</label><select id="fx_aseguradora" onchange="actualizarHintMapfre('fx_aseguradora','fx_hint_mapfre')">${ASEGURADORAS.map(a=>`<option>${a}</option>`).join('')}</select></div>
    </div>
    <p class="subtle" id="fx_hint_mapfre" style="display:none;margin-top:-6px;">Para MAPFRE: captura el número tal como viene en la ODA, <b>sin agregar la terminación 1, 2 o 3</b>.</p>
    <div class="row-flex">
      <div class="field"><label>Tipo comunicación</label><select id="fx_canal"><option>WhatsApp</option><option>Teléfono</option></select></div>
      <div class="field"><label>Ubicación</label><select id="fx_ubicacion"><option value="Piso">Piso</option><option value="Tránsito">Tránsito</option></select></div>
    </div>
    <div class="field"><label>Vehículo</label><input id="fx_vehiculo" placeholder="Marca / modelo (si ya se sabe)"></div>
    <!-- Reactivación simplificada (28-sep-2026, autorizado por Roberto): primera etapa de adopción --
         Alejandra ve solo lo esencial por default. Nada de esto se elimina ni cambia de requisito: los
         mismos campos, mismos ids, misma validación de guardarExpediente() -- solo quedan colapsados
         para no saturar el alta. Se pueden abrir y llenar en el momento, igual que siempre. -->
    <details id="fx_avanzado">
      <summary style="cursor:pointer;color:var(--muted,#666);margin:6px 0;">Datos adicionales (opcional por ahora) ▾</summary>
      <div class="row-flex">
        <div class="field"><label>Placas</label><input id="fx_placas"></div>
        <div class="field"><label>Tipo de ingreso</label><select id="fx_ingreso_tipo" onchange="toggleFxGrua()">
          <option value="">Sin definir</option>
          <option value="circulando">Circulando</option>
          <option value="grua">Grúa</option>
          <option value="permanece">Se queda todo el proceso</option>
        </select></div>
      </div>
      <div class="row-flex">
        <div class="field">
          <label>¿Aplica deducible?</label>
          <select id="fx_deducible_aplica">
            <option value="">Sin definir</option>
            <option value="1">Sí aplica</option>
            <option value="0">No aplica</option>
          </select>
          <p class="subtle" style="margin:4px 0 0;">Es solo para que el equipo lo sepa desde ahora; la confirmación de que ya quedó validado y en firme con la aseguradora se pregunta aparte, en la entrega.</p>
        </div>
        <div class="field" style="display:flex;flex-direction:column;gap:6px;justify-content:center;">
          <label><input type="checkbox" id="fx_llaves"> Llaves entregadas</label>
          <label><input type="checkbox" id="fx_dado"> Dado de seguridad colocado</label>
        </div>
      </div>
      <div class="row-flex">
        <div class="field" id="fx_orden_admision_wrap"><label>Orden de admisión (archivo)</label><input type="file" id="fx_orden_admision_file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic"></div>
        <div class="field"><label>Inventario físico/fotográfico (archivo)</label><input type="file" id="fx_inventario_file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic"></div>
      </div>
      <div class="field"><label>📷 Fotos de recepción (puedes elegir varias)</label><input type="file" id="fx_fotos_recepcion" accept="image/*" multiple>
        <p class="subtle" style="margin:4px 0 0;">Quedan visibles para todo el equipo en la pestaña Fotos de la unidad. También se pueden agregar después.</p></div>
      <p class="subtle" id="fx_grua_hint" style="display:none;">Para ingreso por grúa se requiere antes de guardar: llaves entregadas, inventario y, si no es particular, orden de admisión.</p>
    </details>
    <p class="subtle">* Campos obligatorios. El resto se puede completar después conforme avance el caso (aquí mismo, o más adelante desde el expediente).</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarExpediente()">Guardar</button></div>
  `);
}
function toggleFxParticular(){
  const p = document.getElementById('fx_particular').checked;
  document.getElementById('fx_numero').disabled = p;
  document.getElementById('fx_aseguradora').disabled = p;
  document.getElementById('fx_orden_admision_file').disabled = p;
}
function toggleFxGrua(){
  // "permanece" (documento de Alejandra, 2-sep-2026) se trata igual que grúa para requisitos de admisión.
  const esGrua = ['grua','permanece'].includes(document.getElementById('fx_ingreso_tipo').value);
  document.getElementById('fx_grua_hint').style.display = esGrua ? 'block' : 'none';
}
async function guardarExpediente(){
  const cliente_nombre = document.getElementById('fx_cliente_nombre').value.trim();
  const cliente_telefono = document.getElementById('fx_cliente_telefono').value.trim();
  const cliente_correo = document.getElementById('fx_cliente_correo').value.trim();
  if(!cliente_nombre || !cliente_telefono || !cliente_correo){
    toast('Nombre, teléfono y correo del cliente son obligatorios.', 'error'); return;
  }
  const particular = document.getElementById('fx_particular').checked;
  const ingresoTipo = document.getElementById('fx_ingreso_tipo').value;
  const llaves = document.getElementById('fx_llaves').checked;
  const ordenFile = document.getElementById('fx_orden_admision_file').files[0];
  const inventarioFile = document.getElementById('fx_inventario_file').files[0];
  if(ingresoTipo === 'grua' || ingresoTipo === 'permanece'){
    const faltan = [];
    if(!llaves) faltan.push('Llaves entregadas');
    if(!inventarioFile) faltan.push('Inventario físico/fotográfico');
    if(!particular && !ordenFile) faltan.push('Orden de admisión');
    if(faltan.length){
      toast('Para este tipo de ingreso falta: ' + faltan.join(', ') + '.', 'error');
      return;
    }
  }
  let numero = particular ? '' : document.getElementById('fx_numero').value.trim();
  if(!numero) numero = 'EXP-' + Date.now().toString(36).toUpperCase();
  const fotosRecepcionPre = Array.from((document.getElementById('fx_fotos_recepcion') || {}).files || []); // antes de que el aviso de volante cierre el formulario
  let s;
  avisarTelRepetido(0, cliente_telefono, cliente_nombre); // 31-dic-2026
  try{
    s = await crearSiniestroRevisandoVolante({ // 19-nov-2026: revisa coincidencia con unidades por volante
      numero, cliente_nombre, cliente_telefono, cliente_correo,
      cliente_notas: document.getElementById('fx_cliente_notas').value,
      aseguradora: particular ? 'Particular' : document.getElementById('fx_aseguradora').value,
      canal_origen: document.getElementById('fx_canal').value,
      ubicacion: document.getElementById('fx_ubicacion').value,
      vehiculo: document.getElementById('fx_vehiculo').value,
      placas: document.getElementById('fx_placas').value,
      ingreso_tipo: ingresoTipo,
      deducible_aplica: document.getElementById('fx_deducible_aplica').value,
      llaves_entregadas: llaves ? 1 : 0,
      dado_seguridad_colocado: document.getElementById('fx_dado').checked ? 1 : 0,
      es_particular: particular ? 1 : 0,
      fecha_admision: new Date().toISOString().slice(0,10)
    });
  }catch(e){
    if(e.data && e.data.duplicado){ closeModal(); goSiniestro(e.data.duplicado.id); }
    return;
  }
  if(ordenFile && !particular) await subirArchivoDirecto(ordenFile, s.id, 'orden_admision');
  if(inventarioFile) await subirArchivoDirecto(inventarioFile, s.id, 'inventario_fisico');
  const fotosRecepcion = fotosRecepcionPre;
  if(fotosRecepcion.length){
    toast(`Subiendo ${fotosRecepcion.length} foto(s) de recepción…`, 'info');
    const r = await FotosSC.subirVarias(fotosRecepcion, s.id, 'recepcion');
    if(r.fallas) toast(`${r.fallas} foto(s) no se pudieron subir; agrégalas desde la pestaña Fotos.`, 'error', 7000);
  }
  toast('Expediente registrado.', 'success');
  closeModal(); goSiniestro(s.id);
}
async function subirArchivoDirecto(file, siniestroId, tipo){
  const fd = new FormData();
  fd.append('archivo', file);
  fd.append('entidad_tipo','siniestro');
  fd.append('entidad_id', siniestroId);
  fd.append('tipo', tipo);
  const res = await fetch('/api/archivos', { method:'POST', body: fd });
  if(!res.ok){
    const data = await res.json().catch(()=>({}));
    toast(data.error || 'El expediente se creó, pero un archivo no se pudo subir. Súbelo desde su ficha.', 'error');
  }
}
/* MODIFICACIONES DE TABLERO ALEJANDRA (28-ago-2026): columnas renombradas (Nombre/Proceso/Tipo reparación),
   filtros por columna, entregados ocultos por default (se pueden mostrar con la casilla), y la columna
   de Tareas ahora es clickable (lleva a la ficha del expediente, igual que el resto del renglón). */
const TIPO_REP_LABEL_CLIENTES = { TRADICIONAL:'Tradicional', EXPRES:'Exprés', AUTO_SURTIDO:'Auto surtido', BDEO:'BDEO', PDD:'PDD', CE:'CE' };
const ENTREGADOS_ESTADOS = ['entregado','entregado_con_observacion'];
let _clientesCache = [];
function clientesFiltrados(){
  const texto = (document.getElementById('cf_texto')?.value || '').trim().toLowerCase();
  const aseguradora = document.getElementById('cf_aseguradora')?.value || '';
  const tipoRep = document.getElementById('cf_tipo_reparacion')?.value || '';
  const mostrarEntregados = document.getElementById('cf_mostrar_entregados')?.checked || false;
  return _clientesCache.filter(s=>{
    if(!mostrarEntregados && ENTREGADOS_ESTADOS.includes(s.estado_entrega)) return false;
    if(aseguradora && s.aseguradora !== aseguradora) return false;
    if(tipoRep && s.tipo_reparacion !== tipoRep) return false;
    if(texto && !((s.numero||'')+' '+(s.cliente_nombre||'')).toLowerCase().includes(texto)) return false;
    return true;
  });
}
function filaClienteHtml(s){
  return `<tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.cliente_nombre||'—')}</td>
      <td>${esc(s.cliente_telefono||'—')}</td>
      <td>${esc(s.aseguradora)}</td>
      <td>${esc(s.etapa_actual||'—')}</td>
      <td>${s.tipo_reparacion?`<span class="badge azul">${TIPO_REP_LABEL_CLIENTES[s.tipo_reparacion]||esc(s.tipo_reparacion)}</span>`:'<span class="badge gris">Sin definir</span>'}</td>
      <td>${s.dias_sin_actualizacion!=null ? `<span class="badge ${s.dias_sin_actualizacion>=2?'rojo':'gris'}">${s.dias_sin_actualizacion} día(s)</span>` : '—'}</td>
      <td>${s.tareas_pendientes>0 ? `<span class="badge link ${s.tareas_vencidas>0?'rojo':'azul'}" onclick="goSiniestro(${s.id})" style="cursor:pointer;">${s.tareas_pendientes} pend.${s.tareas_vencidas>0?` (${s.tareas_vencidas} vencida${s.tareas_vencidas>1?'s':''})`:''}</span>` : '—'}</td>
    </tr>`;
}
function renderTablaClientes(){
  const filtrados = clientesFiltrados();
  const tbody = document.getElementById('clientesTbody');
  if(tbody) tbody.innerHTML = filtrados.length===0?'<tr><td colspan="8" class="empty">Sin expedientes que coincidan.</td></tr>':filtrados.map(filaClienteHtml).join('');
  const resumen = document.getElementById('clientesResumen');
  if(resumen) resumen.textContent = filtrados.length + ' expediente(s). Se marca en rojo "Sin actualizar" a partir de 2 días sin comunicación registrada con el cliente.';
}
async function viewClientes(){
  _clientesCache = await api('GET','/api/reportes/bandeja-clientes');
  const filtrados = _clientesCache.filter(s=>!ENTREGADOS_ESTADOS.includes(s.estado_entrega));
  return `
  <h2>Clientes — expedientes</h2>
  <p class="subtle">Todos los expedientes desde recepción. Da clic en un renglón para abrir su ficha completa.</p>
  <div class="row-flex" style="flex-wrap:wrap;gap:8px;margin-bottom:10px;">
    <input id="cf_texto" placeholder="Buscar nombre o siniestro..." oninput="renderTablaClientes()" style="min-width:200px;">
    <select id="cf_aseguradora" onchange="renderTablaClientes()"><option value="">Todas las aseguradoras</option>${ASEGURADORAS.concat(['Particular']).map(a=>`<option>${esc(a)}</option>`).join('')}</select>
    <select id="cf_tipo_reparacion" onchange="renderTablaClientes()">
      <option value="">Todo tipo reparación</option>
      <option value="TRADICIONAL">Tradicional</option>
      <option value="EXPRES">Exprés</option>
      <option value="AUTO_SURTIDO">Auto surtido</option>
      <option value="BDEO">BDEO</option>
      <option value="PDD">PDD</option>
      <option value="CE">CE</option>
    </select>
    <label style="display:flex;align-items:center;gap:4px;"><input type="checkbox" id="cf_mostrar_entregados" onchange="renderTablaClientes()"> Mostrar entregados</label>
  </div>
  <table><thead><tr><th>Siniestro</th><th>Nombre</th><th>Teléfono</th><th>Aseguradora</th><th>Proceso</th><th>Tipo reparación</th><th>Sin actualizar</th><th>Tareas</th></tr></thead>
  <tbody id="clientesTbody">${filtrados.length===0?'<tr><td colspan="8" class="empty">Sin expedientes registrados todavía.</td></tr>':filtrados.map(filaClienteHtml).join('')}</tbody></table>
  <p class="subtle" style="margin-top:8px;" id="clientesResumen">${filtrados.length} expediente(s). Se marca en rojo "Sin actualizar" a partir de 2 días sin comunicación registrada con el cliente.</p>`;
}
/* ===================== VISTA: PENDIENTES DE HOY (propuesta de Alejandra, 27-ago-2026) ===================== */
async function viewPendientesHoy(){
  const p = await api('GET','/api/reportes/pendientes-hoy');
  const fila = (numero, vehiculo, placas, extra) => `
    <div class="ph-item"><span class="link" onclick="goSiniestro(FILA_ID)">${esc(numero)}</span> · ${esc(vehiculo||'')} ${esc(placas||'')}${extra?` · ${extra}`:''}</div>`;
  const seccionRojo = `
    <h4>Complementos pendientes (${p.rojo.complementosPendientes.length})</h4>
    ${p.rojo.complementosPendientes.length===0?'<div class="empty">Ninguno.</div>':p.rojo.complementosPendientes.map(c=>fila(c.siniestro_numero, c.vehiculo, c.placas, esc(c.causa)).replace('FILA_ID', c.siniestro_id)).join('')}
    <h4>Autorizaciones pendientes de enviar (${p.rojo.autorizacionesPendientes.length})</h4>
    ${p.rojo.autorizacionesPendientes.length===0?'<div class="empty">Ninguna.</div>':p.rojo.autorizacionesPendientes.map(s=>fila(s.numero, s.vehiculo, s.placas, esc(s.aseguradora)).replace('FILA_ID', s.id)).join('')}
    <h4>Refacciones recibidas, avisar al cliente (${p.rojo.refaccionesRecibidas.length})</h4>
    ${p.rojo.refaccionesRecibidas.length===0?'<div class="empty">Ninguna.</div>':p.rojo.refaccionesRecibidas.map(t=>fila(t.siniestro_numero, t.vehiculo, t.placas).replace('FILA_ID', t.siniestro_id)).join('')}
    <h4>Clientes que necesitan aviso (${p.rojo.clientesQueNecesitanAviso.length})</h4>
    ${p.rojo.clientesQueNecesitanAviso.length===0?'<div class="empty">Ninguno.</div>':p.rojo.clientesQueNecesitanAviso.map(h=>fila(h.siniestro_numero, h.vehiculo, h.placas, esc(h.hito_titulo)).replace('FILA_ID', h.siniestro_id)).join('')}
    <h4>Citas que requieren confirmación (${p.rojo.citasQueRequierenConfirmacion.length})</h4>
    ${p.rojo.citasQueRequierenConfirmacion.length===0?'<div class="empty">Ninguna.</div>':p.rojo.citasQueRequierenConfirmacion.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}`;
  const seccionAmarillo = `
    <h4>Esperando aseguradora (${p.amarillo.esperandoAseguradora.length})</h4>
    ${p.amarillo.esperandoAseguradora.length===0?'<div class="empty">Ninguno.</div>':p.amarillo.esperandoAseguradora.map(s=>fila(s.numero, s.vehiculo, s.placas, esc(s.aseguradora)).replace('FILA_ID', s.id)).join('')}
    <h4>Esperando refacciones (${p.amarillo.esperandoRefacciones.length})</h4>
    ${p.amarillo.esperandoRefacciones.length===0?'<div class="empty">Ninguno.</div>':p.amarillo.esperandoRefacciones.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}
    <h4>Esperando autorización de complemento (${p.amarillo.esperandoAutorizacionComplemento.length})</h4>
    ${p.amarillo.esperandoAutorizacionComplemento.length===0?'<div class="empty">Ninguno.</div>':p.amarillo.esperandoAutorizacionComplemento.map(c=>fila(c.siniestro_numero, c.vehiculo, c.placas, esc(c.causa)).replace('FILA_ID', c.siniestro_id)).join('')}
    <h4>Esperando respuesta del cliente (${p.amarillo.esperandoRespuestaCliente.length})</h4>
    ${p.amarillo.esperandoRespuestaCliente.length===0?'<div class="empty">Ninguno.</div>':p.amarillo.esperandoRespuestaCliente.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}`;
  const seccionVerde = `
    <h4>En hojalatería (${p.verde.enHojalateria.length})</h4>
    ${p.verde.enHojalateria.length===0?'<div class="empty">Ninguno.</div>':p.verde.enHojalateria.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}
    <h4>En pintura (${p.verde.enPintura.length})</h4>
    ${p.verde.enPintura.length===0?'<div class="empty">Ninguno.</div>':p.verde.enPintura.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}
    <h4>En armado (${p.verde.enArmado.length})</h4>
    ${p.verde.enArmado.length===0?'<div class="empty">Ninguno.</div>':p.verde.enArmado.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}
    <h4>Listo para entrega (${p.verde.listoParaEntrega.length})</h4>
    ${p.verde.listoParaEntrega.length===0?'<div class="empty">Ninguno.</div>':p.verde.listoParaEntrega.map(s=>fila(s.numero, s.vehiculo, s.placas).replace('FILA_ID', s.id)).join('')}`;
  return `
  <h2>Pendientes de hoy</h2>
  <p class="subtle">Panorama diario para no tener que revisar siniestro por siniestro. Rojo = necesita una acción hoy. Ámbar = en espera de un tercero. Verde = avanzando en producción.</p>
  <div class="ph-grid">
    <div class="ph-col ph-rojo"><h3>Requieren atención (${p.rojo.total})</h3>${seccionRojo}</div>
    <div class="ph-col ph-ambar"><h3>En espera (${p.amarillo.total})</h3>${seccionAmarillo}</div>
    <div class="ph-col ph-verde"><h3>Avanzando (${p.verde.total})</h3>${seccionVerde}</div>
  </div>`;
}
/* ===================== VISTA: CALIDAD / ENTREGA ===================== */
async function viewCalidad(){
  const expedientes = await api('GET','/api/reportes/bandeja-calidad');
  const LABEL_CAL = { en_inspeccion:'En inspección', rechazado_a_retrabajo:'Rechazado a retrabajo', reinspeccion:'Reinspección', liberado:'Liberado' };
  return `
  <h2>Calidad / entrega</h2>
  <p class="subtle">Expedientes con producción terminada, pendientes de liberar calidad o de entregar (secciones 5.12-5.15 del documento maestro).</p>
  <table><thead><tr><th>Siniestro</th><th>Aseguradora</th><th>Calidad</th><th>Rechazos abiertos</th><th>Retrabajos críticos</th><th>Entrega</th></tr></thead><tbody>
  ${expedientes.length===0?'<tr><td colspan="6" class="empty">Sin expedientes pendientes de calidad/entrega.</td></tr>':expedientes.map(s=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.aseguradora)}</td>
      <td><span class="badge ${s.estado_calidad==='liberado'?'verde':'ambar'}">${esc(LABEL_CAL[s.estado_calidad]||'Sin iniciar')}</span></td>
      <td>${s.checklist_rechazados>0?`<span class="badge rojo">${s.checklist_rechazados}</span>`:'—'}</td>
      <td>${s.retrabajos_criticos>0?`<span class="badge rojo">${s.retrabajos_criticos}</span>`:'—'}</td>
      <td>${s.fecha_entrega_real?esc(s.fecha_entrega_real):'<span class="badge ambar">Pendiente</span>'}</td>
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s). Entra a la ficha del expediente, pestaña "Calidad / entrega".</p>`;
}

/* ===================== VISTA: PRODUCCIÓN (Beto) ===================== */
async function viewProduccion(){
  const expedientes = await api('GET','/api/reportes/bandeja-produccion');
  const LABEL_PROD = { programado:'Programado', mecanica:'Mecánica', en_laminado:'Hojalatería', preparacion:'Preparación', pintura:'Pintura', armado:'Armado', pulido:'Pulido', lavado:'Lavado', detenido:'Detenido', terminado:'Terminado' };
  // Reactivación simplificada (28-sep-2026, autorizado por Roberto): vista básica de Beto -- vehículos
  // en piso, fecha compromiso y etapa actual, con prioridad visual clara a vencidos y próximos a vencer.
  // Reutiliza exactamente los mismos datos que ya entrega /bandeja-produccion (ningún endpoint nuevo);
  // el único cambio es cómo se ordena y se colorea en pantalla.
  const hoy = new Date().toISOString().slice(0,10);
  function urgencia(s){
    if(!s.fecha_entrega_prevista) return 2; // sin fecha: al final
    if(s.fecha_entrega_prevista < hoy) return 0; // vencida: primero
    const dias = (new Date(s.fecha_entrega_prevista) - new Date(hoy)) / 86400000;
    return dias <= 3 ? 1 : 2; // próxima a vencer (<=3 días): segundo
  }
  const ordenados = [...expedientes].sort((a,b)=>{
    const ua = urgencia(a), ub = urgencia(b);
    if(ua !== ub) return ua - ub;
    return (a.fecha_entrega_prevista||'9999') < (b.fecha_entrega_prevista||'9999') ? -1 : 1;
  });
  // 5-nov-2026: en celular la tabla se cortaba y Beto no veía la OT ni el botón de avanzar etapa. En
  // pantallas angostas se muestra como tarjetas, con los botones siempre visibles.
  if(window.innerWidth < 760){
    return `
  <h2>Producción</h2>
  <p class="subtle">Vencidos y próximos a vencer aparecen primero.</p>
  ${ordenados.length===0?'<div class="empty">Sin vehículos en piso pendientes.</div>':ordenados.map(s=>{
    const u = urgencia(s);
    const badgeFecha = !s.fecha_entrega_prevista ? '<span class="badge gris">Sin fecha</span>'
      : u===0 ? `<span class="badge rojo">Vencida · ${esc(s.fecha_entrega_prevista)}</span>`
      : u===1 ? `<span class="badge ambar">Próxima · ${esc(s.fecha_entrega_prevista)}</span>`
      : `<span class="badge verde">${esc(s.fecha_entrega_prevista)}</span>`;
    const siguiente = siguienteEtapaProduccion(s.estado_produccion);
    return `<div class="section" style="margin:10px 0;padding:14px;">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
        <span class="link" style="font-weight:700;" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span>${badgeFecha}
      </div>
      <div style="margin:4px 0 10px;">${esc(s.vehiculo||'—')} · <b>${esc(LABEL_PROD[s.estado_produccion]||'Sin iniciar')}</b></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${s.ot_archivo_id?`<a class="btn small secondary" href="/api/archivos/${s.ot_archivo_id}/descargar?ver=1" target="_blank">📄 Ver OT</a><button class="btn small secondary" onclick="FotosSC.compartirOt(${s.ot_archivo_id}, '${esc(s.numero)}')">📤 WhatsApp</button>`:'<span class="badge gris">Sin OT</span>'}
        ${siguiente?`<button class="btn small" onclick="avanzarEtapaProduccion(${s.id},'${s.estado_produccion||''}')">→ ${esc(LABEL_PROD[siguiente])}</button>`:`<button class="btn small ghost" onclick="abrirFormEtapaProduccion(${s.id})">Resolver</button>`}
      </div></div>`;}).join('')}
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s) en producción.</p>`;
  }
  return `
  <h2>Producción</h2>
  <p class="subtle">Vehículos en piso (módulo de Beto). Vencidos y próximos a vencer aparecen primero.</p>
  <table><thead><tr><th>Siniestro</th><th>Vehículo</th><th>Fecha compromiso</th><th>Etapa actual</th><th>OT</th><th></th></tr></thead><tbody>
  ${ordenados.length===0?'<tr><td colspan="6" class="empty">Sin vehículos en piso pendientes.</td></tr>':ordenados.map(s=>{
    const u = urgencia(s);
    const badgeFecha = !s.fecha_entrega_prevista ? '<span class="badge gris">Sin definir</span>'
      : u===0 ? `<span class="badge rojo">Vencida · ${esc(s.fecha_entrega_prevista)}</span>`
      : u===1 ? `<span class="badge ambar">Próxima · ${esc(s.fecha_entrega_prevista)}</span>`
      : `<span class="badge verde">${esc(s.fecha_entrega_prevista)}</span>`;
    const siguiente = siguienteEtapaProduccion(s.estado_produccion);
    return `
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.vehiculo||'—')}</td>
      <td>${badgeFecha}</td>
      <td>${esc(LABEL_PROD[s.estado_produccion]||'Sin iniciar')}</td>
      <td>${s.ot_archivo_id?`<a class="btn small secondary" href="/api/archivos/${s.ot_archivo_id}/descargar?ver=1" target="_blank">📄 Ver OT</a> <button class="btn small" onclick="FotosSC.compartirOt(${s.ot_archivo_id}, '${esc(s.numero)}')">📤 WhatsApp</button>`:'<span class="badge gris">Sin OT</span>'}</td>
      <td>${siguiente?`<button class="btn small" onclick="avanzarEtapaProduccion(${s.id},'${s.estado_produccion||''}')">→ ${esc(LABEL_PROD[siguiente])}</button>`:`<button class="btn small ghost" onclick="abrirFormEtapaProduccion(${s.id})">Resolver</button>`}</td>
    </tr>`;}).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s) en producción. Entra a la ficha del expediente, pestaña "Producción", para la OT, operaciones, complementos, retrabajos y compromiso de fecha.</p>`;
}

/* ===================== VISTA: VALUACIÓN / AUTORIZACIÓN ===================== */
async function viewValuacion(){
  const expedientes = await api('GET','/api/reportes/bandeja-valuacion');
  const LABEL_VAL = { borrador:'Borrador', enviada:'Enviada', observada:'Observada', ajustada:'Ajustada', autorizada_parcial:'Autorizada parcial', autorizada_total:'Autorizada total', rechazada:'Rechazada' };
  const LABEL_AUT = { en_autorizacion:'En autorización', autorizada:'Autorizada', parcial:'Parcial', rechazada:'Rechazada', por_aclarar:'Por aclarar' };
  const BADGE_AUT = { autorizada:'verde', parcial:'ambar', rechazada:'rojo', por_aclarar:'ambar', en_autorizacion:'gris' };
  // 6-nov-2026 (Roberto: "más fácil"): solicitar la reautorización desde aquí, sin abrir el expediente, y
  // ver de un vistazo las que siguen esperando fotos editadas de Orlando (plazo de 24h).
  const puedeReaut = currentUser && ['admin','jefe'].includes(currentUser.rol) && !currentUser.supervisa; // 3-dic-2026
  const reauts = puedeReaut ? await api('GET','/api/complementos?tipo=no_autorizado_inicial&pendientes=1').catch(()=>[]) : [];
  const horasRestantes = c => c.fecha_limite ? Math.round((Date.parse(c.fecha_limite) - Date.now()) / 3600000) : null;
  return `
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
    <h2 style="margin:0;">Valuación y autorización</h2>
    ${puedeReaut ? `<button class="btn" onclick="abrirBuscarReautorizacion()">+ Solicitar reautorización</button>` : ''}
  </div>
  ${puedeReaut && reauts.length ? `<div class="section" style="margin-top:12px;">
    <h3 style="margin-top:0;">Reautorizaciones en curso (${reauts.length})</h3>
    <table><thead><tr><th>Siniestro</th><th>Vehículo</th><th>Piezas no autorizadas</th><th>Plazo</th><th></th></tr></thead><tbody>
    ${reauts.map(c => { const h = horasRestantes(c); return `<tr>
      <td><span class="link" onclick="goSiniestro(${c.siniestro_id})">${esc(c.siniestro_numero || '')}</span></td>
      <td>${esc(c.vehiculo || '')} ${esc(c.placas || '')}</td>
      <td>${esc(c.pieza_operacion || c.causa || '')}</td>
      <td>${c.reincidencia ? '<span class="badge rojo">🔁 Reincidencia</span> ' : ''}${c.estado === 'enviado' ? '<span class="badge verde">✔ Orlando ya envió las fotos</span>' : h == null ? '—' : h < 0 ? `<span class="badge rojo">Vencida hace ${-h} h</span>` : `<span class="badge ${h <= 6 ? 'ambar' : 'verde'}">Quedan ${h} h</span>`}</td>
      <td><button class="btn small secondary" onclick="robReincidencia(${c.id}, '${esc(c.vehiculo || c.siniestro_numero || '')}')">🔁 Reincidencia (12 h)</button></td>
    </tr>`; }).join('')}
    </tbody></table></div>` : ''}
  <p class="subtle">Expedientes con checklist documental listo, pendientes de resolver su valuación y autorización. La ruta de refacciones (Inpart/autosurtido/pago de daños) se recalcula sola según la aseguradora y las piezas autorizadas.</p>
  <table><thead><tr><th>Siniestro</th><th>Aseguradora</th><th>Sistema</th><th>Valuación</th><th>Autorización</th><th>Ruta refacciones</th>${puedeReaut ? '<th></th>' : ''}</tr></thead><tbody>
  ${expedientes.length===0?'<tr><td colspan="6" class="empty">Sin expedientes pendientes de valuación/autorización.</td></tr>':expedientes.map(s=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.aseguradora)}</td>
      <td>${esc(s.sistema_valuacion||'—')}</td>
      <td>${esc(LABEL_VAL[s.estado_valuacion]||'Sin iniciar')}</td>
      <td><span class="badge ${BADGE_AUT[s.estado_autorizacion]||'gris'}">${LABEL_AUT[s.estado_autorizacion]||'Sin iniciar'}</span> ${s.autorizacion_vencida?'<span class="badge rojo">Sin respuesta (3+ días hábiles)</span>':''}</td>
      <td>${esc(s.aseguradora_ruta_refacciones||'—')}</td>
      ${puedeReaut ? `<td><button class="btn small secondary" onclick="abrirFormNuevaReautorizacion(${s.id})">Reautorización</button></td>` : ''}
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s) pendientes. Entra a la ficha del expediente, pestaña "Valuación / autorización".</p>`;
}

/* ===================== VISTA: ARMADO DE EXPEDIENTE (Vanessa) ===================== */
async function viewExpediente(){
  const expedientes = await api('GET','/api/reportes/bandeja-expediente');
  const LABEL_EXP = { en_captura:'En captura', incompleto:'Incompleto', listo_para_valuacion:'Listo para valuación' };
  const BADGE_EXP = { en_captura:'ambar', incompleto:'rojo', listo_para_valuacion:'verde' };
  return `
  <h2>Armado de expediente</h2>
  <p class="subtle">Expedientes admitidos pendientes de digitalizar y validar documentalmente antes de enviarlos a valuación (módulo de Vanessa).</p>
  <table><thead><tr><th>Siniestro</th><th>Vehículo</th><th>Aseguradora</th><th>Sistema valuación</th><th>Estado expediente</th><th>Documentos</th></tr></thead><tbody>
  ${expedientes.length===0?'<tr><td colspan="6" class="empty">Sin expedientes pendientes de armar.</td></tr>':expedientes.map(s=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.vehiculo||'—')} ${esc(s.placas?('· '+s.placas):'')}</td>
      <td>${esc(s.aseguradora)}</td>
      <td>${esc(s.sistema_valuacion||'—')}</td>
      <td><span class="badge ${BADGE_EXP[s.estado_expediente]||'gris'}">${LABEL_EXP[s.estado_expediente]||'Sin iniciar'}</span></td>
      <td>${s.documentos_total>0?`${s.documentos_total} total${s.documentos_faltantes>0?` <span class="badge rojo">${s.documentos_faltantes} faltante${s.documentos_faltantes>1?'s':''}</span>`:''}`:'—'}</td>
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s) pendientes. Entra a la ficha del expediente, pestaña "Expediente digital", para el checklist documental.</p>`;
}

/* ===================== VISTA: REVISIÓN TÉCNICA (Orlando) ===================== */
async function viewTecnica(){
  const expedientes = await api('GET','/api/reportes/bandeja-tecnica');
  const LABEL_REV = { en_revision:'En revisión', requiere_desarme:'Requiere desarme', revision_terminada:'Revisión terminada' };
  const BADGE_REV = { en_revision:'ambar', requiere_desarme:'rojo', revision_terminada:'verde' };
  return `
  <h2>Revisión técnica</h2>
  <p class="subtle">Vehículos ya disponibles para revisión (admisión completa) pendientes de daños, desarme y evidencia (módulo de Orlando).</p>
  <table><thead><tr><th>Siniestro</th><th>Vehículo</th><th>Aseguradora</th><th>Ingreso</th><th>Admisión</th><th>Revisión</th><th>Hallazgos</th><th>Riesgo</th><th>Tiempo</th></tr></thead><tbody>
  ${expedientes.length===0?'<tr><td colspan="9" class="empty">Sin expedientes disponibles para revisión técnica.</td></tr>':expedientes.map(s=>`
    <tr>
      <td><span class="link" onclick="goSiniestro(${s.id})">${esc(s.numero)}</span></td>
      <td>${esc(s.vehiculo||'—')} ${esc(s.placas?('· '+s.placas):'')}</td>
      <td>${esc(s.aseguradora)}</td>
      <td>${s.ingreso_tipo?`<span class="badge ${s.ingreso_tipo!=='circulando'?'ambar':'gris'}">${s.ingreso_tipo==='grua'?'Grúa':s.ingreso_tipo==='permanece'?'Permanece':'Circulando'}</span>`:'—'}</td>
      <td>${esc(s.estado_admision||'Pendiente')}</td>
      <td><span class="badge ${BADGE_REV[s.estado_revision_tecnica]||'gris'}">${LABEL_REV[s.estado_revision_tecnica]||'Sin iniciar'}</span></td>
      <td>${s.hallazgos>0?`${s.hallazgos}${s.hallazgos_ocultos>0?` (${s.hallazgos_ocultos} oculto${s.hallazgos_ocultos>1?'s':''})`:''}`:'—'}</td>
      <td>${s.riesgo_seguridad?'<span class="badge rojo">No seguro</span>':'—'}</td>
      <td>${s.ingreso_tipo==='grua'?`<span class="badge ${s.revision_vencida?'rojo':'ambar'}">${s.revision_vencida?'Vencido (72h)':'Límite '+esc(s.limite_revision_grua||'—')}</span>`:(s.dias_disponible_revision!=null?`${s.dias_disponible_revision} día(s)`:'—')}</td>
    </tr>`).join('')}
  </tbody></table>
  <p class="subtle" style="margin-top:8px;">${expedientes.length} expediente(s) disponibles para revisión. Entra a la ficha del expediente, pestaña "Admisión / técnica", para capturar la admisión y los hallazgos. Las grúas tienen un plazo de 72 horas hábiles desde que quedan disponibles.</p>`;
}

function abrirFormNuevoEvento(siniestroId){
  showModal(`
    <h3>Registrar comunicación con el cliente</h3>
    <div class="field"><label>Dirección</label><select id="fev_direccion"><option value="saliente">Taller → cliente</option><option value="entrante">Cliente → taller</option></select></div>
    <div class="row-flex">
      <div class="field"><label>Canal</label><select id="fev_canal"><option>WhatsApp</option><option>Teléfono</option><option>Correo</option><option>Presencial</option></select></div>
      <div class="field"><label>Tipo</label><input id="fev_tipo" placeholder="Ej. mensaje, llamada, consulta"></div>
    </div>
    <div class="field"><label>Mensaje / resumen</label><textarea id="fev_mensaje" placeholder="Qué se dijo o qué preguntó el cliente"></textarea></div>
    <div class="row-flex">
      <div class="field"><label>Compromiso asumido</label><input id="fev_compromiso" placeholder="Ej. avisar mañana cuando lleguen las refacciones"></div>
      <div class="field"><label>Próxima acción</label><input id="fev_proxima"></div>
    </div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevoEvento(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevoEvento(siniestroId){
  const mensaje = document.getElementById('fev_mensaje').value.trim();
  if(!mensaje){ toast('Describe el mensaje o resultado del contacto.', 'error'); return; }
  await api('POST','/api/eventos-cliente', {
    siniestro_id: siniestroId, direccion: document.getElementById('fev_direccion').value, canal: document.getElementById('fev_canal').value,
    tipo_evento: document.getElementById('fev_tipo').value, mensaje, compromiso: document.getElementById('fev_compromiso').value,
    proxima_accion: document.getElementById('fev_proxima').value
  });
  toast('Comunicación registrada.', 'success');
  closeModal(); render();
}
function abrirFormNuevaTarea(siniestroId){
  showModal(`
    <h3>Nueva tarea</h3>
    <div class="field"><label>Descripción</label><textarea id="ft_desc" placeholder="Ej. llamar al cliente mañana a las 10am"></textarea></div>
    <div class="field"><label>Fecha límite</label><input id="ft_fecha" type="date" value="${todayISO()}"></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarNuevaTarea(${siniestroId})">Guardar</button></div>
  `);
}
async function guardarNuevaTarea(siniestroId){
  const descripcion = document.getElementById('ft_desc').value.trim();
  if(!descripcion){ toast('Describe la tarea.', 'error'); return; }
  await api('POST','/api/tareas', { siniestro_id: siniestroId, descripcion, fecha_limite: document.getElementById('ft_fecha').value });
  toast('Tarea creada.', 'success');
  closeModal(); render();
}
async function marcarTareaCompletada(id){
  pendienteHecho(id); // 28-dic-2026: pide qué se hizo y revisa que el dato ya esté, igual que en "Mis pendientes"
}
async function abrirFormHito(id){
  const h = await api('GET','/api/hitos/'+id);
  const s = h.clave==='entrega' ? await api('GET','/api/siniestros/'+h.siniestro_id) : null;
  const CON_DETALLE = ['en_complemento','bloqueado'];
  showModal(`
    <h3>Actualizar hito: ${esc(h.titulo)}</h3>
    <p class="subtle">${esc(h.hito_descripcion||'')}</p>
    <div class="field"><label>Nuevo estado</label><select id="fh_estado" onchange="
      document.getElementById('fh_motivo_wrap').style.display=this.value==='no_aplica'?'block':'none';
      document.getElementById('fh_mensaje_wrap').style.display=this.value==='enviado'?'block':'none';
      document.getElementById('fh_detalle_wrap').style.display=${JSON.stringify(CON_DETALLE)}.includes(this.value)?'block':'none';
      document.getElementById('fh_detalle_label').textContent=this.value==='en_complemento'?'¿Qué documento o refacción falta?':'¿Cuál es el motivo específico del bloqueo?';
    ">
      <option value="pendiente" ${h.estado==='pendiente'?'selected':''}>Pendiente</option>
      <option value="en_complemento" ${h.estado==='en_complemento'?'selected':''}>En complemento (falta documento/refacción)</option>
      <option value="esperando_autorizacion" ${h.estado==='esperando_autorizacion'?'selected':''}>Esperando autorización</option>
      <option value="en_proceso" ${h.estado==='en_proceso'?'selected':''}>En proceso</option>
      <option value="generado" ${h.estado==='generado'?'selected':''}>Generado (borrador listo)</option>
      <option value="revisado" ${h.estado==='revisado'?'selected':''}>Revisado</option>
      <option value="autorizado" ${h.estado==='autorizado'?'selected':''}>Autorizado</option>
      <option value="completado" ${h.estado==='completado'?'selected':''}>Completado</option>
      <option value="enviado" ${h.estado==='enviado'?'selected':''}>Enviado al cliente</option>
      <option value="bloqueado" ${h.estado==='bloqueado'?'selected':''}>Bloqueado</option>
      ${h.condicional?`<option value="no_aplica" ${h.estado==='no_aplica'?'selected':''}>No aplica</option>`:''}
    </select></div>
    <div class="field" id="fh_motivo_wrap" style="display:${h.estado==='no_aplica'?'block':'none'}"><label>Motivo de "no aplica"</label><input id="fh_motivo" value="${esc(h.motivo_no_aplica||'')}"></div>
    <div class="field" id="fh_detalle_wrap" style="display:${CON_DETALLE.includes(h.estado)?'block':'none'}"><label id="fh_detalle_label">${h.estado==='bloqueado'?'¿Cuál es el motivo específico del bloqueo?':'¿Qué documento o refacción falta?'}</label><input id="fh_detalle" value="${esc(h.detalle||'')}"></div>
    <div class="field" id="fh_mensaje_wrap" style="display:none"><label>Mensaje enviado al cliente (queda registrado en la bitácora)</label><textarea id="fh_mensaje"></textarea></div>
    ${h.clave==='entrega' && s && s.cubre_deducible==null ? `
    <div class="field"><label>¿El siniestro cubre deducible?</label><select id="fh_deducible">
      <option value="">Sin responder todavía</option>
      <option value="1">Sí</option>
      <option value="0">No</option>
    </select></div>` : ''}
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarHito(${id})">Guardar</button></div>
  `);
}
async function guardarHito(id){
  const estado = document.getElementById('fh_estado').value;
  const fhDeducible = document.getElementById('fh_deducible');
  const payload = {
    estado, motivo_no_aplica: document.getElementById('fh_motivo').value,
    detalle: document.getElementById('fh_detalle') ? document.getElementById('fh_detalle').value : '',
    mensaje: document.getElementById('fh_mensaje') ? document.getElementById('fh_mensaje').value : ''
  };
  if(fhDeducible && fhDeducible.value !== '') payload.cubre_deducible = fhDeducible.value === '1';
  try{
    await api('PATCH','/api/hitos/'+id, payload);
    toast('Hito actualizado.', 'success');
    closeModal(); render();
  }catch(e){}
}

// Proceso_Completo_Servicio_Cristian.docx (sección 2): sin credenciales de WhatsApp Business API no se
// puede crear el grupo ni mandar el mensaje solo -- se genera el texto de bienvenida listo para
// copiar/pegar al grupo, igual que ya se hace con el contexto de IA.
async function abrirMensajeBienvenida(siniestroId){
  const s = await api('GET','/api/siniestros/'+siniestroId);
  const texto = `Buen día, le damos la bienvenida a Servicio Cristian.\n\n` +
    `Vehículo: ${s.vehiculo||'(pendiente)'} · Placas: ${s.placas||'(pendiente)'}\n` +
    `Aseguradora: ${s.aseguradora}${s.numero?` · Siniestro: ${s.numero}`:''}\n\n` +
    `Así sigue el proceso a partir de hoy:\n` +
    `1. Revisamos la unidad y contamos con 72 horas para que la evaluación quede autorizada por la aseguradora.\n` +
    `2. En cuanto se autoriza, se asignan los proveedores de las refacciones necesarias.\n` +
    `3. En cuanto llegan las piezas, se repara la unidad.\n\n` +
    `Le vamos a mantener informado en este grupo durante todo el proceso. Cualquier duda, quedamos atentos.`;
  showModal(`
    <h3>Mensaje de bienvenida (WhatsApp)</h3>
    <p class="subtle">Crea el grupo de WhatsApp con el cliente (y el supervisor de siniestros si la aseguradora lo pide) y pega este mensaje ahí.</p>
    <div class="field"><textarea id="fbien_texto" readonly style="min-height:220px;">${esc(texto)}</textarea></div>
    <button class="btn small secondary" type="button" onclick="copiarMensajeBienvenida()">Copiar mensaje</button>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button><button class="btn" onclick="marcarGrupoWhatsappCreado(${siniestroId})">Marcar grupo creado</button></div>
  `, true);
}
function copiarMensajeBienvenida(){
  const el = document.getElementById('fbien_texto');
  el.select();
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(el.value);
    else document.execCommand('copy');
    toast('Mensaje copiado.', 'success');
  }catch(e){ toast('No se pudo copiar automáticamente; selecciona el texto manualmente.', 'warn'); }
}
async function marcarGrupoWhatsappCreado(siniestroId){
  try{
    await api('PATCH','/api/siniestros/'+siniestroId, { grupo_whatsapp_creado: 1 });
    toast('Grupo de WhatsApp marcado como creado.', 'success');
    closeModal(); render();
  }catch(e){}
}
// Proceso_Completo_Servicio_Cristian.docx (secciones 8-9): los dos avisos que Roberto hoy manda por
// correo. Confirmación previa porque disparan tareas automáticas a Alejandra y Daniela.
async function avisarProveedoresPendientes(siniestroId){
  if(!confirm('¿Avisar que la valuación ya está autorizada pero seguimos esperando proveedor? Se les avisará a Alejandra y Daniela.')) return;
  try{
    await api('PATCH','/api/siniestros/'+siniestroId+'/avisar-proveedores-pendientes', {});
    toast('Aviso enviado: proveedores pendientes.', 'success');
    render();
  }catch(e){}
}
async function enviarExpedienteCompleto(siniestroId){
  if(!confirm('¿Enviar el expediente completo al equipo (evaluación autorizada, orden de trabajo y proveedores ya asignados)? Se les avisará a Alejandra y Daniela.')) return;
  try{
    await api('PATCH','/api/siniestros/'+siniestroId+'/enviar-expediente-completo', {});
    toast('Expediente completo enviado al equipo.', 'success');
    render();
  }catch(e){}
}
/* ===================== MÓDULO ALEJANDRA: copiloto de IA (sin API conectada — copiar/pegar) ===================== */
async function abrirFormIA(siniestroId, hitoId){
  const r = await api('GET', `/api/mensajes-ia/contexto?siniestro_id=${siniestroId}${hitoId?`&hito_id=${hitoId}`:''}`);
  showModal(`
    <h3>Preparar mensaje con IA</h3>
    <ol style="padding-left:18px;margin:0 0 10px;">
      <li>Copia el contexto de abajo.</li>
      <li>Pégalo en tu ChatGPT y pide que redacte el mensaje para el cliente.</li>
      <li>Pega aquí la respuesta que te dio la IA y guarda el borrador.</li>
    </ol>
    <div class="field"><label>Contexto (solo lectura)</label><textarea id="fia_contexto" readonly style="min-height:180px;">${esc(r.texto)}</textarea></div>
    <button class="btn small secondary" type="button" onclick="copiarContextoIA()">Copiar contexto</button>
    <div class="field" style="margin-top:10px;"><label>Borrador de la IA (pégalo aquí)</label><textarea id="fia_borrador" style="min-height:120px;" placeholder="Pega aquí lo que te devolvió tu ChatGPT..."></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cerrar</button><button class="btn" onclick="guardarMensajeIa(${siniestroId}, ${hitoId||'null'})">Guardar borrador</button></div>
  `, true);
}
function copiarContextoIA(){
  const el = document.getElementById('fia_contexto');
  el.select();
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(el.value);
    else document.execCommand('copy');
    toast('Contexto copiado.', 'success');
  }catch(e){ toast('No se pudo copiar automáticamente; selecciona el texto manualmente.', 'warn'); }
}
async function guardarMensajeIa(siniestroId, hitoId){
  const contexto_usado = document.getElementById('fia_contexto').value;
  const borrador = document.getElementById('fia_borrador').value.trim();
  await api('POST','/api/mensajes-ia', { siniestro_id: siniestroId, hito_id: hitoId, contexto_usado, borrador });
  toast('Borrador guardado.', 'success');
  closeModal(); render();
}
async function cambiarEstadoMensajeIa(id, estado){
  try{
    await api('PATCH','/api/mensajes-ia/'+id, { estado });
    toast(estado==='enviado' ? 'Mensaje marcado como enviado y registrado en la bitácora.' : 'Mensaje marcado como revisado.', 'success');
    render();
  }catch(e){}
}
// 27-nov-2026 (Roberto: "¿consideras que todos deberíamos poder registrar unidades? me dicen que muchas veces Ale no
// lo hace por no estar en su lugar"): alta rápida para quien recibe la unidad. Se pregunta si está en piso o se fue
// circulando y a Ale le aparece en su inicio para que la reciba (ver server/altaRapida.js).
function formNuevoSiniestro(){
  showModal(`
    <h3>Registrar unidad</h3>
    <p class="subtle" style="margin-top:-4px;">Regístrala tú si Ale no está. A ella le aparece para que la reciba (inventario y datos del cliente).</p>
    <div class="field"><label>Número de siniestro</label><input id="f_numero" placeholder="0186561262A"></div>
    <div class="row-flex">
      <div class="field"><label>Aseguradora</label><select id="f_aseguradora" onchange="actualizarHintMapfre('f_aseguradora','f_hint_mapfre')">${ASEGURADORAS.map(a=>`<option>${a}</option>`).join('')}</select></div>
      <div class="field"><label>Vehículo</label><input id="f_vehiculo" placeholder="Marca / modelo"></div>
    </div>
    <p class="subtle" id="f_hint_mapfre" style="display:none;margin-top:-6px;">Para MAPFRE: captura el número tal como viene en la ODA, <b>sin agregar la terminación 1, 2 o 3</b>.</p>
    <div class="row-flex">
      <div class="field"><label>Placas</label><input id="f_placas"></div>
      <div class="field"><label>Fecha de ingreso</label><input id="f_fecha" type="date" value="${todayISO()}"></div>
    </div>
    <div class="field"><label>¿Dónde está la unidad?</label><select id="f_ubicacion"><option value="Piso">Está aquí en el taller (piso)</option><option value="Tránsito">Se fue circulando (tránsito)</option></select></div>
    <p class="subtle">Si dejas vehículo o placas vacíos, el siniestro se guarda como "Pendiente de completar" y podrás editarlo después.</p>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarSiniestro()">Guardar</button></div>
  `);
}
async function guardarSiniestro(){
  try{
    const s = await crearSiniestroRevisandoVolante({ // 19-nov-2026
      numero: document.getElementById('f_numero').value.trim(), aseguradora: document.getElementById('f_aseguradora').value,
      vehiculo: document.getElementById('f_vehiculo').value, placas: document.getElementById('f_placas').value.trim().toUpperCase(), fecha_ingreso: document.getElementById('f_fecha').value,
      ubicacion: document.getElementById('f_ubicacion').value, alta_rapida: 1 // 27-nov-2026
    });
    if(s.advertencia) toast(s.advertencia, 'warn'); else toast(currentUser && currentUser.rol === 'atencion_cliente' ? 'Unidad registrada.' : 'Unidad registrada. A Ale le aparece para recibirla.', 'success');
    closeModal(); goSiniestro(s.id);
  }catch(e){
    if(e.data && e.data.duplicado){ closeModal(); goSiniestro(e.data.duplicado.id); }
  }
}
function abrirFormEditarSiniestro(id){
  api('GET','/api/siniestros/'+id).then(s=>{
    const esAtencionCliente = currentUser && (currentUser.rol==='atencion_cliente' || currentUser.rol==='admin');
    const REQ_OPCIONES = [['por_definir','Por definir'],['si','Sí'],['no','No']];
    showModal(`
      <h3>Editar siniestro ${esc(s.numero)}</h3>
      <!-- Punto 2 del documento PORTAL SC (Orlando, 8-sep-2026): Alejandra en ocasiones captura mal el
           número de siniestro y antes no había forma de corregirlo -- se agrega aquí, con la misma
           validación de duplicados que ya protege el alta (POST /api/siniestros). -->
      <div class="row-flex">
        <div class="field"><label>Número de siniestro</label><input id="fe_numero" value="${esc(s.numero||'')}" onkeyup="actualizarHintMapfre('fe_aseguradora','fe_hint_mapfre')"></div>
        <div class="field"><label>Aseguradora</label><select id="fe_aseguradora" onchange="actualizarHintMapfre('fe_aseguradora','fe_hint_mapfre')">${ASEGURADORAS.map(a=>`<option ${s.aseguradora===a?'selected':''}>${a}</option>`).join('')}</select></div>
      </div>
      <p class="subtle" id="fe_hint_mapfre" style="display:none;margin-top:-6px;">Para MAPFRE: captura el número tal como viene en la ODA, <b>sin agregar la terminación 1, 2 o 3</b>.</p>
      <div class="row-flex">
        <div class="field"><label>Vehículo</label><input id="fe_vehiculo" value="${esc(s.vehiculo||'')}"></div>
      </div>
      <div class="row-flex">
        <div class="field"><label>Placas</label><input id="fe_placas" value="${esc(s.placas||'')}"></div>
        <div class="field"><label>Año/modelo</label><input id="fe_anio" value="${esc(s.anio_modelo||'')}"></div>
      </div>
      <div class="field"><label>Notas</label><textarea id="fe_notas">${esc(s.notas||'')}</textarea></div>
      ${esAtencionCliente?`
      <div class="section" style="border-top:1px solid var(--borde,#e5e7eb);margin-top:10px;padding-top:10px;">
        <h4 style="margin:0 0 8px;">Datos de cliente (módulo Alejandra)</h4>
        <div class="row-flex">
          <div class="field"><label>Nombre del cliente</label><input id="fe_cliente_nombre" value="${esc(s.cliente_nombre||'')}"></div>
          <div class="field"><label>Teléfono / WhatsApp</label><input id="fe_cliente_telefono" value="${esc(s.cliente_telefono||'')}"></div>
        </div>
        <div class="field"><label>Correo</label><input id="fe_cliente_correo" type="email" value="${esc(s.cliente_correo||'')}"></div>
        <div class="field"><label>Notas de contacto</label><textarea id="fe_cliente_notas">${esc(s.cliente_notas||'')}</textarea></div>
        <div class="row-flex">
          <div class="field"><label>Orden de admisión</label><input id="fe_orden_admision" value="${esc(s.orden_admision||'')}"></div>
          <div class="field"><label>Etapa actual</label><input id="fe_etapa_actual" value="${esc(s.etapa_actual||'')}"></div>
        </div>
        <div class="field"><label>¿Requiere cambio de refacciones?</label><select id="fe_requiere_refacciones">
          ${REQ_OPCIONES.map(([v,l])=>`<option value="${v}" ${s.requiere_refacciones===v?'selected':''}>${l}</option>`).join('')}
        </select></div>
      </div>`:''}
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionSiniestro(${id})">Guardar cambios</button></div>
    `);
  });
}
async function guardarEdicionSiniestro(id){
  const payload = {
    numero: document.getElementById('fe_numero').value, aseguradora: document.getElementById('fe_aseguradora').value, vehiculo: document.getElementById('fe_vehiculo').value,
    placas: document.getElementById('fe_placas').value, anio_modelo: document.getElementById('fe_anio').value, notas: document.getElementById('fe_notas').value
  };
  const campoCliente = document.getElementById('fe_cliente_nombre');
  if(campoCliente){
    payload.cliente_nombre = campoCliente.value;
    payload.cliente_telefono = document.getElementById('fe_cliente_telefono').value;
    payload.cliente_correo = document.getElementById('fe_cliente_correo').value;
    payload.cliente_notas = document.getElementById('fe_cliente_notas').value;
    payload.orden_admision = document.getElementById('fe_orden_admision').value;
    payload.etapa_actual = document.getElementById('fe_etapa_actual').value;
    payload.requiere_refacciones = document.getElementById('fe_requiere_refacciones').value;
  }
  try{
    await api('PATCH','/api/siniestros/'+id, payload);
    toast('Siniestro actualizado.', 'success');
    closeModal(); render();
    if(payload.cliente_telefono) avisarTelRepetido(id, payload.cliente_telefono, payload.cliente_nombre); // 31-dic-2026
  }catch(e){
    // El toast de error ya lo mostró api(); si es un número duplicado, se deja el formulario abierto
    // para que se corrija -- no se navega a ningún lado (a diferencia del alta, aquí no hay un siniestro
    // "nuevo" a medio crear que convenga redirigir).
  }
}
// Hallazgo M-01 (Informe Daniela): con cientos de siniestros, un <select> plano era imposible de usar
// a ojo -- se cambia por un campo de texto con búsqueda nativa (datalist) por número o vehículo.
function formNuevoPedido(){
  api('GET','/api/siniestros').then(siniestros=>{
    window.__siniestrosParaPedido = siniestros;
    showModal(`
      <h3>Nuevo pedido</h3>
      <div class="field"><label>Siniestro</label>
        <input id="f_sin_buscar" list="dl_siniestros" placeholder="Escribe para buscar por número o vehículo…" autocomplete="off">
        <datalist id="dl_siniestros">${siniestros.map(s=>`<option value="${esc(s.numero)} — ${esc(s.vehiculo||'')}">`).join('')}</datalist>
      </div>
      <div class="row-flex">
        <div class="field"><label>Número de pedido</label><input id="f_numped" placeholder="1137000"></div>
        <div class="field"><label>Fecha prevista</label><input id="f_fechaprev" type="date" value="${todayISO()}"></div>
      </div>
      <div class="field"><label>Estatus Inpart</label><select id="f_estinpart">${['Aguardando confirmación','En procesamiento','Facturado','Entregado','Recibido','Cancelado','Otro'].map(e=>`<option>${e}</option>`).join('')}</select></div>
      <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarPedido()">Guardar</button></div>
    `);
  });
}
async function guardarPedido(confirmarFechaPrevista){
  const textoSiniestro = document.getElementById('f_sin_buscar').value;
  const numeroBuscado = textoSiniestro.split(' — ')[0].trim();
  const siniestroElegido = (window.__siniestrosParaPedido||[]).find(s=>s.numero===numeroBuscado);
  if(!siniestroElegido){ toast('Selecciona un siniestro de la lista (escribe y elige una de las sugerencias).', 'error'); return; }
  const payload = {
    numero: document.getElementById('f_numped').value.trim(), siniestro_id: siniestroElegido.id,
    fecha_prevista: document.getElementById('f_fechaprev').value, estatus_inpart: document.getElementById('f_estinpart').value
  };
  if(confirmarFechaPrevista) payload.confirmar_fecha_prevista = true;
  try{
    const p = await api('POST','/api/pedidos', payload, { silent: true });
    if(p.advertencias && p.advertencias.length) p.advertencias.forEach(a=>toast(a,'warn')); else toast('Pedido registrado.', 'success');
    closeModal(); goSiniestro(p.siniestro_id);
  }catch(e){
    if(e.data && e.data.duplicado){ closeModal(); goSiniestro(e.data.duplicado.siniestro_id); return; }
    // Hallazgo A-05: fecha prevista hoy o anterior — pedir confirmación explícita en vez de bloquear en silencio.
    if(e.data && e.data.error === 'FECHA_PREVISTA_INVALIDA'){
      if(confirm(e.data.mensaje + ' ¿Confirmas que es correcta y quieres continuar?')) return guardarPedido(true);
      return;
    }
    toast((e.data && e.data.error) || e.message || 'Error al guardar el pedido.', 'error');
  }
}
function formNuevoProveedor(){
  showModal(`
    <h3>Nuevo proveedor</h3>
    <div class="field"><label>Razón social</label><input id="f_rs"></div>
    <div class="row-flex">
      <div class="field"><label>Contacto</label><input id="f_cont"></div>
      <div class="field"><label>Correo</label><input id="f_correo" type="email"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Teléfono</label><input id="f_tel"></div>
      <div class="field"><label>Teléfono alterno</label><input id="f_tel_alt"></div>
    </div>
    <div class="field"><label>Reglas especiales</label><textarea id="f_regla" placeholder="Ej. confirmar siempre por teléfono además de correo."></textarea></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarProveedor()">Guardar</button></div>
  `);
}
async function guardarProveedor(){
  const razon_social = document.getElementById('f_rs').value.trim();
  if(!razon_social){ toast('La razón social es obligatoria.', 'error'); return; }
  try{
    const pv = await api('POST','/api/proveedores', {
      razon_social, contacto: document.getElementById('f_cont').value, correo: document.getElementById('f_correo').value,
      telefono: document.getElementById('f_tel').value, telefono_alterno: document.getElementById('f_tel_alt').value,
      regla_especial: document.getElementById('f_regla').value
    });
    toast('Proveedor registrado.', 'success');
    closeModal(); goProveedor(pv.id);
  }catch(e){}
}
async function abrirFormEditarProveedor(id){
  const datos = await api('GET','/api/proveedores/'+id);
  showModal(`
    <h3>Editar proveedor</h3>
    <div class="row-flex">
      <div class="field"><label>Contacto</label><input id="fpv_cont" value="${esc(datos.contacto||'')}"></div>
      <div class="field"><label>Correo</label><input id="fpv_correo" type="email" value="${esc(datos.correo||'')}"></div>
    </div>
    <div class="row-flex">
      <div class="field"><label>Teléfono</label><input id="fpv_tel" value="${esc(datos.telefono||'')}"></div>
      <div class="field"><label>Teléfono alterno</label><input id="fpv_tel_alt" value="${esc(datos.telefono_alterno||'')}"></div>
    </div>
    <div class="field"><label>Reglas especiales</label><textarea id="fpv_regla">${esc(datos.regla_especial||'')}</textarea></div>
    <div class="field"><label><input id="fpv_activo" type="checkbox" ${datos.activo?'checked':''}> Proveedor activo</label></div>
    <div class="modal-actions"><button class="btn secondary" onclick="closeModal()">Cancelar</button><button class="btn" onclick="guardarEdicionProveedor(${id})">Guardar</button></div>
  `);
}
async function guardarEdicionProveedor(id){
  try{
    await api('PATCH','/api/proveedores/'+id, {
      contacto: document.getElementById('fpv_cont').value, correo: document.getElementById('fpv_correo').value,
      telefono: document.getElementById('fpv_tel').value, telefono_alterno: document.getElementById('fpv_tel_alt').value,
      regla_especial: document.getElementById('fpv_regla').value, activo: document.getElementById('fpv_activo').checked ? 1 : 0
    });
    toast('Proveedor actualizado.', 'success');
    closeModal(); goProveedor(id);
  }catch(e){}
}

/* ===================== VISTA: REGLAS ===================== */
function viewReglas(){
  const reglas = [
    ['R-01','Al revisar Inpart, usar como fecha inicial el 1 de enero del año en curso y como final el día actual.'],
    ['R-02','Número que empieza con "018" y termina en "A" se trata como siniestro GNP; los más cortos suelen ser pedidos.'],
    ['R-03','Antes de generar un correo, se agrupan y revisan todas las piezas de cada proveedor en ese pedido.'],
    ['R-04','Cualquier pieza recibida se excluye del correo, sin mencionarlo en el cuerpo.'],
    ['R-05','Si todas las piezas del pedido están recibidas o canceladas, no se genera correo.'],
    ['R-06','Facturado no equivale a recibido: sigue pendiente hasta confirmar recepción física.'],
    ['R-07','Ningún proveedor se bloquea permanentemente; solo exclusiones temporales por envío con motivo.'],
    ['R-08','Seguimientos GNP copian por defecto a cristian.hernandezortiz@gnp.com.mx, luis.ramirezalvarez@gnp.com.mx y roveytia@hotmail.com.'],
    ['R-09','Los destinatarios de copia se pueden editar o quitar antes de aprobar el correo.'],
    ['R-10','Nunca se guardan contraseñas de Inpart, Gmail ni ningún otro sistema en el tablero.']
  ];
  return `
  <h2>Reglas operativas</h2>
  <div class="section"><table><thead><tr><th>ID</th><th>Regla</th></tr></thead><tbody>
  ${reglas.map(r=>`<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="section">
    <h3>Sobre las pruebas de este sistema</h3>
    <p class="subtle">Las pruebas de aceptación (CA-01 a CA-10 y el caso real de Daniela) ahora son un archivo de pruebas automatizadas real en el proyecto (<code>tests/api.test.js</code>), que falla de verdad si una regla se rompe — no un panel que siempre marca "aprobado" (corrección F-09).</p>
  </div>`;
}

/* ===================== VISTA: WHATSAPP (bandeja manual asistida) ===================== */
// Rama aislada whatsapp-bandeja-manual (14-sep-2026): pantalla MUY simple, autorizada por Roberto, para
// que Alejandra/Vanessa/Daniela envíen manualmente por WhatsApp Web los mensajes que el motor de WhatsApp
// Fase A ya detecta (server/whatsappFaseA.js, sin tocar). Sin filtros avanzados, sin selección de
// plantilla, sin redacción manual, sin envío masivo -- un solo botón principal por mensaje.
function puedeEnviarWhatsapp(){
  return currentUser && ['atencion_cliente','vanessa','operativo'].includes(currentUser.rol);
}
async function viewWhatsapp(){
  const [resumenWa, lista] = await Promise.all([
    api('GET','/api/whatsapp-manual/resumen'),
    state.whatsappSubview==='pendientes' ? api('GET','/api/whatsapp-manual/pendientes'+(state.whatsappQ?('?q='+encodeURIComponent(state.whatsappQ)):''))
      : state.whatsappSubview==='en_proceso' ? api('GET','/api/whatsapp-manual/en-proceso'+(state.whatsappQ?('?q='+encodeURIComponent(state.whatsappQ)):''))
      : api('GET','/api/whatsapp-manual/enviados'+(state.whatsappQ?('?q='+encodeURIComponent(state.whatsappQ)):'')),
  ]);
  whatsappPendientesBadge = resumenWa.pendientes;
  const SUB = state.whatsappSubview;
  const filaAcciones = (item) => {
    if(SUB === 'pendientes'){
      if(item.tipo === 'informativo' || !item.accionable){
        return `<span class="subtle">${esc(item.motivo || 'Mensaje bloqueado; requiere revisión.')}</span>`;
      }
      if(!puedeEnviarWhatsapp()) return `<span class="subtle">Solo consulta</span>`;
      return `<button class="btn small" onclick="enviarPorWhatsappBandeja(${item.envio_id})">Enviar por WhatsApp</button>`;
    }
    if(SUB === 'en_proceso'){
      const esMio = currentUser && item.abierto_por === currentUser.id;
      return esMio ? `<button class="btn small secondary" onclick="continuarEnvioWhatsappBandeja(${item.envio_id})">Continuar</button>`
        : `<span class="subtle">En proceso (${esc(item.abierto_por_nombre||'')})</span>`;
    }
    return `<span class="badge verde">Enviado</span>`;
  };
  const filas = lista.map(item => `
    <tr>
      <td><b>${esc(item.cliente_nombre || '(sin nombre)')}</b><div class="subtle">${esc(item.vehiculo||'')}</div></td>
      <td>${esc(item.siniestro_numero)}</td>
      <td>${esc(item.plantilla_nombre)}</td>
      <td class="subtle">${fmtAntiguedad(item.detectado_en || item.abierto_en || item.confirmado_en)}</td>
      <td>${filaAcciones(item)}</td>
    </tr>`).join('');
  return `
  <h2>WhatsApp</h2>
  <p class="subtle">Mensajes que SC Control ya detectó automáticamente, listos para enviarse a mano por WhatsApp Web. El texto es exactamente la plantilla acordada, firmado únicamente como Servicio Cristian.</p>
  <div class="grid-cards">
    <div class="card azul" onclick="setWhatsappSubview('pendientes')"><div class="num">${resumenWa.pendientes}</div><div class="label">Pendientes</div></div>
    <div class="card ambar" onclick="setWhatsappSubview('en_proceso')"><div class="num">${resumenWa.en_proceso}</div><div class="label">En proceso</div></div>
    <div class="card verde" onclick="setWhatsappSubview('enviados')"><div class="num">${resumenWa.enviados}</div><div class="label">Enviados</div></div>
  </div>
  <div class="section">
    <div class="field"><input placeholder="Buscar por cliente o número de siniestro…" value="${esc(state.whatsappQ)}" oninput="buscarWhatsappBandeja(this.value)"></div>
    <table><thead><tr><th>Cliente</th><th>Siniestro</th><th>Motivo / etapa</th><th>Antigüedad</th><th></th></tr></thead>
    <tbody>${filas || `<tr><td colspan="5"><div class="empty">Sin mensajes en "${SUB==='pendientes'?'Pendientes':SUB==='en_proceso'?'En proceso':'Enviados'}".</div></td></tr>`}</tbody></table>
  </div>`;
}
function setWhatsappSubview(sub){ state.whatsappSubview = sub; render(); }
let _whatsappBuscarTimeout = null;
function buscarWhatsappBandeja(valor){
  state.whatsappQ = valor;
  clearTimeout(_whatsappBuscarTimeout);
  _whatsappBuscarTimeout = setTimeout(()=> render(), 350);
}
// Paso 2-5 del flujo: reclamar atómicamente, revalidar, abrir WhatsApp Web, y mostrar únicamente la
// pregunta de confirmación al regresar.
//
// Corrección de Roberto (revisión independiente, 14-sep-2026, punto 2): window.open() llamado DESPUÉS de
// un await ya no cuenta, para Chrome, como resultado directo de un clic del usuario -- el navegador puede
// tratarlo como ventana emergente no solicitada y bloquearlo silenciosamente. La solución es abrir la
// pestaña de forma SÍNCRONA, en el mismo evento de clic, antes de cualquier await ('' como URL -- pestaña
// en blanco) y solo DESPUÉS navegarla (tab.location.href) al enlace de WhatsApp Web ya reclamado y
// revalidado. Si el reclamo falla (alguien más lo tomó, ya no es vigente, etc.), la pestaña en blanco se
// cierra sola -- nunca se le deja abierta sin destino.
function enviarPorWhatsappBandeja(envioId){
  const tab = window.open('', '_blank');
  reclamarYAbrirEnPestana(tab, () => api('POST', `/api/whatsapp-manual/envios/${envioId}/reclamar`, {}));
}
function continuarEnvioWhatsappBandeja(envioId){
  const tab = window.open('', '_blank');
  reclamarYAbrirEnPestana(tab, () => api('GET', `/api/whatsapp-manual/envios/${envioId}`));
}
async function reclamarYAbrirEnPestana(tab, solicitud){
  try{
    const envio = await solicitud();
    abrirWhatsappYConfirmar(envio, tab);
  }catch(e){
    if(tab && !tab.closed) tab.close();
    render(); // la lista puede haber cambiado (mensaje tomado por alguien más, o ya no vigente).
  }
}
function abrirWhatsappYConfirmar(envio, tab){
  if(envio.link){
    const link = linkWhatsappSegunDispositivo(envio.link); // en celular abre la app de WhatsApp (5-nov-2026)
    if(tab && !tab.closed) tab.location.href = link;
    else window.open(link, '_blank'); // reabrir el enlace guardado (p. ej. tras navegar de pantalla) sin pestaña previa.
  } else if(tab && !tab.closed){
    tab.close();
  }
  showModal(`
    <h3>¿El mensaje fue enviado?</h3>
    <p class="subtle">Siniestro ${esc(envio.siniestro_numero)}</p>
    <div class="modal-actions">
      <button class="btn secondary" onclick="confirmarEnvioWhatsappBandeja(${envio.id}, false)">No</button>
      <button class="btn" onclick="confirmarEnvioWhatsappBandeja(${envio.id}, true)">Sí</button>
    </div>
  `);
}
async function confirmarEnvioWhatsappBandeja(envioId, enviado){
  try{
    await api('POST', `/api/whatsapp-manual/envios/${envioId}/confirmar`, { enviado });
    closeModal();
    toast(enviado ? 'Envío registrado.' : 'Mensaje liberado; vuelve a Pendientes.', 'success');
    if(state.view==='whatsapp') render(); else actualizarBadgeWhatsapp();
  }catch(e){ closeModal(); }
}

/* ===================== VISTA: RESPALDOS (solo admin) ===================== */
async function viewRespaldos(){
  const lista = await api('GET', '/api/respaldos');
  function fmtBytes(n){
    if(n > 1024*1024) return (n/1024/1024).toFixed(2) + ' MB';
    if(n > 1024) return (n/1024).toFixed(0) + ' KB';
    return n + ' B';
  }
  return `
  <h2>Respaldos de la base de datos</h2>
  <p class="subtle">Ítem 11 del triage de Daniela. Se crea un respaldo automático completo cada 24 horas
  (se conservan los últimos 14). Además del respaldo automático de Render (instantánea diaria del disco,
  conservada al menos 7 días, restaurable desde su panel), aquí puedes crear y descargar un respaldo
  manual de la base de datos en cualquier momento — por ejemplo, antes de una carga masiva grande.</p>
  <div class="section">
    <button class="btn" onclick="crearRespaldoAhora()">Crear respaldo ahora</button>
  </div>
  <div class="section">
    ${lista.length===0?'<div class="empty">Sin respaldos todavía. Crea el primero con el botón de arriba.</div>':`
    <table><thead><tr><th>Archivo</th><th>Tamaño</th><th>Creado</th><th></th></tr></thead><tbody>
    ${lista.map(r=>`<tr>
      <td>${esc(r.nombre)}</td>
      <td>${fmtBytes(r.tamano_bytes)}</td>
      <td>${fmtFechaHora(r.creado_en)}</td>
      <td><a class="link" href="/api/respaldos/${encodeURIComponent(r.nombre)}/descargar" target="_blank">Descargar</a></td>
    </tr>`).join('')}
    </tbody></table>`}
  </div>`;
}
async function crearRespaldoAhora(){
  await api('POST', '/api/respaldos');
  render();
}

/* ===================== INIT ===================== */
(async function init(){
  try{
    const r = await api('GET','/api/auth/me', null, { silent:true });
    currentUser = r.user;
    document.getElementById('topHeader').classList.remove('hidden');
    document.getElementById('footerNote').classList.remove('hidden');
    document.getElementById('userChip').textContent = currentUser.nombre;
    aplicarMiPantalla(); // 27-nov-2026
    iniciarRevisionVersion(); // 30-nov-2026
    render();
  }catch(e){
    renderLogin();
  }
})();
