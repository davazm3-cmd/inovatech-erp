// This increment is deliberately runnable only against the isolated synthetic local stack.
// No .env files or inherited DATABASE_URL / production credentials are consumed.
export const LAB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
// Almacén por defecto para reservas y surtido. Fijo por instalación; la migración 009 lo materializa.
export const DEFAULT_WAREHOUSE_ID = 'a1a1a1a1-0000-4000-8000-000000000001';
// Zona horaria operativa del laboratorio (IANA) para la fecha de elegibilidad de lotes.
// CONFIRMADA explícitamente por el usuario responsable del laboratorio: America/Mexico_City.
// Es configuración del servidor; nunca se toma del navegador, del sistema operativo ni de la
// sesión de PostgreSQL, y no tiene fallback: sin zona válida el servidor no arranca.
// Confirmar la zona no cambia la naturaleza del entorno, que sigue siendo sintético y local.
export const LAB_TIMEZONE = 'America/Mexico_City';
// Perfil `erp`: entorno local completo del tablero (todos los módulos), con proyecto Compose y volumen propios.
// Solo loopback. Los puertos y el nombre de la base pueden ajustarse por entorno (ver .env.example) dentro de
// rangos acotados; nunca se consume DATABASE_URL ni credenciales de un .env: las cuentas siguen siendo las sintéticas.
export const ERP_DEFAULTS = Object.freeze({web: 3020, api: 3120, db: 55441, oidc: 58091, database: 'innovatech_erp_local'});
const ERP_DATABASE = /^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/;
function erpPort(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^[0-9]{4,5}$/.test(raw) || Number(raw) < 1024 || Number(raw) > 65535) throw new Error(`${name} inválido: puerto 1024-65535`);
  return Number(raw);
}
function erpConfig() {
  const web = erpPort('ERP_WEB_PORT', ERP_DEFAULTS.web), api = erpPort('ERP_API_PORT', ERP_DEFAULTS.api);
  const dbPort = erpPort('ERP_DB_PORT', ERP_DEFAULTS.db), oidcPort = erpPort('ERP_OIDC_PORT', ERP_DEFAULTS.oidc);
  const database = process.env.ERP_DB_NAME || ERP_DEFAULTS.database;
  if (!ERP_DATABASE.test(database)) throw new Error('ERP_DB_NAME inválido: innovatech_erp_local o innovatech_erp_local_test_<caso>');
  if (new Set([web, api, dbPort, oidcPort]).size !== 4) throw new Error('Puertos del perfil erp repetidos');
  const origin = `http://127.0.0.1:${web}`;
  return Object.freeze({
    profile: 'erp', apiPort: api, webPort: web, allowLegacyCreation: false,
    environmentId: 'local-synthetic-v2', labId: LAB_ID, defaultWarehouseId: DEFAULT_WAREHOUSE_ID, laboratoryTimezone: LAB_TIMEZONE,
    synthetic: true, origin,
    issuer: `http://127.0.0.1:${oidcPort}/realms/innovatech-local`,
    clientId: 'innovatech-web', clientSecret: 'synthetic-local-client-secret',
    redirectUri: `${origin}/auth/callback`,
    db: {host: '127.0.0.1', port: dbPort, database, user: 'innovatech_api', password: 'innovatech_local_api', max: 10,
      connectionTimeoutMillis: 5000, statement_timeout: 10000},
  });
}
export function localConfig() {
  if (process.env.APP_MODE !== 'local-synthetic') throw new Error('APP_MODE=local-synthetic requerido. No habilitado para uso real.');
  if (Number(process.versions.node.split('.')[0]) !== 22) throw new Error('Usar Node 22 (.nvmrc).');
  if(process.env.APP_PROFILE && !['h021','h021-review','h022','erp'].includes(process.env.APP_PROFILE)) throw new Error('Perfil local no autorizado');
  if(process.env.APP_PROFILE==='erp') {
    if(process.env.APP_H021_DATABASE) throw new Error('Base de ensayo no autorizada');
    return erpConfig();
  }
  const h022=process.env.APP_PROFILE==='h022';
  const review=process.env.APP_PROFILE==='h021-review';
  const h021=process.env.APP_PROFILE==='h021'||review||h022;
  if(process.env.APP_H021_DATABASE && (!h021 || process.env.APP_H021_DATABASE!=='regression')) throw new Error('Base de ensayo no autorizada');
  const origin=h022?'http://127.0.0.1:3008':review?'http://127.0.0.1:3004':h021?'http://127.0.0.1:3002':'http://127.0.0.1:3000';
  return Object.freeze({
    profile:h022?'h022':review?'h021-review':h021?'h021':null,apiPort:h022?3106:review?3104:h021?3102:3100,
    // Compatibility creation is confined to the dedicated old-contract regression DB.
    allowLegacyCreation:h021 && process.env.APP_H021_DATABASE==='regression',
    environmentId: 'local-synthetic-v2', labId: LAB_ID, defaultWarehouseId: DEFAULT_WAREHOUSE_ID, laboratoryTimezone: LAB_TIMEZONE, synthetic: true, origin,
    issuer: `http://127.0.0.1:${h022?58087:review?58085:h021?58083:58081}/realms/innovatech-local`,
    clientId: 'innovatech-web', clientSecret: 'synthetic-local-client-secret',
    redirectUri: `${origin}/auth/callback`,
    db: {host: '127.0.0.1', port: h022?55439:review?55437:h021?55435:55433, database: h022?(process.env.APP_H021_DATABASE==='regression'?'innovatech_alta_local_v2_test_h022_regression':'innovatech_alta_local_v2_test_h022'):h021?(process.env.APP_H021_DATABASE==='regression'?'innovatech_alta_local_v2_test_h021_regression':'innovatech_alta_local_v2_test_h021'):'innovatech_alta_local_v2',
      user: 'innovatech_api', password: 'innovatech_local_api', max: 10,
      connectionTimeoutMillis: 5000, statement_timeout: 10000},
  });
}
export function ownerDb(config) {
  return {...config.db, user: 'innovatech_owner', password: 'innovatech_local_owner'};
}
