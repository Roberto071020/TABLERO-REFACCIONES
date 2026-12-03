const bcrypt = require('bcryptjs');
const db = require('./db');
const taller = require('./taller');

const TEMP_PASSWORD = 'ServicioCristian2026!';

// 2-dic-2026 (Roberto: "que ellos también utilicen SC CONTROL de manera independiente"). En un servidor que NO es el de
// Servicio Cristian (TALLER=pits-boca) no se crean los usuarios, proveedores ni el caso de prueba de Servicio Cristian:
// solo el equipo de ese taller. Igual que con el personal de patio, aquí solo va la contraseña cifrada; Roberto tiene
// la lista con las contraseñas iniciales. Carolina con rol 'jefe' porque ella hace recepción, fotos, refacciones,
// producción y calidad (archivo "Pits Boca – Información para SC Control" del 2-dic-2026).
const USUARIOS_PITS_BOCA = [
    ["Roberto", "roberto", "admin", null, "$2b$10$N7WE3XYBWF/p0zEQXkRKpuS1Ql6qYdETzcOLVz.qVG1QsOuDbGb3a"],
    ["Carolina Sánchez Reyes", "carolina.sanchez", "jefe", "Jefe de taller", "$2b$10$88LFNxlbrMIiANkJ6K2J8.DUOeHEyuhIKOWhkW5vCo.rc.AQdNCL."],
    ["Melany Silva Rueda", "melany.silva", "atencion_cliente", "Asesor de servicio", "$2b$10$rx.oRSIDa0kVuGkadRpMXeNBTxRxqNY0HkzCUuHNvZAvKNsbT7Esi"],
    ["Juan José Regueiro Testas", "juanjose.regueiro", "jefe", "Gerente general", "$2b$10$pD1XB/gsjpFhih1GZXK6bOOCbpRehuMK7rfI3ESEJgVXUmrENua6W"],
    ["César Luis Caballero Romero", "cesar.caballero", "tecnico", "Pintor", "$2b$10$eRoOZPdALkg6AA4qxN.BFejraHtcouKBa3ARhghI6QVxa6znWZIw2"],
    ["Tomás Ramírez Tlazalo", "tomas.ramirez", "tecnico", "Hojalatero", "$2b$10$qw5hicfK7Hn.Od6azeBGYuZt8ErObk5ikMv6BvHFlCvL2efA3qaTu"],
    // 3-dic-2026. Roberto: "Podríamos hacerlo desde el usuario de Noé ya ahí de momento le tendrían que prestar un teléfono".
    // Revisa físicamente las piezas que llegan (pantalla de Revisión de piezas, como Adrián en Servicio Cristian).
    ["Noé Alfonso Artiachi Moreno", "noe.artiachi", "tecnico", "Auxiliar de refacciones", "$2b$10$VGAko5dQUTlwEwjIUHnbIOyrcMNUsXHYWu9cI4qQ3OeRaLuFy78BK"]
];
function seedTallerNuevo(){
  if(taller.clave !== 'pits-boca') return;
  for(const [nombre, usuario, rol, puesto, hash] of USUARIOS_PITS_BOCA){
    // 3-dic-2026. Roberto aceptó que Juan José haga la revisión final de calidad antes de entregar ("si es así la
    // dejamos"): pasa de solo consulta a 'jefe'. El rol de esta lista manda para el equipo de Pits Boca.
    const ya = db.prepare('SELECT id, rol FROM usuarios WHERE email = ?').get(usuario);
    if(ya){ if(ya.rol !== rol){ db.prepare('UPDATE usuarios SET rol = ? WHERE id = ?').run(rol, ya.id); console.log(`Rol de ${nombre}: ${ya.rol} -> ${rol}.`); } continue; }
    db.prepare('INSERT INTO usuarios (nombre,email,password_hash,rol,puesto) VALUES (?,?,?,?,?)').run(nombre, usuario, hash, rol, puesto);
    console.log(`Usuario de ${nombre} creado (rol ${rol}).`);
  }
}

function seed(){
  if(!taller.esSC){ seedTallerNuevo(); return; }
  const count = db.prepare("SELECT COUNT(*) n FROM usuarios WHERE rol != 'tecnico'").get().n; // 9-nov-2026: el personal de patio se da de alta en db.js; no cuenta como "ya hay usuarios"
  if(count > 0){ console.log('Ya existen usuarios; se omite el seed de usuarios.'); }
  else {
    const hash = bcrypt.hashSync(TEMP_PASSWORD, 10);
    db.prepare(`INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES (?,?,?,?)`)
      .run('Daniela Sosa', 'daniela@serviciocristian.mx', hash, 'operativo');
    db.prepare(`INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES (?,?,?,?)`)
      .run('Administrador', 'admin@serviciocristian.mx', hash, 'admin');
    console.log('Usuarios creados. Contraseña temporal para ambos:', TEMP_PASSWORD);
    console.log('IMPORTANTE: cambiar la contraseña en el primer inicio de sesión (PATCH /api/auth/password).');
  }

  // Cuenta de Alejandra (módulo de atención y seguimiento a clientes) — idempotente,
  // se agrega aunque los usuarios de Daniela/admin ya existieran de una corrida anterior.
  const existeAlejandra = db.prepare("SELECT id FROM usuarios WHERE email = ?").get('alejandra@serviciocristian.mx');
  if(!existeAlejandra){
    const hashAlejandra = bcrypt.hashSync(TEMP_PASSWORD, 10);
    db.prepare(`INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES (?,?,?,?)`)
      .run('Alejandra', 'alejandra@serviciocristian.mx', hashAlejandra, 'atencion_cliente');
    console.log('Usuario de Alejandra creado (rol atencion_cliente). Contraseña temporal:', TEMP_PASSWORD);
  }

  // Documento Maestro / Fase A: cuentas de Orlando (revisión técnica), Vanessa (digitalización/expediente)
  // y Beto (producción). Angélica queda fuera por instrucción explícita de Roberto.
  const nuevosRoles = [
    ['Orlando', 'orlando@serviciocristian.mx', 'orlando'],
    ['Vanessa', 'vanessa@serviciocristian.mx', 'vanessa'],
    ['Beto', 'beto@serviciocristian.mx', 'beto']
  ];
  for(const [nombre, email, rol] of nuevosRoles){
    const existe = db.prepare('SELECT id FROM usuarios WHERE email = ?').get(email);
    if(!existe){
      const hash = bcrypt.hashSync(TEMP_PASSWORD, 10);
      db.prepare('INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES (?,?,?,?)').run(nombre, email, hash, rol);
      console.log(`Usuario de ${nombre} creado (rol ${rol}). Contraseña temporal:`, TEMP_PASSWORD);
    }
  }

  const provCount = db.prepare('SELECT COUNT(*) n FROM proveedores').get().n;
  if(provCount === 0){
    const provs = [
      ['DNA Collision','Juan Pérez','ventas@dnacollision.mx','55-1234-5678', '["GNP"]', ''],
      ['Vale Automotriz','María López','pedidos@valeautomotriz.mx','55-2233-4455', '["GNP"]', ''],
      ['Refaccionaria Central','Luis Gómez','contacto@refaccentral.mx','55-3344-5566', '["GNP"]', ''],
      ['AutoPartes del Bajío','Sofía Ramírez','ventas@autopartesbajio.mx','477-100-2020', '["Mapfre"]', 'Confirmar siempre por teléfono además de correo.'],
      ['Refacciones López','Pedro López','pedidos@refaccioneslopez.mx','55-4455-6677', '["Afirme"]', ''],
      ['Cristal y Espejos MX','Ana Torres','ventas@cristalyespejos.mx','55-5566-7788', '["Allianz","Mapfre"]', ''],
    ];
    const ins = db.prepare('INSERT INTO proveedores (razon_social,contacto,correo,telefono,aseguradoras,regla_especial) VALUES (?,?,?,?,?,?)');
    provs.forEach(p=>ins.run(...p));
    console.log('Proveedores de ejemplo creados.');
  }

  // Caso real de la prueba de Daniela (Reporte_Pruebas_Tablero_Refacciones), para repetir el criterio de aceptación.
  const existeCaso = db.prepare('SELECT id FROM siniestros WHERE numero = ?').get('4264105314000171');
  if(!existeCaso){
    const admin = db.prepare("SELECT id FROM usuarios WHERE email='admin@serviciocristian.mx'").get();
    const sIns = db.prepare(`INSERT INTO siniestros (numero,aseguradora,vehiculo,anio_modelo,placas,fecha_ingreso,ubicacion,responsable,estatus_general,completo,creado_por)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run('4264105314000171','Mapfre','Por confirmar','','Por confirmar', new Date().toISOString().slice(0,10), 'Piso', 'Daniela Sosa', 'Abierto', 0, admin ? admin.id : null);
    const siniestroId = sIns.lastInsertRowid;
    const proveedorEspejos = db.prepare("SELECT id FROM proveedores WHERE razon_social='Cristal y Espejos MX'").get();
    const pIns = db.prepare(`INSERT INTO pedidos (numero,siniestro_id,aseguradora,fecha_creacion,fecha_prevista,estatus_inpart,estatus_operativo,creado_por)
                              VALUES (?,?,?,?,?,?,?,?)`)
      .run('337196', siniestroId, 'Mapfre', new Date().toISOString().slice(0,10), new Date().toISOString().slice(0,10), 'Entregado', 'Con incidencia', admin ? admin.id : null);
    const pedidoId = pIns.lastInsertRowid;
    const zIns = db.prepare(`INSERT INTO piezas (pedido_id, proveedor_id, descripcion, tipo, cantidad, fecha_prometida, estatus)
                              VALUES (?,?,?,?,?,?,?)`)
      .run(pedidoId, proveedorEspejos ? proveedorEspejos.id : null, 'Espejo lateral derecho', 'Original', 1, new Date().toISOString().slice(0,10), 'Entregada por proveedor');
    const piezaId = zIns.lastInsertRowid;
    db.prepare(`INSERT INTO incidencias (pieza_id, tipo, descripcion, accion_solicitada, responsable, estado)
                VALUES (?,?,?,?,?,?)`)
      .run(piezaId, 'incorrecta', 'Espejo entregado no corresponde al pedido (color/modelo incorrecto).', 'cambio', 'Daniela Sosa', 'abierta');
    console.log('Caso real de prueba (siniestro 4264105314000171 / pedido 337196 / espejo incorrecto) sembrado para repetir la validación del reporte.');
  }
}

seed();
module.exports = { seed, TEMP_PASSWORD };
