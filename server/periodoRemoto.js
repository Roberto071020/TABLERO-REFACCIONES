// ===================== Daniela desde casa, 15 al 31 de diciembre de 2026 =====================
// Roberto (3-dic-2026): "aproximadamente del 15 al 31 de diciembre Dani no estará físicamente en oficina ... ella
// seguirá trabajando desde su casa con su equipo y las refacciones serán revisadas en oficina por Beto y Ale para que
// ella pueda dar el seguimiento en sistema desde su casa, a cambio con Ale ella va a darle atención al seguimiento a
// clientes esos días". "El 15 es martes". "La revisión por Ale y Beto solo esos días, ya posterior vemos".
// Mientras dura el periodo:
//   1) Daniela registra su entrada SIN el candado de ubicación (sigue con foto y hora: la puntualidad cuenta igual).
//   2) Beto y Alejandra usan la pantalla de revisión de piezas (Llegó bien / Llegó mal / No ha llegado) y les llega
//      el aviso de "piezas entregadas por el proveedor".
//   3) A Daniela le llegan los avisos de clientes de Alejandra (unidad lista, agendar reingreso) y tiene el botón
//      "Avisos a clientes" en su inicio.
// El 1 de enero todo vuelve solo a la normalidad. Para mover las fechas basta cambiar DESDE/HASTA.
// 4-dic-2026 (Roberto: "empezamos con la nueva modalidad de trabajo desde hoy para que se vayan acostumbrando estando Dani
// aquí todavía, lo único que sí podemos dejar pendiente hasta ese día es el reporte de la entrada de Dani sin estar aquí"):
// los puntos 2 y 3 arrancan el 4 de diciembre (DESDE_TRABAJO); la entrada desde casa (punto 1) sigue desde el 15.
const DESDE_TRABAJO = process.env.REMOTO_TRABAJO_DESDE || '2026-12-04';
const DESDE = process.env.REMOTO_DANIELA_DESDE || '2026-12-15';
const HASTA = process.env.REMOTO_DANIELA_HASTA || '2026-12-31';
const EMAIL = 'daniela@serviciocristian.mx';
const CUBREN_PIEZAS = ['beto', 'atencion_cliente'];

function hoyMX(){ return new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10); }
const esSC = () => { try{ return !!require('./taller').esSC; }catch(e){ return false; } };
// Modalidad de trabajo (Beto/Ale revisan piezas, Dani atiende clientes): del 4 al 31 de diciembre.
function activo(fecha = hoyMX()){ return esSC() && fecha >= DESDE_TRABAJO && fecha <= HASTA; }
const esDaniela = u => !!u && String(u.email || '').toLowerCase() === EMAIL;
// 16-dic-2026 (Roberto: Vanessa "regresa el 28 pero está trabajando desde casa, no registra entrada al tablero porque no se
// lo permite por ubicación"): misma excepción que Dani, para Vanessa (rol 'vanessa') hasta el 27 de diciembre.
const VANESSA_HASTA = process.env.REMOTO_VANESSA_HASTA || '2026-12-27';
const esVanessa = u => !!u && (u.rol_base || u.rol) === 'vanessa';
function entradaRemotaVanessa(u, fecha = hoyMX()){ return esSC() && fecha <= VANESSA_HASTA && esVanessa(u); }
// Entrada de Dani desde casa: del 15 al 31 de diciembre.
function entradaRemota(u, fecha = hoyMX()){ return (esSC() && fecha >= DESDE && fecha <= HASTA && esDaniela(u)) || entradaRemotaVanessa(u, fecha); }
function cubrePiezas(u, fecha){ return activo(fecha) && !!u && CUBREN_PIEZAS.includes(u.rol_base || u.rol); }
function atiendeClientes(u, fecha){ return activo(fecha) && esDaniela(u); }
// 16-dic-2026 (Orlando, correo "CAMBIOS SC CONTROL", aprobado por Roberto): "durante el tiempo de ausencia de Daniela,
// pueda tener acceso al área de proveedores, para darle seguimiento a los siniestros". Orlando entra a Proveedores,
// Piezas recibidas, Incidencias, Correos pendientes, Carga masiva y al módulo de refacciones de Dani hasta el 31-dic.
const ORLANDO_PROV_HASTA = process.env.ORLANDO_PROVEEDORES_HASTA || '2026-12-31';
function cubreProveedores(u, fecha = hoyMX()){ return esSC() && fecha <= ORLANDO_PROV_HASTA && !!u && (u.rol_base || u.rol) === 'orlando'; }
// Lo que el tablero necesita saber en pantalla (se agrega a /api/auth/me).
function banderas(u){
  if(cubreProveedores(u)) return { cubre_proveedores: true, proveedores_hasta: ORLANDO_PROV_HASTA };
  if(entradaRemotaVanessa(u)) return { entrada_remota: true, remoto_hasta: VANESSA_HASTA };
  if(!activo()) return {};
  return { entrada_remota: entradaRemota(u), cubre_piezas: cubrePiezas(u), atiende_clientes: atiendeClientes(u), remoto_hasta: HASTA };
}
module.exports = { ORLANDO_PROV_HASTA, cubreProveedores, VANESSA_HASTA, entradaRemotaVanessa, DESDE, DESDE_TRABAJO, HASTA, EMAIL, activo, entradaRemota, cubrePiezas, atiendeClientes, banderas };
