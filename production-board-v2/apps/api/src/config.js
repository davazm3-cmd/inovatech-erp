// Configuración del servidor según el entorno: APP_ENV=desarrollo | produccion (obligatorio, sin valor por omisión).
//  · desarrollo: todo en 127.0.0.1, puertos ERP_* acotados, base innovatech_erp_local(_test_<caso>), cuentas locales de
//    ejemplo conocidas (no son secretos: solo abren la pila local) y OIDC del Keycloak local por http.
//  · produccion: todo viene de variables de entorno, sin valores por omisión para credenciales; origen y OIDC por https;
//    nunca se consume DATABASE_URL. La tabla de variables está en .env.example y en docs/ERP-LOCAL-MAC.md.
// Laboratorio de la semilla de desarrollo (y de las pruebas que la usan). La configuración no trae laboratorio: la API lo
// lee de laboratory_context (src/laboratorio.js), en desarrollo y en producción.
import {configAlmacenamientoArchivos} from './dominio/almacenamiento-archivos.js';
export const LAB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
// Almacén principal de la semilla de desarrollo (inventario de ejemplo). En una instalación real el predeterminado es el
// que la base marca is_default (src/almacen.js).
export const DEFAULT_WAREHOUSE_ID = 'a1a1a1a1-0000-4000-8000-000000000001';
// Zona horaria operativa del laboratorio (IANA) para la fecha de elegibilidad de lotes. CONFIRMADA por el responsable del
// laboratorio: America/Mexico_City (LAB_TIMEZONE la cambia). Es configuración del servidor; nunca se toma del navegador, del
// sistema operativo ni de la sesión de PostgreSQL; sin zona válida el servidor no arranca (assertLaboratoryTimezone).
export const LAB_TIMEZONE = 'America/Mexico_City';
export const ENTORNOS = Object.freeze(['desarrollo', 'produccion']);
export const ERP_DEFAULTS = Object.freeze({web: 3020, api: 3120, db: 55441, oidc: 58091, database: 'innovatech_erp_local'});
const ERP_DATABASE = /^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/;
// Sin compilación JIT en las conexiones de la aplicación (PRU-11, auditoría técnica del 2026-10-06): las lecturas con muchas
// subconsultas por fila tienen un costo estimado alto y PostgreSQL las compilaba en cada petición, sin reutilizar nada entre
// peticiones (hasta 0,7 s por consulta). Es un ajuste de la sesión (jit es de usuario): no toca la configuración del servidor.
const SIN_JIT = '-c jit=off';
// Límites de conexión de la API (A3, auditoría a6d120d). Una transacción abierta que deja de mandar sentencias se corta a
// los 30 s (idle_in_transaction_session_timeout) y ninguna dura más de 60 s en total (transaction_timeout, desde
// PostgreSQL 17; lo fija conexiones.js al conectar, solo si el servidor lo admite). Medido el 2026-11-27: la transacción
// más larga del test:api duró 1,1 s y la de la prueba de volumen de 2000 órdenes 0,7 s; el mayor hueco inactivo dentro de
// una transacción fue de 63 ms. Falta medir el escalón de 26 000 órdenes (STRIDE, punto 13). Las sentencias siguen con su statement_timeout de 10 s. Los comandos de administración
// (migrar, instalar, semillas, auditoría) se conectan como dueño sin estos límites: ownerDb.
export const LIMITE_INACTIVA_EN_TRANSACCION = '30s';
export const LIMITE_TRANSACCION = '60s';
const OPCIONES_API = `${SIN_JIT} -c idle_in_transaction_session_timeout=${LIMITE_INACTIVA_EN_TRANSACCION}`;
const env = name => {const v = process.env[name]; return v === undefined || v === '' ? undefined : v;};
function puerto(name, fallback) {
  const raw = env(name);
  if (raw === undefined) return fallback;
  if (!/^[0-9]{4,5}$/.test(raw) || Number(raw) < 1024 || Number(raw) > 65535) throw new Error(`${name} inválido: puerto 1024-65535`);
  return Number(raw);
}
const requerida = name => {
  const v = env(name);
  if (v === undefined) throw new Error(`Falta la variable ${name} (APP_ENV=produccion no tiene valores por omisión).`);
  return v;
};
function httpsUrl(name) {
  const v = requerida(name);
  let url;
  try {url = new URL(v);} catch {throw new Error(`${name} no es una URL válida.`);}
  if (url.protocol !== 'https:') throw new Error(`${name} debe usar https en producción.`);
  return url;
}

// Tiempo de espera de cada petición al proveedor OIDC (H-17), de 1 a 60 s.
function segundos(name, fallback) {
  const raw = env(name);
  if (raw === undefined) return fallback;
  if (!/^[0-9]{1,2}$/.test(raw) || Number(raw) < 1 || Number(raw) > 60) throw new Error(`${name} inválido: de 1 a 60 segundos`);
  return Number(raw);
}

function desarrollo() {
  const web = puerto('ERP_WEB_PORT', ERP_DEFAULTS.web), api = puerto('ERP_API_PORT', ERP_DEFAULTS.api);
  const dbPort = puerto('ERP_DB_PORT', ERP_DEFAULTS.db), oidcPort = puerto('ERP_OIDC_PORT', ERP_DEFAULTS.oidc);
  const database = env('ERP_DB_NAME') || ERP_DEFAULTS.database;
  if (!ERP_DATABASE.test(database)) throw new Error('ERP_DB_NAME inválido: innovatech_erp_local o innovatech_erp_local_test_<caso>');
  if (new Set([web, api, dbPort, oidcPort]).size !== 4) throw new Error('Puertos ERP_* repetidos');
  const origin = `http://127.0.0.1:${web}`;
  return Object.freeze({
    environment: 'desarrollo', apiHost: '127.0.0.1', apiPort: api, webPort: web,
    labId: null, laboratoryTimezone: env('LAB_TIMEZONE') || LAB_TIMEZONE, origin,
    issuer: `http://127.0.0.1:${oidcPort}/realms/innovatech-local`,
    clientId: 'innovatech-web', clientSecret: 'synthetic-local-client-secret',
    redirectUri: `${origin}/auth/callback`,
    oidcTimeoutSegundos: segundos('OIDC_TIMEOUT_SEGUNDOS', 5),
    db: {host: '127.0.0.1', port: dbPort, database, user: 'innovatech_api', password: 'innovatech_local_api', max: Number(process.env.ERP_DB_POOL_MAX || 20),
      connectionTimeoutMillis: 5000, statement_timeout: 10000, options: OPCIONES_API},
    owner: {user: 'innovatech_owner', password: 'innovatech_local_owner'},
  });
}

function produccion() {
  const origin = httpsUrl('APP_ORIGIN');
  if (origin.pathname !== '/' || origin.search || origin.hash) throw new Error('APP_ORIGIN es solo esquema, host y puerto (sin ruta).');
  const issuer = httpsUrl('OIDC_ISSUER');
  const ssl = env('DB_SSL') ?? 'require';
  if (!['require', 'disable'].includes(ssl)) throw new Error('DB_SSL inválido: require o disable');
  const dbCa = env('DB_SSL_CA');
  if (dbCa && ssl !== 'require') throw new Error('DB_SSL_CA exige DB_SSL=require');
  return Object.freeze({
    environment: 'produccion', apiHost: env('API_HOST') || '127.0.0.1', apiPort: puerto('API_PORT', ERP_DEFAULTS.api),
    labId: null, laboratoryTimezone: env('LAB_TIMEZONE') || LAB_TIMEZONE, origin: origin.origin,
    issuer: issuer.href.replace(/\/$/, ''),
    clientId: requerida('OIDC_CLIENT_ID'), clientSecret: requerida('OIDC_CLIENT_SECRET'),
    redirectUri: `${origin.origin}/auth/callback`,
    oidcTimeoutSegundos: segundos('OIDC_TIMEOUT_SEGUNDOS', 5),
    db: {host: requerida('DB_HOST'), port: Number(env('DB_PORT') || 5432), database: requerida('DB_NAME'),
      user: 'innovatech_api', password: requerida('DB_PASSWORD'), max: Number(env('DB_POOL_MAX') || 20),
      connectionTimeoutMillis: 5000, statement_timeout: 10000, options: OPCIONES_API,
      ...(ssl === 'require' ? {ssl: {rejectUnauthorized: true, ...(dbCa ? {ca: dbCa} : {})}} : {})},
    // Credenciales del dueño: solo para los comandos de administración (migrar, instalar, auditar). La API no las usa.
    // Los nombres de los roles son fijos: los GRANT de las migraciones y la identidad de la base los nombran.
    owner: {user: 'innovatech_owner', password: env('DB_OWNER_PASSWORD') ?? null},
  });
}

// Atraso máximo de los resúmenes compartidos (P7 frescura; decisión de David 2026-10-17, provisional hasta que el
// laboratorio la confirme, PRO-36): panel principal 60 s, reportes de gestión 900 s. ERP_FRESCURA_PANEL_S y
// ERP_FRESCURA_REPORTES_S los cambian, de 1 a 3600 s.
// Listas de Órdenes, Tablero de producción, Consumo UP y Diferencias (LIS-30, David 2026-11-20): hasta 30 s, como tope;
// ERP_FRESCURA_LISTAS_S lo baja, de 1 a 30 s: la configuración no puede rebasar el tope de LIS-30 (David, 2026-11-26).
// 0 = lectura de lista siempre exacta, solo fuera de producción (David, 2026-11-26): el arnés de pruebas arranca así la API
// porque sus suites siembran datos sin pasar por ella; con APP_ENV=produccion, 0 no arranca.
function frescura(entorno) {
  const valor = (name, fallback, maximo = 3600, minimo = 1) => {
    const raw = env(name);
    if (raw === undefined) return fallback * 1000;
    if (!/^[0-9]{1,4}$/.test(raw) || Number(raw) < minimo || Number(raw) > maximo) throw new Error(`${name} inválido: de ${minimo} a ${maximo} segundos`);
    return Number(raw) * 1000;
  };
  return Object.freeze({panelMs: valor('ERP_FRESCURA_PANEL_S', 60), reportesMs: valor('ERP_FRESCURA_REPORTES_S', 900),
    listasMs: valor('ERP_FRESCURA_LISTAS_S', 30, 30, entorno === 'produccion' ? 1 : 0)});
}

// Alta clásica (POST /api/v1/orders, sin la Captura; David, 2026-11-23): solo para pruebas. En desarrollo siempre está
// abierta; fuera de desarrollo solo donde ERP_ALTA_CLASICA=pruebas (Railway «rendimiento», herramientas de volumen). En
// «production» no se declara: el alta responde 403 y las órdenes se registran desde la Captura.
function altaClasicaPruebas() {
  const raw = env('ERP_ALTA_CLASICA');
  if (raw === undefined) return false;
  if (raw !== 'pruebas') throw new Error('ERP_ALTA_CLASICA inválido: solo «pruebas» (o sin declarar)');
  return true;
}

// Hilo del tablero de Producción (LIS-30, sprint 8): el cálculo del tablero corre fuera del hilo de la API. Encendido por
// omisión; ERP_TABLERO_HILO=0 lo apaga sin desplegar otra versión (vuelta atrás y comparación), como PRODUCCION_CORTE_BLOQUES.
function tablero() {
  const raw = env('ERP_TABLERO_HILO');
  if (raw !== undefined && raw !== '0' && raw !== '1') throw new Error('ERP_TABLERO_HILO inválido: 0 o 1');
  return Object.freeze({hilo: raw !== '0'});
}

export function cargarConfig() {
  if (Number(process.versions.node.split('.')[0]) !== 22) throw new Error('Usar Node 22 (.nvmrc).');
  const entorno = env('APP_ENV');
  if (!ENTORNOS.includes(entorno)) throw new Error('APP_ENV requerido: desarrollo o produccion.');
  for (const retirada of ['APP_MODE', 'APP_PROFILE', 'APP_H021_DATABASE']) {
    if (env(retirada)) throw new Error(`${retirada} ya no se usa: la configuración sale de APP_ENV y sus variables.`);
  }
  return Object.freeze({... (entorno === 'produccion' ? produccion() : desarrollo()),almacenamientoArchivos:configAlmacenamientoArchivos(process.env,{produccion:entorno==='produccion'}),frescura:frescura(entorno),tablero:tablero(),altaClasicaPruebas:altaClasicaPruebas()});
}

export function ownerDb(config) {
  if (!config.owner?.password) throw new Error('Falta DB_OWNER_PASSWORD: los comandos de administración se conectan como dueño de la base.');
  return {...config.db, user: config.owner.user, password: config.owner.password, options: SIN_JIT};
}
