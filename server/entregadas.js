// 30-dic-2026. Beto pidió quitar de su lista la Compass 51077726001: se entregó el 3-dic, pero su etapa se quedó en
// "Programado" y le seguía saliendo (igual que el Beat 8005124 y la CR-V 0190471276A). Roberto: "Si arma el zip".
// Lo ya entregado no se trabaja: sale de las listas de producción aunque nadie haya puesto "Terminado".
// Excepción: si la unidad REGRESÓ después de entregada (garantía, reingreso), vuelve a salir.
const NO_ENTREGADA = `(COALESCE(fecha_entrega_real,'') = ''
    OR substr(COALESCE(reingreso_recibido_en, autosurtido_reingreso_en, ''),1,10) > substr(fecha_entrega_real,1,10))`;
module.exports = { NO_ENTREGADA };
