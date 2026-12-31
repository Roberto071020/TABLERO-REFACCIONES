// ===================== Configuración por taller (2-dic-2026) =====================
// Roberto: "A partir del 8 de diciembre lo de Mapfre se va a Pits Boca que será el CDR embajador, creo que es
// momento de que ellos también utilicen SC CONTROL de manera independiente".
// Mismo código, otro servidor en Render (con su propio disco y su propia base de datos). Este módulo dice de qué
// taller es cada servidor, según la variable de entorno TALLER. Sin la variable (o con "servicio-cristian") todo
// queda EXACTAMENTE como estaba: nombre, logo, aseguradoras y usuarios de Servicio Cristian.
// Sin dependencias (no usa la base de datos) para que db.js y el arranque lo puedan leer primero.

const TALLERES = {
  'servicio-cristian': {
    clave: 'servicio-cristian',
    nombre: 'Servicio Cristian',
    app: 'SC Control',
    carpetaImg: null,        // usa public/img tal cual
    colorTema: '#c8102e',
    aseguradoras: null,      // null = la lista de siempre (ASEGURADORAS en public/app.js)
    personas: null,          // nombres tal cual
    ccGnp: 'cristian.hernandezortiz@gnp.com.mx, luis.ramirezalvarez@gnp.com.mx, roveytia@hotmail.com',
    rolesCargaMasiva: ['operativo','admin'],
    rolesArmadoExtra: [],
    rolesExentosEntrada: ['admin', 'jefe'],
    mensajes: null,          // escala de siempre: Vanessa, Dani, Ale (server/mensajesClientes.js)
    responsables: {},        // el usuario de cada rol, tal cual
    // 31-dic-2026. Roberto: "en SC no vamos a trabajar el sábado 2 y ya se les descontó en su pago de esta semana por lo que
    // empezamos a contabilizar a partir del próximo lunes". cierres = días que el taller cierra sin ser festivo oficial.
    cierres: { '2027-01-02': 'Taller cerrado' },
    conteoAsistenciaDesde: '2027-01-04',
    esSC: true
  },
  // 2-dic-2026. Roberto: "De GNP solo reciben los terceros" (en el sistema se registran como GNP).
  // "El horario es el mismo que aquí en Cristian". "Los insumos se seguirán manejando igual".
  // Correo automático descartado ("Ok entonces descartamos el correo"): sin GMAIL_USER, los correos quedan listos
  // para mandarse a mano desde admon_pitsboca@hotmail.com.
  'pits-boca': {
    clave: 'pits-boca',
    nombre: 'Pits Boca',
    app: 'Pits Boca',
    carpetaImg: 'pitsboca',  // public/img/pitsboca/ (logo del faro)
    colorTema: '#c8102e',
    aseguradoras: ['Mapfre', 'GNP'],
    // Quién hace en Pits Boca lo que en Servicio Cristian hace cada persona (archivo del 2-dic-2026): Carolina recibe,
    // toma fotos, da seguimiento a refacciones, reparte trabajos y revisa calidad; Melany atiende al cliente.
    usuarioEjemplo: 'cesar.caballero', // en la pantalla de entrada
    personas: { Beto:'Carolina', Daniela:'Carolina', Orlando:'Carolina', Vanessa:'Carolina', Dani:'Carolina', Alejandra:'Melany', Ale:'Melany' },
    // 3-dic-2026. Roberto: "El que cambiaría sería el mío ya que para Pits utilizo pitsboca@hotmail.com" (copias de
    // los seguimientos a GNP; los dos contactos de GNP se quedan igual).
    ccGnp: 'cristian.hernandezortiz@gnp.com.mx, luis.ramirezalvarez@gnp.com.mx, pitsboca@hotmail.com',
    // 3-dic-2026: Carolina sube el reporte de Inpart de Pits Boca ("Pits Boca tiene de momento su propio acceso a
    // Inpart de GNP"), como Daniela en Servicio Cristian. La recepción de piezas ya la puede hacer con su rol.
    rolesCargaMasiva: ['operativo','admin','jefe'],
    // 4-dic-2026. Roberto: "tú [Carolina] revisas los daños y tomas las fotos ... y Melany arma el expediente y me lo
    // manda para valuar". Melany (atencion_cliente) puede capturar, completar carpeta y enviar a Roberto.
    rolesArmadoExtra: ['atencion_cliente'],
    // 4-dic-2026: el inicio de Carolina con sus tres pantallas (revisar daños, patio y refacciones).
    pantallasJefe: { 'carolina.sanchez': ['revision', 'patio', 'refacciones'] },
    // 7-dic-2026. Roberto: "necesito que aquí todos registren su entrada menos yo".
    rolesExentosEntrada: ['admin'],
    // 28-dic-2026. Roberto: "los cambios se deben hacer en ambos". Aquí no hay Vanessa: los mensajes a clientes y las citas
    // por reprogramar le tocan a Melany desde el principio, a las 2 h y a las 4 h (a las 4 h también a Roberto).
    mensajes: { escala: { atencion_cliente:[0, 2, 4] }, quien: 'Melany' },
    // Pendientes automáticos que en Servicio Cristian son de Daniela, Orlando o Beto: aquí los lleva Carolina.
    responsables: { operativo:'carolina.sanchez', orlando:'carolina.sanchez', beto:'carolina.sanchez' },
    esSC: false
  }
};

function taller(){
  const clave = String(process.env.TALLER || 'servicio-cristian').trim().toLowerCase();
  return TALLERES[clave] || TALLERES['servicio-cristian'];
}

// Id de quien hace en este taller lo que en Servicio Cristian hace el usuario de ese rol (o null).
function idResponsable(db, rol){
  const email = (taller().responsables || {})[rol];
  const u = (email && db.prepare('SELECT id FROM usuarios WHERE email = ? AND activo = 1').get(email))
    || db.prepare('SELECT id FROM usuarios WHERE rol = ? AND activo = 1 ORDER BY id LIMIT 1').get(rol);
  return u ? u.id : null;
}

module.exports = new Proxy({}, { get: (_, k) => k === 'TALLERES' ? TALLERES : k === 'idResponsable' ? idResponsable : taller()[k] });
