// ===================== Candado del deducible en la entrega (29-dic-2026) =====================
// De 18 entregas de diciembre con deducible, 16 no tenían confirmado el pago: el botón "Registrar entrega" del expediente
// solo pedía la fecha. Roberto preguntó "¿sugieres el candado?" y lo aprobó para las que siguen ("De las ya entregadas
// vamos a dejarlo pendiente para no saturar con cosas por hacer"): las ya entregadas no se tocan ni piden nada.
//   - Si lleva deducible y no está confirmado el pago, no se registra la entrega (nadie, tampoco Roberto ni Claude).
//   - Roberto puede autorizar una excepción con motivo; queda guardada.
const vacio = v => !String(v == null ? '' : v).trim();
const TEXTO = 'Lleva deducible y no está confirmado el pago. Confírmalo antes de entregar; si no lo ha pagado, solo Roberto puede autorizar la entrega.';

function asegurar(db){
  const hay = new Set(db.prepare(`SELECT name FROM pragma_table_info('siniestros')`).all().map(c => c.name));
  for(const c of ['deducible_excepcion_motivo', 'deducible_excepcion_por', 'deducible_excepcion_en'])
    if(!hay.has(c)) db.exec(`ALTER TABLE siniestros ADD COLUMN ${c} TEXT`);
}
// ¿Falta confirmar el deducible para poder entregarla?
function falta(s){
  if(process.env.TEST_DB_PATH && process.env.CANDADOS_ENTREGA === '0') return false; // igual que candadosEntrega.js
  return Number(s.deducible_aplica) === 1 && vacio(s.fecha_entrega_real) && vacio(s.deducible_pagado_confirmado_en) && vacio(s.deducible_excepcion_motivo);
}
function autorizar(db, id, motivo, usuario){
  const err = (m, status = 400) => Object.assign(new Error(m), { status });
  asegurar(db);
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id);
  if(!s) throw err('Siniestro no encontrado.', 404);
  if(!falta(s)) throw err('Esta unidad no tiene deducible por confirmar.');
  motivo = String(motivo || '').trim().slice(0, 300);
  if(motivo.length < 5) throw err('Escribe por qué se entrega sin el deducible pagado.');
  const quien = usuario ? usuario.nombre : 'Roberto';
  db.prepare(`UPDATE siniestros SET deducible_excepcion_motivo=?, deducible_excepcion_por=?, deducible_excepcion_en=datetime('now'), actualizado_en=datetime('now') WHERE id=?`).run(motivo, quien, s.id);
  require('./utils').registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id: s.id, accion:'deducible_excepcion', campo:'deducible_excepcion_motivo', valor_nuevo: motivo, usuario });
  return db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id);
}
module.exports = { TEXTO, asegurar, falta, autorizar };
