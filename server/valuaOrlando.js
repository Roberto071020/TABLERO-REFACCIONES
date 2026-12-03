// ===================== Zurich y ANA los valúa Orlando (3-dic-2026) =====================
// Roberto: "Zurich y ANA los valúa él" (Orlando). Acordado: para esas dos aseguradoras Orlando, en su inicio,
// registra "Valué y envié" (en lugar de "Enviar a Roberto"), "Llegó la respuesta" (con su reautorización si es
// parcial) y "Enviar expediente completo" (avisa a Alejandra y Daniela). A Roberto ya no le llegan a su "Por valuar",
// "Esperando" ni "Arrancar"; las sigue viendo en el panorama. "Solo cuando sea ANA necesito que se pueda seleccionar si
// es por BDEO o ACG" -> sistema_valuacion obligatorio para ANA; Zurich queda como "Sistema propio (Zurich)".
// "Los que se valúen de ANA mediante ACG sí lo hago yo" -> ANA por ACG sigue con Roberto (Orlando se la envía como
// siempre); ANA por BDEO y Zurich, Orlando.
const ASEGURADORAS = ['ANA', 'ZURICH'];
const LINEA_BASE = '2026-12-03 06:00:00'; // "Arrancar" de Orlando: autorizaciones desde hoy (lo anterior ya se arrancó por correo)
const SISTEMAS_ANA = ['BDEO', 'ACG'];
const SISTEMA_ZURICH = 'Sistema propio (Zurich)';

const norm = a => String(a || '').trim().toUpperCase();
// sistema: el sistema_valuacion de la unidad. ANA por ACG -> Roberto.
function valuaOrlando(aseguradora, sistema){
  const a = norm(aseguradora);
  if(!ASEGURADORAS.includes(a)) return false;
  return !(a === 'ANA' && String(sistema || '').trim().toUpperCase() === 'ACG');
}
// Fragmento SQL (alias s): Zurich, o ANA que no sea por ACG.
const SQL = `(UPPER(TRIM(COALESCE(s.aseguradora,''))) = 'ZURICH' OR (UPPER(TRIM(COALESCE(s.aseguradora,''))) = 'ANA' AND UPPER(COALESCE(s.sistema_valuacion,'')) != 'ACG'))`;
// ¿Puede este usuario hacer la parte de "Roberto" (valuar / reautorización / arranque) en esta unidad?
function puedeComoValuador(usuario, aseguradora, sistema){
  if(!usuario) return false;
  if(usuario.supervisa) return false;
  if(['admin','jefe'].includes(usuario.rol)) return true;
  return usuario.rol === 'orlando' && valuaOrlando(aseguradora, sistema);
}
module.exports = { ASEGURADORAS, LINEA_BASE, SISTEMAS_ANA, SISTEMA_ZURICH, SQL, valuaOrlando, puedeComoValuador };
