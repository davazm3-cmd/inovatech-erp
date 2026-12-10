import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as oidc from 'openid-client';
import {proveedorOidc} from '../src/oidc.js';

// PAR (RFC 9126; David, 2026-12-09) en el contrato del proveedor, sin red ni base: con el endpoint publicado la URL solo
// lleva client_id y request_uri; si el envío falla, 503 sin datos del intento en el registro; sin endpoint publicado se
// conserva la URL con parámetros y queda una sola línea de aviso.
const ISSUER = 'http://127.0.0.1:9/realms/prueba';
const PARAMS = {redirect_uri: 'http://127.0.0.1:3000/auth/callback', scope: 'openid profile', state: 'estado-secreto-par',
  nonce: 'nonce-secreto-par', code_challenge: 'desafio-par', code_challenge_method: 'S256', prompt: 'login'};
const cliente = extra => {
  const c = new oidc.Configuration({issuer: ISSUER, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token`, ...extra},
    'cliente-par', 'secreto-par');
  oidc.allowInsecureRequests(c);
  c.timeout = 2;
  return c;
};

test('PAR fallido: 503 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE y registro sin estado, nonce ni secreto', async () => {
  const lineas = [];
  const p = proveedorOidc({issuer: ISSUER}, {registrar: l => lineas.push(l)});
  // Nadie escucha en el puerto 9 de 127.0.0.1: el envío PAR falla.
  await assert.rejects(p.urlAutorizacion(cliente({pushed_authorization_request_endpoint: `${ISSUER}/par`}), PARAMS),
    e => e.status === 503 && e.code === 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE');
  assert.equal(lineas.length, 1);
  assert.equal(lineas[0].evento, 'proveedor_identidad_par_fallido');
  const texto = JSON.stringify(lineas);
  for (const v of ['estado-secreto-par', 'nonce-secreto-par', 'desafio-par', 'secreto-par']) assert.ok(!texto.includes(v), `sin «${v}»`);
});

test('Sin PAR publicado: URL con parámetros (PKCE S256 incluido) y un solo aviso por proceso', async () => {
  const lineas = [];
  const p = proveedorOidc({issuer: ISSUER}, {registrar: l => lineas.push(l)});
  for (let i = 0; i < 2; i++) {
    const url = await p.urlAutorizacion(cliente(), PARAMS);
    assert.equal(url.origin + url.pathname, `${ISSUER}/auth`);
    for (const [k, v] of Object.entries(PARAMS)) assert.equal(url.searchParams.get(k), v, k);
    assert.equal(url.searchParams.get('request_uri'), null);
  }
  assert.deepEqual(lineas.map(l => l.evento), ['proveedor_identidad_sin_par']);
});
