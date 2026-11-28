// ===================== PT evidente desde la revisión de Orlando (28-nov-2026) =====================
// Orlando (correo "CAMBIOS SC CONTROL", 27-nov): "cuando me aparezca una unidad para revisar... si la unidad es PT
// evidente, que me aparezca el tipo de revisión, ya que si es PT evidente acaba el proceso".
// Roberto (28-nov): "Siempre debo valuar, las únicas veces que no lo hago es cuando es de GNP, es evidente y se manda
// mediante CE (Control Expert); cuando es así solo se le mandan las fotos e inventario en el grupo de GNP y ellos la
// decretan mediante CE". Por eso:
//   - NO GNP: la revisión termina, se salta captura de Excel y carpeta y le llega a Roberto para valuar ("PT evidente").
//   - GNP: Orlando manda fotos e inventario al grupo de GNP; la unidad queda "esperando decreto de GNP (CE)".
//     Cuando GNP la decreta, se marca como pérdida total (importador, columna PERDIDA TOTAL).
function asegurarColumnas(db){
  for(const [col, tipo] of [['pt_evidente','INTEGER NOT NULL DEFAULT 0'], ['pt_evidente_en','TEXT'], ['pt_ce_enviado_en','TEXT']]){
    if(!db.prepare(`SELECT 1 FROM pragma_table_info('siniestros') WHERE name=?`).get(col)) db.exec(`ALTER TABLE siniestros ADD COLUMN ${col} ${tipo}`);
  }
}

const esGnp = s => /^gnp/i.test(String(s.aseguradora || '').trim());

function marcar(db, id, usuario, registrarAuditoria){
  const s = db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id);
  if(!s) throw new Error('Unidad no encontrada.');
  if(s.archivado) throw new Error('Esta unidad ya no está en proceso.');
  const hoy = new Date().toISOString().slice(0, 10);
  if(esGnp(s)){
    db.prepare(`UPDATE siniestros SET pt_evidente = 1, pt_evidente_en = datetime('now'), pt_ce_enviado_en = datetime('now'),
      estado_revision_tecnica = 'revision_terminada', revision_tecnica_terminada_en = COALESCE(revision_tecnica_terminada_en, datetime('now')),
      tipo_reparacion = 'CE', actualizado_en = datetime('now') WHERE id = ?`).run(id);
  } else {
    db.prepare(`UPDATE siniestros SET pt_evidente = 1, pt_evidente_en = datetime('now'),
      estado_revision_tecnica = 'revision_terminada', revision_tecnica_terminada_en = COALESCE(revision_tecnica_terminada_en, datetime('now')),
      excel_capturado = 1, excel_capturado_fecha = COALESCE(excel_capturado_fecha, ?), fotos_completas = 1, fotos_completas_fecha = COALESCE(fotos_completas_fecha, ?),
      enviado_propietario = 1, enviado_propietario_fecha = COALESCE(enviado_propietario_fecha, ?),
      estado_expediente = 'listo_para_valuacion', expediente_listo_fecha = COALESCE(expediente_listo_fecha, ?), actualizado_en = datetime('now') WHERE id = ?`)
      .run(hoy, hoy, hoy, hoy, id);
  }
  registrarAuditoria(db, { entidad_tipo:'siniestro', entidad_id:id, accion:'pt_evidente', campo:'pt_evidente', valor_anterior:'0',
    valor_nuevo: esGnp(s) ? 'PT evidente GNP: fotos e inventario al grupo de GNP (CE)' : 'PT evidente: pasa a Roberto para valuar', usuario });
  return { ...db.prepare('SELECT * FROM siniestros WHERE id = ?').get(id), ce: esGnp(s) };
}

module.exports = { asegurarColumnas, marcar, esGnp };
