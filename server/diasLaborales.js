// ===================== Días y horario laborales (28-dic-2026) =====================
// Roberto: "ajustar para que el sistema identifique los días que son festivos oficiales así como el horario del sábado
// para que no lleguen reportes fuera el horario ni se cuenten como inasistencia, ejemplo el 25 de diciembre me llegó todo
// normal como día hábil y el sábado me llega el reporte de las 3 pero cerramos a las 2 pm".
// Es el ÚNICO lugar con el horario y los festivos: avisos al celular, reportes, asistencia, agendas y plazos lo usan.
// Festivos = descanso obligatorio del artículo 74 de la Ley Federal del Trabajo. Las fechas se calculan solas cada año.
// Veracruz = UTC-6 todo el año.

const HORARIO = { 1:[9,19], 2:[9,19], 3:[9,19], 4:[9,19], 5:[9,19], 6:[9,14] }; // 0 = domingo: cerrado
const dia = fecha => new Date(String(fecha).slice(0, 10) + 'T12:00:00Z').getUTCDay();

// n-ésimo lunes del mes (mes 1-12).
function lunes(anio, mes, n){
  const primero = new Date(Date.UTC(anio, mes - 1, 1)).getUTCDay();
  const d = 1 + ((8 - primero) % 7) + (n - 1) * 7;
  return `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const cache = {};
function festivosDe(anio){
  if(cache[anio]) return cache[anio];
  const f = {
    [`${anio}-01-01`]: 'Año Nuevo',
    [lunes(anio, 2, 1)]: 'Día de la Constitución',
    [lunes(anio, 3, 3)]: 'Natalicio de Benito Juárez',
    [`${anio}-05-01`]: 'Día del Trabajo',
    [`${anio}-09-16`]: 'Día de la Independencia',
    [lunes(anio, 11, 3)]: 'Día de la Revolución',
    [`${anio}-12-25`]: 'Navidad',
  };
  if(anio >= 2024 && (anio - 2024) % 6 === 0) f[`${anio}-10-01`] = 'Cambio de Gobierno Federal';
  return (cache[anio] = f);
}
// 31-dic-2026: día que cierra solo este taller sin ser festivo oficial (server/taller.js, "cierres"). Se trata igual que un festivo.
function cierre(fecha){ return (require('./taller').cierres || {})[String(fecha || '').slice(0, 10)] || null; }
// Nombre del festivo (o del cierre del taller) o null.
function festivo(fecha){ const f = String(fecha || '').slice(0, 10); return festivosDe(Number(f.slice(0, 4)))[f] || cierre(f); }
const porQueCerrado = fecha => cierre(fecha) ? 'Ese día el taller está cerrado' : `Ese día es festivo oficial (${festivo(fecha)})`;
// Horario del taller ese día ([abre, cierra]) o null si está cerrado.
function horarioDe(fecha){ return festivo(fecha) ? null : (HORARIO[dia(fecha)] || null); }
const esLaboral = fecha => !!horarioDe(fecha);

function ahoraMX(ahora = new Date()){
  const mx = new Date(new Date(ahora).getTime() - 6 * 3600000);
  return { fecha: mx.toISOString().slice(0, 10), min: mx.getUTCHours() * 60 + mx.getUTCMinutes() };
}
function enHorario(ahora = new Date()){
  const t = ahoraMX(ahora), h = horarioDe(t.fecha);
  return !!h && t.min >= h[0] * 60 && t.min < h[1] * 60;
}
// Por qué hoy no se manda el reporte (texto) o null si sí se manda. El corte además no se manda ya cerrado el taller.
function motivoSinReporte(tipo, ahora = new Date()){
  const t = ahoraMX(ahora), f = festivo(t.fecha), h = horarioDe(t.fecha);
  if(cierre(t.fecha)) return 'Hoy el taller está cerrado.';
  if(f) return `Hoy es día festivo oficial (${f}): el taller no trabaja.`;
  if(!h) return 'Hoy es domingo: el taller está cerrado.';
  if(tipo === 'corte' && t.min >= h[1] * 60) return `El taller ya cerró (hoy cierra a las ${h[1] > 12 ? h[1] - 12 : h[1]} pm).`;
  return null;
}

module.exports = { cierre, porQueCerrado, HORARIO, festivosDe, festivo, horarioDe, esLaboral, enHorario, motivoSinReporte, ahoraMX, esSabado: f => dia(f) === 6 };
