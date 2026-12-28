// ===================== Marca del taller en las pantallas (2-dic-2026) =====================
// Roberto: "que ellos [Pits Boca] también utilicen SC CONTROL de manera independiente" y, sobre cómo se ve en su
// teléfono, eligió dos íconos (uno por taller) con su logo y su nombre.
// Solo se usa en un servidor que NO es el de Servicio Cristian (ver server/taller.js). Sirve las mismas pantallas
// cambiando al vuelo: nombre del taller, logo e íconos, lista de aseguradoras y los nombres de las personas que en
// Servicio Cristian hacen cada función (en Pits Boca, Carolina hace lo de Beto/Daniela/Orlando y Melany lo de Alejandra).
// En el servidor de Servicio Cristian este archivo no se carga y nada cambia.
const fs = require('fs');
const path = require('path');
const taller = require('./taller');

const PUBLIC = path.join(__dirname, '..', 'public');
const ARCHIVOS_TEXTO = {
  '/index.html': 'text/html; charset=utf-8',
  '/app.js': 'application/javascript; charset=utf-8',
  '/fotos.js': 'application/javascript; charset=utf-8',
  '/sw.js': 'application/javascript; charset=utf-8',
  '/manifest.webmanifest': 'application/manifest+json; charset=utf-8',
  '/reporte-dia.html': 'text/html; charset=utf-8',
  '/actualizar-unidades.html': 'text/html; charset=utf-8'
};

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Cambia nombres a la vista (palabras completas, con mayúscula inicial): no toca roles ni rutas ('beto', '/panorama-beto')
// ni nombres de funciones (viewInicioBeto), porque ahí no hay separación de palabra.
function cambiarPersonas(texto){
  for(const [de, a] of Object.entries(taller.personas || {})){
    texto = texto.replace(new RegExp('(?<![\\p{L}\\p{N}_])' + escRe(de) + '(?![\\p{L}\\p{N}_])', 'gu'), a);
  }
  return texto;
}

function transformar(ruta, texto){
  texto = texto.split('Servicio Cristian').join(taller.nombre).split('SC Control').join(taller.app);
  if(ruta === '/app.js' && taller.usuarioEjemplo) texto = texto.split('ej. marco.cobos').join('ej. ' + taller.usuarioEjemplo);
  if(ruta === '/app.js'){
    // 3-dic-2026: copia de seguimientos GNP con el correo de Roberto de este taller, y quién ve "Carga masiva".
    texto = texto.split('roveytia@hotmail.com').join((/[^,\s]+@hotmail\.com/.exec(taller.ccGnp) || ['roveytia@hotmail.com'])[0]);
    texto = texto.replace("{k:'carga', label:'Carga masiva', roles:['operativo','admin']}", "{k:'carga', label:'Carga masiva', roles:" + JSON.stringify(taller.rolesCargaMasiva).replace(/"/g, "'") + "}");
  }
  if(ruta === '/app.js' && taller.pantallasJefe) texto = texto.replace('const PANTALLAS_JEFE = null;', 'const PANTALLAS_JEFE = ' + JSON.stringify(taller.pantallasJefe) + ';');
  if(ruta === '/app.js' && taller.aseguradoras){
    texto = texto.replace(/^const ASEGURADORAS = \[[^\]]*\];/m, 'const ASEGURADORAS = ' + JSON.stringify(taller.aseguradoras) + ';');
  }
  // 28-dic-2026: quién es responsable de los mensajes a clientes en este taller.
  if(ruta === '/app.js' && taller.mensajes) texto = texto.split('Vane es la responsable;').join(taller.mensajes.quien + ' es la responsable;')
    .split('les llega un aviso a Vane, Ale y Dani;').join('le llega un aviso a ' + taller.mensajes.quien + ';');
  if(ruta === '/app.js' || ruta === '/fotos.js' || ruta === '/reporte-dia.html') texto = cambiarPersonas(texto);
  return texto;
}

// Se arma una sola vez por despliegue (los archivos no cambian mientras corre el servidor).
const CACHE = {};
function contenido(ruta){
  if(!(ruta in CACHE)) CACHE[ruta] = transformar(ruta, fs.readFileSync(path.join(PUBLIC, ruta), 'utf8'));
  return CACHE[ruta];
}

function enviar(res, ruta){
  res.setHeader('Content-Type', ARCHIVOS_TEXTO[ruta]);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(contenido(ruta));
}

function middleware(){
  return (req, res, next) => {
    if(req.method !== 'GET' && req.method !== 'HEAD') return next();
    const ruta = req.path === '/' ? '/index.html' : req.path;
    if(ARCHIVOS_TEXTO[ruta]) return enviar(res, ruta);
    // Imágenes propias del taller (logo e íconos): public/img/<carpeta>/ en lugar de public/img/.
    const m = /^\/img\/([\w.-]+\.png)$/.exec(req.path);
    if(m && taller.carpetaImg){
      const archivo = path.join(PUBLIC, 'img', taller.carpetaImg, m[1]);
      if(fs.existsSync(archivo)) return res.sendFile(archivo);
    }
    next();
  };
}

// Las respuestas de /api también traen nombres (reportes de las 8 y de las 3, avisos, motivos de "detenida"...).
function nombresEnApi(){
  return (req, res, next) => {
    const json = res.json.bind(res);
    res.json = cuerpo => {
      try{ return json(JSON.parse(cambiarPersonas(JSON.stringify(cuerpo)))); }catch(e){ return json(cuerpo); }
    };
    next();
  };
}

module.exports = { middleware, nombresEnApi, enviarIndex: res => enviar(res, '/index.html'), transformar, cambiarPersonas };
