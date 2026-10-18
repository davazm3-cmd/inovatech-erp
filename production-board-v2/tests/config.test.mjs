// Configuración por entorno (APP_ENV): desarrollo conserva la pila local; producción exige sus variables, https y no trae
// credenciales en el código. Pruebas puras: cambian process.env y lo restauran; no abren conexiones.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {cargarConfig, ownerDb, LAB_ID} from '../apps/api/src/config.js';
import {resolverLaboratorio} from '../apps/api/src/laboratorio.js';

const original = {...process.env};
afterEach(() => {for (const k of Object.keys(process.env)) if (!(k in original)) delete process.env[k]; Object.assign(process.env, original);});
const limpio = vars => {
  for (const k of ['APP_ENV', 'APP_MODE', 'APP_PROFILE', 'APP_H021_DATABASE', 'APP_ORIGIN', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'DB_HOST',
    'DB_PORT', 'DB_NAME', 'DB_PASSWORD', 'DB_OWNER_PASSWORD', 'DB_SSL', 'DB_SSL_CA', 'API_HOST', 'API_PORT', 'LAB_TIMEZONE', 'ERP_DB_NAME', 'ERP_WEB_PORT',
    'ERP_API_PORT', 'ERP_DB_PORT', 'ERP_OIDC_PORT', 'OIDC_SEGUNDO_FACTOR', 'OIDC_AMR_SEGUNDO_FACTOR', 'OIDC_ACR_SEGUNDO_FACTOR',
    'OIDC_TIMEOUT_SEGUNDOS']) delete process.env[k];
  Object.assign(process.env, vars);
};
const PROD = {APP_ENV: 'produccion', APP_ORIGIN: 'https://portal.ejemplo.test', OIDC_ISSUER: 'https://id.ejemplo.test/realms/lab',
  OIDC_CLIENT_ID: 'portal', OIDC_CLIENT_SECRET: 'valor-de-prueba', DB_HOST: 'db.ejemplo.test', DB_NAME: 'inovatech', DB_PASSWORD: 'valor-de-prueba'};

test('APP_ENV es obligatorio y las variables retiradas detienen el arranque', () => {
  limpio({});
  assert.throws(cargarConfig, /APP_ENV requerido/);
  for (const retirada of ['APP_MODE', 'APP_PROFILE', 'APP_H021_DATABASE']) {
    limpio({APP_ENV: 'desarrollo', [retirada]: 'x'});
    assert.throws(cargarConfig, new RegExp(`${retirada} ya no se usa`));
  }
});

test('desarrollo: pila local en 127.0.0.1, laboratorio de ejemplo y cookie sin Secure', () => {
  limpio({APP_ENV: 'desarrollo'});
  const c = cargarConfig();
  assert.equal(c.environment, 'desarrollo');
  assert.equal(c.origin, 'http://127.0.0.1:3020');
  assert.equal(c.db.host, '127.0.0.1');
  assert.equal(c.labId, null, 'el laboratorio se lee de la base (la semilla usa LAB_ID)');
  assert.ok(LAB_ID);
  assert.equal(ownerDb(c).user, 'innovatech_owner');
});

test('producción: cada variable obligatoria se nombra al faltar; sin credenciales en el código', () => {
  for (const falta of ['APP_ORIGIN', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'DB_HOST', 'DB_NAME', 'DB_PASSWORD']) {
    const vars = {...PROD}; delete vars[falta];
    limpio(vars);
    assert.throws(cargarConfig, new RegExp(`Falta la variable ${falta}`), falta);
  }
  limpio(PROD);
  const c = cargarConfig();
  assert.equal(c.environment, 'produccion');
  assert.equal(c.labId, null, 'el laboratorio se lee de la base');
  assert.equal(c.origin, 'https://portal.ejemplo.test');
  assert.equal(c.redirectUri, 'https://portal.ejemplo.test/auth/callback');
  assert.equal(c.db.password, 'valor-de-prueba');
  assert.deepEqual(c.db.ssl, {rejectUnauthorized: true}, 'TLS verificado por omisión');
  assert.throws(() => ownerDb(c), /Falta DB_OWNER_PASSWORD/, 'la API no necesita la contraseña del dueño');
  limpio({...PROD, DB_OWNER_PASSWORD: 'otro-valor'});
  assert.equal(ownerDb(cargarConfig()).password, 'otro-valor');
});

test('producción: origen y emisor OIDC solo por https; el origen no lleva ruta', () => {
  limpio({...PROD, APP_ORIGIN: 'http://portal.ejemplo.test'});
  assert.throws(cargarConfig, /APP_ORIGIN debe usar https/);
  limpio({...PROD, OIDC_ISSUER: 'http://id.ejemplo.test/realms/lab'});
  assert.throws(cargarConfig, /OIDC_ISSUER debe usar https/);
  limpio({...PROD, APP_ORIGIN: 'https://portal.ejemplo.test/app'});
  assert.throws(cargarConfig, /sin ruta/);
});

test('producción: una CA propia conserva la verificación TLS hacia PostgreSQL', () => {
  const ca = '-----BEGIN CERTIFICATE-----\ncertificado-de-prueba\n-----END CERTIFICATE-----';
  limpio({...PROD, DB_SSL_CA: ca});
  assert.deepEqual(cargarConfig().db.ssl, {rejectUnauthorized: true, ca});
  limpio({...PROD, DB_SSL: 'disable', DB_SSL_CA: ca});
  assert.throws(cargarConfig, /DB_SSL_CA exige DB_SSL=require/);
});

test('el laboratorio sale de la base y su entorno debe coincidir con APP_ENV', async () => {
  const db = rows => ({query: async () => ({rows})});
  limpio(PROD);
  const prod = cargarConfig();
  assert.equal((await resolverLaboratorio(db([{id: 'L-REAL', environment: 'produccion'}]), prod)).labId, 'L-REAL');
  await assert.rejects(resolverLaboratorio(db([{id: 'L-REAL', environment: 'desarrollo'}]), prod), /es de desarrollo y la configuración de produccion/);
  await assert.rejects(resolverLaboratorio(db([]), prod), /Laboratorio no configurado/);
  limpio({APP_ENV: 'desarrollo'});
  // Quien fija el laboratorio (las pruebas, con el de la semilla) exige que sea el de la base.
  await assert.rejects(resolverLaboratorio(db([{id: 'OTRO', environment: 'desarrollo'}]), {...cargarConfig(), labId: LAB_ID}), /no es el de esta configuración/);
  assert.equal((await resolverLaboratorio(db([{id: 'INSTALADO', environment: 'desarrollo'}]), cargarConfig())).labId, 'INSTALADO');
});

test('segundo factor (AUD-18): siempre en producción, apagado en desarrollo salvo «exigir»; tiempo de espera OIDC acotado', () => {
  limpio({APP_ENV: 'desarrollo'});
  assert.deepEqual(cargarConfig().segundoFactor, {exigir: false});
  assert.equal(cargarConfig().oidcTimeoutSegundos, 5);
  limpio({APP_ENV: 'desarrollo', OIDC_SEGUNDO_FACTOR: 'exigir', OIDC_AMR_SEGUNDO_FACTOR: 'otp, hwk', OIDC_TIMEOUT_SEGUNDOS: '12'});
  assert.deepEqual(cargarConfig().segundoFactor, {exigir: true, amr: ['otp', 'hwk']});
  assert.equal(cargarConfig().oidcTimeoutSegundos, 12);
  limpio({APP_ENV: 'desarrollo', OIDC_SEGUNDO_FACTOR: 'a-veces'});
  assert.throws(cargarConfig, /OIDC_SEGUNDO_FACTOR inválido/);
  limpio({APP_ENV: 'desarrollo', OIDC_TIMEOUT_SEGUNDOS: '0'});
  assert.throws(cargarConfig, /OIDC_TIMEOUT_SEGUNDOS inválido/);
  limpio({...PROD});
  assert.equal(cargarConfig().segundoFactor.exigir, true);
  limpio({...PROD, OIDC_SEGUNDO_FACTOR: 'no'});
  assert.throws(cargarConfig, /no se admite en producción/);
});
