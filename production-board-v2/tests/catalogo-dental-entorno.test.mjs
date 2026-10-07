// H-23 (FUN-12), revisión de la etapa 3 del 2026-10-06 (R9 y R27): fuera de desarrollo una orden no se captura ni se
// corrige con el catálogo dental de prueba («dental-v1/*», shared/dental-catalog.mjs). Prueba pura, sin base: la guarda
// exigirCatalogoDentalPermitido con la configuración que arma el servidor (cargarConfig) para APP_ENV=produccion y para
// APP_ENV=desarrollo. Cambia process.env y lo restaura; no abre conexiones. Las rutas que la llaman (alta y corrección) se
// prueban sobre la base del arnés en apps/api/test-erp/catalogo-dental-rutas.test.js.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {cargarConfig} from '../apps/api/src/config.js';
import {exigirCatalogoDentalPermitido, catalogoDentalDePrueba} from '../apps/api/src/dental-contract.js';

const original = {...process.env};
afterEach(() => {for (const k of Object.keys(process.env)) if (!(k in original)) delete process.env[k]; Object.assign(process.env, original);});
// Solo las variables que lee cargarConfig; los valores de producción son de ejemplo (dominios .test, sin credenciales reales).
const VARIABLES = ['APP_ENV', 'APP_MODE', 'APP_PROFILE', 'APP_H021_DATABASE', 'APP_ORIGIN', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'DB_HOST',
  'DB_PORT', 'DB_NAME', 'DB_PASSWORD', 'DB_OWNER_PASSWORD', 'DB_SSL', 'API_HOST', 'API_PORT', 'LAB_TIMEZONE', 'ERP_DB_NAME', 'ERP_WEB_PORT',
  'ERP_API_PORT', 'ERP_DB_PORT', 'ERP_OIDC_PORT', 'OIDC_SEGUNDO_FACTOR', 'OIDC_AMR_SEGUNDO_FACTOR', 'OIDC_ACR_SEGUNDO_FACTOR', 'OIDC_TIMEOUT_SEGUNDOS'];
const entorno = vars => {for (const k of VARIABLES) delete process.env[k]; Object.assign(process.env, vars); return cargarConfig();};
const PRODUCCION = {APP_ENV: 'produccion', APP_ORIGIN: 'https://portal.ejemplo.test', OIDC_ISSUER: 'https://id.ejemplo.test/realms/lab',
  OIDC_CLIENT_ID: 'portal', OIDC_CLIENT_SECRET: 'valor-de-prueba', DB_HOST: 'db.ejemplo.test', DB_NAME: 'inovatech', DB_PASSWORD: 'valor-de-prueba'};

const trabajo = details_schema_version => ({details_schema_version});
const SIMPLE = trabajo('sin-detalles-v1');
const DENTALES = ['dental-v1/bridge', 'dental-v1/total', 'dental-v1/mixed'];
const rechazo = n => e => e.status === 422 && e.code === 'CATALOGO_DENTAL_DE_PRUEBA' && new RegExp(`el trabajo ${n} usa el catálogo dental de prueba`).test(e.message);

test('producción (APP_ENV=produccion): cada variante del catálogo dental de prueba se rechaza con 422 y nombra el trabajo', () => {
  const config = entorno(PRODUCCION);
  assert.equal(config.environment, 'produccion');
  for (const schema of DENTALES) {
    assert.throws(() => exigirCatalogoDentalPermitido(config, [trabajo(schema)]), rechazo(1), schema);
    assert.throws(() => exigirCatalogoDentalPermitido(config, [SIMPLE, SIMPLE, trabajo(schema)]), rechazo(3), `${schema} en la posición 3`);
  }
  // Sin datos dentales de prueba la orden sigue: trabajos sin detalles o ninguno.
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido(config, [SIMPLE, SIMPLE]));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido(config, []));
});

test('desarrollo (APP_ENV=desarrollo): el catálogo dental de prueba se admite', () => {
  const config = entorno({APP_ENV: 'desarrollo'});
  assert.equal(config.environment, 'desarrollo');
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido(config, DENTALES.map(trabajo)));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido(config, [SIMPLE, ...DENTALES.map(trabajo)]));
});

test('solo desarrollo lo abre: una configuración sin entorno o con otro valor también lo rechaza', () => {
  for (const config of [{}, {environment: undefined}, {environment: ''}, {environment: 'Desarrollo'}, {environment: 'pruebas'}]) {
    assert.throws(() => exigirCatalogoDentalPermitido(config, [trabajo('dental-v1/bridge')]), rechazo(1), JSON.stringify(config));
  }
});

test('qué cuenta como catálogo dental de prueba: solo las variantes dental-v1 conocidas', () => {
  for (const schema of DENTALES) assert.equal(catalogoDentalDePrueba(schema), true, schema);
  for (const schema of ['sin-detalles-v1', 'dental-v1/otra', 'dental-v2/bridge', 'dental-v1/bridge ', '', null, undefined]) {
    assert.equal(catalogoDentalDePrueba(schema), false, String(schema));
  }
});
