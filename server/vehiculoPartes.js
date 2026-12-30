// 30-dic-2026 (solicitud del equipo, aprobada por Roberto: "Si a todo"): el reporte de pendientes pide MARCA, TIPO, MODELO (año)
// y COLOR por separado, pero el tablero los guarda en un solo texto ("Nissan Versa 2015 Blanco", "SONIC ROJO 2015").
// Se separan aquí; lo que no se reconozca se deja en TIPO para no perder información.
const sinAcentos = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const MARCAS = { VW:'Volkswagen', 'MERCEDES BENZ':'Mercedes Benz', 'LAND ROVER':'Land Rover', 'ALFA ROMEO':'Alfa Romeo' };
for(const m of ['Acura','Audi','BMW','BYD','Buick','Cadillac','Changan','Chevrolet','Chirey','Chrysler','Cupra','Dodge','Fiat','Ford','GMC','GWM','Geely','Honda','Hyundai','Infiniti','JAC','Jaguar','Jeep','Jetour','Kia','Lincoln','MG','MINI','Mazda','Mercedes','Mitsubishi','Nissan','Omoda','Peugeot','Pontiac','Porsche','RAM','Renault','Seat','Subaru','Suzuki','Tesla','Toyota','Volkswagen','Volvo']) MARCAS[sinAcentos(m)] = m;
// Cuando solo escribieron el tipo, la marca se deduce de él (solo tipos de una marca).
const POR_TIPO = {
  Nissan:['VERSA','V-DRIVE','VDRIVE','V DRIVE','MARCH','SENTRA','TSURU','TIIDA','KICKS','X-TRAIL','XTRAIL','X TRAIL','NP300','FRONTIER','ALTIMA','MAGNITE','URVAN','PLATINA'],
  Chevrolet:['AVEO','SONIC','SPARK','ONIX','BEAT','TRAX','TRACKER','EQUINOX','CRUZE','CHEVY','TORNADO','CAPTIVA','GROOVE','CAVALIER','OPTRA','SILVERADO','ASTRA','MATIZ'],
  Volkswagen:['JETTA','VENTO','GOL','POLO','VIRTUS','TAOS','TIGUAN','SAVEIRO','BEETLE','BORA','PASSAT','CLASICO','CLASSICO','T-CROSS','TERA','AMAROK'],
  Ford:['FIGO','FIESTA','FOCUS','FUSION','ESCAPE','EXPLORER','ECOSPORT','MAVERICK','MUSTANG','F150','F-150','RANGER','BRONCO','EDGE','LOBO'],
  Toyota:['COROLLA','CAMRY','YARIS','AVANZA','HILUX','HIGHLANDER','RAV4','TACOMA','RAIZE','PRIUS','SIENNA','HIACE'],
  Honda:['CIVIC','ACCORD','CITY','CR-V','CRV','HR-V','HRV','BR-V','BRV','PILOT','ODYSSEY','FIT'],
  Kia:['RIO','FORTE','SPORTAGE','SELTOS','SORENTO','SOUL','SONET','K3'], Renault:['DUSTER','KWID','KOLEOS','LOGAN','SANDERO','STEPWAY','OROCH','KARDIAN'],
  Hyundai:['ACCENT','CRETA','ELANTRA','TUCSON','GRAND I10','I10','VERNA'], Dodge:['ATTITUDE','CHALLENGER','CHARGER','JOURNEY','DURANGO'],
  Jeep:['COMPASS','PATRIOT','RENEGADE','WRANGLER','CHEROKEE','GRAND CHEROKEE'], Fiat:['PALIO','PULSE','MOBI','ARGO','UNO'], Audi:['A1','A3','A4','A5','Q2','Q3','Q5','Q7'],
  Seat:['IBIZA','LEON','ARONA','ATECA','TOLEDO'], Suzuki:['SWIFT','IGNIS','ERTIGA','VITARA','GRAND VITARA','CIAZ','BALENO'], Mitsubishi:['MIRAGE','OUTLANDER','L200','XPANDER','LANCER'], Mazda:['CX-3','CX-5','CX-30','CX-9','MX-5'] };
const COLORES = ['BLANCO','BLANCA','NEGRO','NEGRA','GRIS','PLATA','ROJO','ROJA','AZUL','VERDE','ARENA','CREMA','CAFE','VINO','NARANJA','AMARILLO','AMARILLA','DORADO','BEIGE','PLOMO','MORADO','BRONCE','BCO','BCA','TITANIO','CHAMPAGNE'];
const esColor = p => { const t = sinAcentos(p).replace(/[()]/g, ''); return t !== '' && t.split(/[\/-]/).every(x => COLORES.includes(x)); };

function partes(vehiculo, anio){
  let palabras = String(vehiculo || '').trim().split(/\s+/).filter(Boolean);
  let modelo = (String(anio || '').match(/^(19|20)\d\d(?=\D|$)/) || [''])[0];
  const color = [], tipo = []; let taxi = false;
  for(const p of palabras){
    if(/^(19|20)\d\d$/.test(p)){ modelo = modelo || p; continue; }
    if(/^\(?taxi\)?$/i.test(p)){ taxi = true; continue; }
    if(esColor(p)){ color.push(p); continue; }
    tipo.push(p);
  }
  let marca = '';
  const dos = sinAcentos(tipo.slice(0, 2).join(' ')), una = sinAcentos(tipo[0]);
  if(MARCAS[dos] && tipo.length > 1){ marca = MARCAS[dos]; tipo.splice(0, 2); }
  else if(MARCAS[una] && tipo.length > 1){ marca = MARCAS[una]; tipo.splice(0, 1); }
  else { const t = sinAcentos(tipo.join(' '));
    for(const [m, lista] of Object.entries(POR_TIPO)) if(lista.some(x => t === x || t.startsWith(x + ' '))){ marca = m; break; } }
  return { marca, tipo: tipo.join(' ') + (taxi ? ' (taxi)' : ''), modelo, color: color.join(' ') };
}
module.exports = { partes };
