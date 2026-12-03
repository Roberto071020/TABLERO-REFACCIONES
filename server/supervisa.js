// ===================== Supervisora del CDR (3-dic-2026) =====================
// Roberto: "necesito que Dani tenga acceso al panorama general del CDR igual que yo" y "ella sí debería poder
// modificar o resolver conflictos que encuentre aunque dependan de otra persona". Acordado con Roberto:
//   - Sigue con SU inicio de Daniela (y sus avisos de refacciones), más el botón "Panorama general del CDR".
//   - Para permisos cuenta como 'jefe': puede resolver lo de Beto, Alejandra, Orlando/Vanessa, calidad, detenidas y particulares.
//   - Siguen siendo SOLO de Roberto: valuar y registrar autorizaciones, complementos de más de $1,000, piezas no
//     autorizadas (reautorización), confirmar pagos, dar de baja/usuarios, carga de unidades, fusionar expedientes,
//     reglas y su inicio. Y ella sigue registrando su entrada.
// En la base su rol sigue siendo 'operativo' (así le siguen llegando sus avisos); la marca es usuarios.supervisa = 1.
// Solo aplica en Servicio Cristian (en Pits Boca no hay nadie marcado).
function asegurarColumnas(db){
  const cols = db.prepare('PRAGMA table_info(usuarios)').all().map(c => c.name);
  if(!cols.includes('supervisa')) db.exec('ALTER TABLE usuarios ADD COLUMN supervisa INTEGER NOT NULL DEFAULT 0');
}
// Se marca a Daniela una sola vez (queda anotado en configuracion; si después se le quita a mano, no se vuelve a poner).
// Va después de crear los usuarios (server/index.js, tras el seed).
function marcarDaniela(db){
  if(!require('./taller').esSC) return;
  if(db.prepare(`SELECT 1 FROM configuracion WHERE clave = 'supervisa_daniela_3dic'`).get()) return;
  const n = db.prepare(`UPDATE usuarios SET supervisa = 1 WHERE email = 'daniela@serviciocristian.mx' AND rol = 'operativo'`).run().changes;
  if(n) db.prepare(`INSERT INTO configuracion (clave, valor) VALUES ('supervisa_daniela_3dic', '1')`).run();
}
// Sesión: para permisos la supervisora entra como 'jefe' y conserva su rol real en rol_base.
function aplicarASesion(s, u){
  if(!s || !u) return s;
  if(u.supervisa && u.rol === 'operativo'){ s.rol = 'jefe'; s.rol_base = 'operativo'; s.supervisa = 1; }
  else if(s.supervisa){ s.rol = u.rol; delete s.rol_base; delete s.supervisa; }
  return s;
}
module.exports = { asegurarColumnas, marcarDaniela, aplicarASesion };
