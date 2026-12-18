// ===================== Pendientes atrasados en los reportes (18-dic-2026) =====================
// Roberto: "empecemos a evidenciar los pendientes en los reportes con los días que tiene de retraso cada uno de ellos".
// Acordado con él:
//   - Sale en el arranque de la mañana y en el corte de la tarde, agrupado por persona, el más atrasado primero.
//   - Solo cuenta lo que tiene responsable y fecha límite (los avisos automáticos sin dueño no salen).
//   - Arriba, un total por persona ("Orlando 3 · Ale 1 · Dani 0"); Roberto también sale.
//   - Si alguien mueve la fecha límite, el retraso se sigue contando desde la fecha ORIGINAL (no se "limpia" moviéndola).
//     Excepción: los "Seguimiento con <aseguradora>" se actualizan y pasan al siguiente día hábil por diseño (10-dic),
//     así que en esos cuenta su fecha vigente.

const ZONA = 'America/Mexico_City';
const MAX_POR_PERSONA = 5;

function fechaMexico(f = new Date()){
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year:'numeric', month:'2-digit', day:'2-digit' }).format(f);
}

// Guarda la primera fecha límite de cada pendiente. Se hace con triggers para que no dependa de qué pantalla
// o ruta cambie la fecha (pantalla, Claude, cierres automáticos).
function asegurar(db){
  const cols = db.prepare('PRAGMA table_info(tareas)').all().map(c => c.name);
  if(!cols.includes('fecha_limite_original')){
    db.exec('ALTER TABLE tareas ADD COLUMN fecha_limite_original TEXT');
    // Los que ya existen: su fecha actual es la mejor referencia que hay.
    db.exec(`UPDATE tareas SET fecha_limite_original = fecha_limite WHERE fecha_limite IS NOT NULL AND fecha_limite != ''`);
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS tareas_fecha_original_ins AFTER INSERT ON tareas
    WHEN NEW.fecha_limite IS NOT NULL AND NEW.fecha_limite != '' AND NEW.fecha_limite_original IS NULL
    BEGIN UPDATE tareas SET fecha_limite_original = NEW.fecha_limite WHERE id = NEW.id; END;`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS tareas_fecha_original_upd AFTER UPDATE OF fecha_limite ON tareas
    WHEN NEW.fecha_limite_original IS NULL AND NEW.fecha_limite IS NOT NULL AND NEW.fecha_limite != ''
    BEGIN UPDATE tareas SET fecha_limite_original = COALESCE(NULLIF(OLD.fecha_limite, ''), NEW.fecha_limite) WHERE id = NEW.id; END;`);
}

function dias(desde, hasta){
  return Math.round((Date.parse(hasta + 'T00:00:00Z') - Date.parse(desde + 'T00:00:00Z')) / 86400000);
}

function corto(s){ return String(s || '').split(' ').slice(0, 2).join(' '); }
function primerNombre(n){ return String(n || '').trim().split(/\s+/)[0] || 'Sin nombre'; }

function calcularPendientesAtrasados(db, ahora = new Date()){
  asegurar(db);
  const hoy = fechaMexico(ahora);
  const filas = db.prepare(`
    SELECT t.id, t.descripcion, t.fecha_limite, t.fecha_limite_original, t.responsable_id,
           u.nombre responsable, s.numero, s.vehiculo
    FROM tareas t
    JOIN usuarios u ON u.id = t.responsable_id
    JOIN siniestros s ON s.id = t.siniestro_id
    WHERE t.estado IN ('pendiente','en_proceso')
      AND t.fecha_limite IS NOT NULL AND t.fecha_limite != ''`).all();

  const atrasados = [];
  for(const t of filas){
    const seguimiento = /^\s*seguimiento con/i.test(t.descripcion || '');
    const base = seguimiento ? t.fecha_limite : (t.fecha_limite_original || t.fecha_limite);
    const base10 = String(base).slice(0, 10);
    if(base10 >= hoy) continue;
    atrasados.push({ ...t, base: base10, dias: dias(base10, hoy) });
  }

  // Quién sale en el total: los que tienen atrasados y los que han recibido pendientes en los últimos 30 días
  // (así quien está al día también sale con 0).
  const activos = db.prepare(`
    SELECT DISTINCT u.id, u.nombre FROM tareas t JOIN usuarios u ON u.id = t.responsable_id
    WHERE u.activo = 1 AND t.creado_en >= datetime('now', '-30 days')`).all();
  const personas = new Map();
  for(const u of activos) personas.set(u.id, { id: u.id, nombre: primerNombre(u.nombre), pendientes: [] });
  for(const a of atrasados){
    if(!personas.has(a.responsable_id)) personas.set(a.responsable_id, { id: a.responsable_id, nombre: primerNombre(a.responsable), pendientes: [] });
    personas.get(a.responsable_id).pendientes.push(a);
  }
  const lista = [...personas.values()];
  for(const p of lista) p.pendientes.sort((a, b) => b.dias - a.dias);
  lista.sort((a, b) => b.pendientes.length - a.pendientes.length || (b.pendientes[0]?.dias || 0) - (a.pendientes[0]?.dias || 0) || a.nombre.localeCompare(b.nombre));
  return { fecha: hoy, total: atrasados.length, personas: lista };
}

function resumen(desc){
  const d = String(desc || '').replace(/\s+/g, ' ').trim();
  return d.length > 70 ? d.slice(0, 67).trimEnd() + '…' : d;
}

// Bloque en formato WhatsApp para pegar dentro de los reportes.
function textoPendientesAtrasados(r){
  if(!r || !r.personas.length) return '';
  const totales = r.personas.map(p => `${p.nombre} ${p.pendientes.length}`).join(' · ');
  const b = [`*⏳ PENDIENTES ATRASADOS (${r.total})*`, totales];
  for(const p of r.personas){
    if(!p.pendientes.length) continue;
    const l = p.pendientes.slice(0, MAX_POR_PERSONA).map(t =>
      `• ${corto(t.vehiculo) || t.numero} ${t.numero}: ${resumen(t.descripcion)} – *${t.dias} día${t.dias === 1 ? '' : 's'}*`);
    if(p.pendientes.length > MAX_POR_PERSONA) l.push(`  …y ${p.pendientes.length - MAX_POR_PERSONA} más en el tablero`);
    b.push(`*${p.nombre}:*\n` + l.join('\n'));
  }
  return b.join('\n');
}

module.exports = { asegurar, calcularPendientesAtrasados, textoPendientesAtrasados };
