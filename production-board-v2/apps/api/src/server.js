import {createApp} from './app.js';
import {cargarConfig} from './config.js';
// Arranque de la API. Registro de operación en stdout (una línea JSON por petición y por rechazo de seguridad, H-18).
// Si la base no tiene la versión de esquema de este código (H-29) o falta configuración, no se queda escuchando: deja una
// línea `arranque_fallido` con el motivo y termina con código 1.
let app;
try {
  const config = cargarConfig();
  // AUD-100: el planificador arranca con el despachador; apagado de fábrica, no corre hasta encenderlo en Configuración.
  // Fila 26 de la hoja de ruta: limpiezaConsultas borra cada minuto los cortes de lectura vencidos.
  // 269: retencionHistorial borra una vez al día las marcas de Historial que ya no le sirven a nadie (retencion-historial.js).
  // §13.17: las conexiones del pool se calientan al arrancar y se conservan (conexiones.js, calentarConexiones).
  app = await createApp(config, {dispatcher: true, planificador: true, refrescador: true, registro: true, calentarConexiones: true, limpiezaConsultas: true, retencionHistorial: true});
  await app.listen({host: config.apiHost, port: config.apiPort});
  console.log(`Innovatech API (${config.environment}): http://${config.apiHost}:${config.apiPort}`);
} catch (e) {
  console.error(JSON.stringify({momento: new Date().toISOString(), nivel: 'error', evento: 'arranque_fallido', mensaje: String(e?.message ?? e).slice(0, 600)}));
  await app?.close().catch(() => {});
  process.exit(1);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {await app.close(); process.exit(0);});
