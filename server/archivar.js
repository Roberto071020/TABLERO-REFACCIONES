// ===================== Archivar una unidad siempre con motivo (28-dic-2026) =====================
// Roberto (Tiida 4264110418243761: "no puedo quitar este siniestro de la base, Na no repara"): se había archivado sin
// decir por qué, quedó como "Abierto" y sin el botón "No reparar". Aprobó que al archivar se pida siempre el motivo:
//   no_reparar -> estatus "No reparar"; perdida_total -> "Pérdida total"; otro -> "Archivada" con el motivo escrito.
// También sirve para ponerle el motivo a las que ya estaban archivadas sin él.
const TIPOS = { no_reparar:'No reparar', perdida_total:'Pérdida total', otro:'Archivada' };
const ESTATUS_CON_MOTIVO = ['No reparar', 'Pérdida total', 'Archivada', 'Cerrado', 'Fusionado'];

function asegurar(db){
  if(!db.prepare(`SELECT 1 FROM pragma_table_info('siniestros') WHERE name='archivado_motivo'`).get()) db.exec('ALTER TABLE siniestros ADD COLUMN archivado_motivo TEXT');
}
const sinMotivo = s => !!s.archivado && !s.fecha_entrega_real && !ESTATUS_CON_MOTIVO.includes(s.estatus_general);

// Qué clase de motivo es, según el texto (columna MOTIVO del importador).
function tipoDeTexto(texto){
  const t = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if(/^no (se )?repar/.test(t)) return 'no_reparar';
  if(/^(perdida total|pt\b)/.test(t)) return 'perdida_total';
  return 'otro';
}
// Campos del siniestro que cambian al archivar con ese motivo.
function campos(tipo, motivo, quien, ahora = new Date()){
  const ts = ahora.toISOString().replace('T', ' ').slice(0, 19);
  const c = { archivado: 1, estatus_general: TIPOS[tipo], archivado_motivo: motivo };
  if(tipo === 'no_reparar') Object.assign(c, { no_reparar_motivo: motivo, no_reparar_en: ts, no_reparar_por: quien });
  return { campos: c, ts };
}

function archivar(db, id, { tipo, motivo }, usuario){
  const err = (m, status = 400) => Object.assign(new Error(m), { status });
  asegurar(db);
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id);
  if(!s) throw err('Siniestro no encontrado.', 404);
  if(!TIPOS[tipo]) throw err('Elige por qué se archiva: no se repara, pérdida total u otro motivo.');
  motivo = String(motivo || '').trim().slice(0, 300);
  if(motivo.length < 5) throw err('Escribe el motivo.');
  if(s.fecha_entrega_real) throw err('Esta unidad ya se entregó: se archiva sola.');
  if(s.archivado && !sinMotivo(s)) throw err('Esta unidad ya está archivada con su motivo.');
  if(s.estatus_general === 'Cerrado') throw err('Esta unidad ya está cerrada.');
  const { campos: c, ts } = campos(tipo, motivo, String((usuario && usuario.nombre) || '').split(' ')[0], new Date());
  // Si ya estaba archivada solo se le pone el motivo: conserva su fecha y NO se le cierran los pendientes que tenga abiertos
  // (por ejemplo, avisar al cliente de su pago de daños; ver motivoUnidadCerrada en tareasAuto.js).
  if(!s.archivado) c.archivado_en = ts;
  else if(c.no_reparar_en) c.no_reparar_en = s.archivado_en || ts;
  const k = Object.keys(c);
  db.prepare(`UPDATE siniestros SET ${k.map(x => x + '=?').join(', ')}, actualizado_en=datetime('now') WHERE id=?`).run(...k.map(x => c[x]), s.id);
  require('./utils').registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:s.id, accion:'archivado_con_motivo', campo: s.archivado ? 'archivado_motivo' : 'estatus_general',
    valor_anterior: s.estatus_general, valor_nuevo: `${TIPOS[tipo]} — ${motivo}`, usuario });
  return db.prepare('SELECT * FROM siniestros WHERE id = ?').get(s.id);
}
module.exports = { TIPOS, asegurar, sinMotivo, tipoDeTexto, campos, archivar };
