// Hoja de ruta, fila 35: comprueba que el proxy del portal (deploy/railway/web) responde 429 al pasar sus límites por IP.
// Levanta, en una red de Docker propia y desechable, la misma imagen de nginx del Dockerfile con la plantilla y la
// validación reales, y un servidor de relleno como API (responde 200 a todo). No usa la base, la API ni Railway.
//
//   node dev/erp/probar-limites-nginx.mjs
//
// Lo que NO prueba: si el borde de Railway sobrescribe la cabecera X-Real-IP que manda el cliente. El proxy limita por
// esa cabecera; esta prueba demuestra que con otra X-Real-IP el límite se reinicia, así que en el portal vivo hay que
// comprobar que Railway la reemplaza (docs/ERP-OPERACION-PILOTO.md §Límites).
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {copyFileSync, chmodSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../', import.meta.url));
const NGINX = 'nginx:1.30.5-alpine@sha256:0985e772fb9f729e6fa0980da05fca5d9c468e870eed43071545afa9d2e27d94';
const NODE = 'node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402';
const id = randomUUID().slice(0, 8), red = `limites-${id}`, api = `limites-api-${id}`, web = `limites-web-${id}`;
const docker = (...a) => {
  const r = spawnSync('docker', a, {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`docker ${a[0]}: ${(r.stderr || r.stdout).trim().slice(0, 400)}`);
  return r.stdout.trim();
};
// El Dockerfile marca la validación como ejecutable (la imagen solo carga los .envsh ejecutables); aquí, en una copia temporal.
const tmp = mkdtempSync(path.join(tmpdir(), 'limites-nginx-')), envsh = path.join(tmp, '05-validate-env.envsh');
copyFileSync(`${root}deploy/railway/web/05-validate-env.envsh`, envsh); chmodSync(envsh, 0o755);
const limpiar = () => {for (const c of [web, api]) spawnSync('docker', ['rm', '-f', c]); spawnSync('docker', ['network', 'rm', red]); rmSync(tmp, {recursive: true, force: true});};

const resultados = [];
const caso = async (nombre, fn) => {
  try {await fn(); resultados.push(['aprobada', nombre]);} catch (e) {resultados.push(['fallida', `${nombre}: ${e.message}`]);}
};
try {
  docker('network', 'create', red);
  docker('run', '-d', '--name', api, '--network', red, '--network-alias', 'api', NODE, 'node', '-e',
    "require('http').createServer((q,r)=>{q.resume();q.on('end',()=>{r.writeHead(200,{'content-type':'text/plain'});r.end('ok')})}).listen(3120)");
  docker('run', '-d', '--name', web, '--network', red, '-p', '127.0.0.1::8080',
    '-e', 'PORT=8080', '-e', 'API_UPSTREAM=http://api:3120', '-e', 'OIDC_ORIGIN=https://id.ejemplo.test',
    '-e', "NGINX_ENVSUBST_FILTER=^(PORT|API_UPSTREAM|OIDC_ORIGIN|DNS_RESOLVER)$",
    '-v', `${root}deploy/railway/web/default.conf.template:/etc/nginx/templates/default.conf.template:ro`,
    '-v', `${envsh}:/docker-entrypoint.d/05-validate-env.envsh:ro`, NGINX);
  const puerto = docker('port', web, '8080/tcp').split('\n')[0].split(':').pop();
  const base = `http://127.0.0.1:${puerto}`;
  for (let i = 0; ; i++) {
    try {await fetch(`${base}/api/v1/salud`); break;} catch {
      if (i > 60) throw new Error(`nginx no respondió: ${spawnSync('docker', ['logs', web], {encoding: 'utf8'}).stderr.slice(-600)}`);
      await new Promise(r => setTimeout(r, 500));
    }
  }
  const rafaga = async (n, ruta, {method = 'GET', ip, body} = {}) => {
    const estados = [];
    for (let i = 0; i < n; i++) estados.push((await fetch(base + ruta, {method, body, redirect: 'manual', headers: ip ? {'x-real-ip': ip} : {}})).status);
    return estados;
  };
  // Límites de la plantilla: inicio de sesión 10/min ráfaga 5; subidas 2/min ráfaga 3; invitación 5/min ráfaga 3.
  await caso('inicio de sesión: 6 pasan y el 7.º recibe 429', async () => {
    const e = await rafaga(8, '/auth/login', {ip: '203.0.113.10'});
    assert.ok(e.slice(0, 6).every(s => s !== 429), `primeros: ${e}`); assert.equal(e[6], 429, `estados: ${e}`);
  });
  await caso('subida de archivos: 4 pasan y el 5.º recibe 429', async () => {
    const e = await rafaga(6, '/api/v1/archivos', {method: 'POST', ip: '203.0.113.20', body: 'x'});
    assert.ok(e.slice(0, 4).every(s => s !== 429), `primeros: ${e}`); assert.equal(e[4], 429, `estados: ${e}`);
  });
  await caso('subida de Captura: cuerpo de 1 MB no recibe 413 y el 5.º recibe 429', async () => {
    const ruta = '/api/v1/captura/preparaciones/00000000-0000-4000-8000-000000000000/archivos';
    const e = await rafaga(6, ruta, {method: 'POST', ip: '203.0.113.50', body: 'x'.repeat(1024 * 1024)});
    assert.ok(e.slice(0, 4).every(s => s !== 429 && s !== 413), `primeros: ${e}`); assert.equal(e[4], 429, `estados: ${e}`);
  });
  await caso('subida de Captura: un PUT de 1 MB se niega (403 o 405), ni 2xx ni 413', async () => {
    const ruta = '/api/v1/captura/preparaciones/00000000-0000-4000-8000-000000000000/archivos';
    const [e] = await rafaga(1, ruta, {method: 'PUT', ip: '203.0.113.70', body: 'x'.repeat(1024 * 1024)});
    assert.ok([403, 405].includes(e), `estado: ${e}`);
    const [f] = await rafaga(1, '/api/v1/archivos', {method: 'PUT', ip: '203.0.113.71', body: 'x'.repeat(1024 * 1024)});
    assert.ok([403, 405].includes(f), `estado en /api/v1/archivos: ${f}`);
  });
  await caso('listado de archivos: GET /api/v1/archivos no se niega (ni 403 ni 405)', async () => {
    const [e] = await rafaga(1, '/api/v1/archivos?entidad=orden', {ip: '203.0.113.80'});
    assert.ok(![403, 405].includes(e), `estado: ${e}`);
  });
  await caso('otra ruta de Captura sigue con tope de 256 KB y sin límite por IP', async () => {
    const ruta = '/api/v1/captura/preparaciones/00000000-0000-4000-8000-000000000000/otra';
    assert.deepEqual(await rafaga(1, ruta, {method: 'POST', ip: '203.0.113.60', body: 'x'.repeat(1024 * 1024)}), [413]);
    const e = await rafaga(8, ruta, {method: 'POST', ip: '203.0.113.61', body: 'x'});
    assert.ok(e.every(s => s !== 429), `estados: ${e}`);
  });
  // La pantalla admite libros de 5 MB, que en base64 son casi 7 MB (bodyLimit de la API: 7,5 MB); exocad, 3 MB.
  const IMPORTACION = ['clientes', 'doctores'].flatMap(t => [`/api/v1/dentistas/${t}/importacion/validacion`, `/api/v1/dentistas/${t}/importacion`]);
  await caso('importación desde Excel y parámetros de exocad: un cuerpo de 7 MB no recibe 413', async () => {
    for (const [i, ruta] of [...IMPORTACION, '/api/v1/captura/exocad/workparams'].entries()) {
      assert.deepEqual(await rafaga(1, ruta, {method: 'POST', ip: `203.0.113.${90 + i}`, body: 'x'.repeat(7 * 1024 * 1024)}), [200], ruta);
    }
  });
  await caso('importación: 9 MB recibe 413, 11 seguidas pasan y la 12.ª recibe 429', async () => {
    assert.deepEqual(await rafaga(1, IMPORTACION[0], {method: 'POST', ip: '203.0.113.100', body: 'x'.repeat(9 * 1024 * 1024)}), [413]);
    const e = await rafaga(12, IMPORTACION[0], {method: 'POST', ip: '203.0.113.101', body: 'x'});
    assert.ok(e.slice(0, 11).every(s => s === 200), `primeros: ${e}`); assert.equal(e[11], 429, `estados: ${e}`);
  });
  await caso('importación y exocad: un PUT, PATCH o DELETE de 1 MB se niega (403 o 405)', async () => {
    for (const ruta of [...IMPORTACION, '/api/v1/captura/exocad/workparams']) for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const [e] = await rafaga(1, ruta, {method, ip: '203.0.113.104', body: 'x'.repeat(1024 * 1024)});
      assert.ok([403, 405].includes(e), `${method} ${ruta}: ${e}`);
    }
  });
  await caso('las rutas vecinas de la importación siguen: la plantilla se descarga y otra ruta conserva 256 KB', async () => {
    assert.deepEqual(await rafaga(1, '/api/v1/dentistas/clientes/importacion/plantilla', {ip: '203.0.113.102'}), [200]);
    assert.deepEqual(await rafaga(1, '/api/v1/dentistas/clientes', {method: 'POST', ip: '203.0.113.103', body: 'x'.repeat(1024 * 1024)}), [413]);
  });
  await caso('invitación: 4 pasan y el 5.º recibe 429', async () => {
    const e = await rafaga(6, '/auth/invitacion', {method: 'POST', ip: '203.0.113.30', body: 'x'});
    assert.ok(e.slice(0, 4).every(s => s !== 429), `primeros: ${e}`); assert.equal(e[4], 429, `estados: ${e}`);
  });
  await caso('el límite es por IP: otra dirección no hereda el bloqueo', async () => {
    const e = await rafaga(1, '/auth/login', {ip: '203.0.113.11'});
    assert.notEqual(e[0], 429);
  });
  await caso('sin X-Real-IP se limita por la dirección de la conexión', async () => {
    const e = await rafaga(8, '/auth/login');
    assert.equal(e[6], 429, `estados: ${e}`);
  });
  await caso('el resto de /api no tiene límite en el proxy (30 seguidas sin 429)', async () => {
    const e = await rafaga(30, '/api/v1/salud', {ip: '203.0.113.40'});
    assert.ok(e.every(s => s !== 429), `estados: ${e}`);
  });
} catch (e) {
  resultados.push(['no ejecutada', e.message]);
} finally {limpiar();}
for (const [estado, texto] of resultados) console.log(`${estado.padEnd(12)} ${texto}`);
process.exit(resultados.every(([s]) => s === 'aprobada') ? 0 : 1);
