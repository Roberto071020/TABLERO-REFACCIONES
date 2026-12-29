// ===================== Candados de la entrega (16-dic-2026) =====================
// Roberto (16-dic-2026), tras la encuesta del Camry 0188792246A ("me lo entregaron con pegatinas, sucio, manchado, oliendo
// de la fregada y lleno de basura"): el tablero tenía la revisión de calidad "Todo cumple" capturada un día DESPUÉS de la
// entrega, por la misma persona que entregó, y la fecha de entrega corregida hacia atrás. "No quiero depender más de
// personas", "y las demás correcciones que me sugeriste". Acordado: no se puede registrar la entrega si...
//   1) no hay fotos de la unidad terminada y limpia (mínimo 4: frente, atrás, lado e interior);
//   2) la fecha de entrega es anterior al día en que se liberó calidad (no se puede registrar "hacia atrás").
// (Se propuso también que calidad y entrega fueran de personas distintas; Roberto, 16-dic-2026: "algunas veces quien hace
// la revisión de calidad y entrega sí es la misma persona" -> se quitó.)
//   3) (29-dic-2026) lleva deducible y no está confirmado el pago (server/deducibleEntrega.js): este aplica a todos.
// Roberto (admin) no tiene los otros candados: él decide.
const FOTOS_TERMINADO_MINIMAS = 4;

function fotosTerminado(db, siniestroId){
  try{ return require('./fotos').contarFotosEtapa(db, siniestroId, 'terminado'); }
  catch(e){
    return db.prepare(`SELECT COUNT(*) n FROM archivos WHERE entidad_tipo='siniestro' AND entidad_id=? AND tipo='foto' AND etapa='terminado' AND eliminado=0`).get(siniestroId).n;
  }
}
function liberacionCalidad(db, siniestroId){
  return db.prepare(`SELECT usuario_id, usuario_nombre, fecha FROM auditoria WHERE entidad_tipo='siniestro' AND entidad_id=? AND campo='estado_calidad' AND valor_nuevo='liberado'
    ORDER BY id DESC LIMIT 1`).get(siniestroId) || null;
}
const diaMX = utc => utc ? new Date(Date.parse(String(utc).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(utc)) ? '' : 'Z')) - 6 * 3600000).toISOString().slice(0, 10) : null;

// Regresa la lista de lo que falta (vacía = se puede entregar).
function faltantes(db, s, usuario, fechaEntrega){
  const DE = require('./deducibleEntrega');
  const deducible = DE.falta(s) ? [{ codigo:'DEDUCIBLE', texto: DE.TEXTO }] : [];
  if(!usuario || usuario.rol === 'admin') return deducible;
  // Las pruebas viejas de entrega (otras reglas) los apagan con CANDADOS_ENTREGA=0; en el servidor siempre están prendidos.
  if(process.env.TEST_DB_PATH && process.env.CANDADOS_ENTREGA === '0') return [];
  const f = [...deducible];
  const fotos = fotosTerminado(db, s.id);
  if(fotos < FOTOS_TERMINADO_MINIMAS) f.push({ codigo:'FOTOS_TERMINADO', fotos,
    texto:`Faltan fotos de la unidad terminada y limpia: llevas ${fotos} de ${FOTOS_TERMINADO_MINIMAS} (frente, atrás, un lado y el interior). Revisa que no tenga etiquetas, manchas ni basura.` });
  const lib = liberacionCalidad(db, s.id);
  const diaLib = lib ? diaMX(lib.fecha) : null;
  if(diaLib && fechaEntrega && String(fechaEntrega).slice(0, 10) < diaLib) f.push({ codigo:'FECHA_ANTERIOR',
    texto:`La fecha de entrega no puede ser anterior a la revisión de calidad (${diaLib}). Si ya se había entregado, avísale a Roberto.` });
  return f;
}

module.exports = { FOTOS_TERMINADO_MINIMAS, fotosTerminado, liberacionCalidad, faltantes };
