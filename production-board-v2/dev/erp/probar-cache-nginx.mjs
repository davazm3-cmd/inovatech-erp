// Tanda 1 (David, 2026-11-19): comprueba con la imagen real del portal (deploy/railway/web/Dockerfile, construida aquí)
// las cabeceras de caché: index.html y las rutas del portal con no-cache, las partes de /assets con huella con immutable,
// y 404 (no index.html) para un archivo de /assets que no existe. Comprueba además que todo /assets lleva huella.
// Usa una red de Docker propia y desechable y un servidor de relleno como API; no usa la base, la API ni Railway.
//
//   node dev/erp/probar-cache-nginx.mjs
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../', import.meta.url));
const NODE = 'node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402';
const id = randomUUID().slice(0, 8), red = `cache-${id}`, api = `cache-api-${id}`, web = `cache-web-${id}`, imagen = `cache-portal:${id}`;
const HUELLA = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;
const docker = (...a) => {
  const r = spawnSync('docker', a, {encoding: 'utf8', maxBuffer: 64 << 20});
  if (r.status !== 0) throw new Error(`docker ${a[0]}: ${(r.stderr || r.stdout).trim().slice(-600)}`);
  return r.stdout.trim();
};
const limpiar = () => {
  for (const c of [web, api]) spawnSync('docker', ['rm', '-f', c]);
  spawnSync('docker', ['network', 'rm', red]); spawnSync('docker', ['rmi', '-f', imagen]);
};
const resultados = [];
const caso = async (nombre, fn) => {
  try {await fn(); resultados.push(['aprobada', nombre]);} catch (e) {resultados.push(['fallida', `${nombre}: ${e.message}`]);}
};
try {
  docker('build', '-q', '-f', 'deploy/railway/web/Dockerfile', '-t', imagen, root);
  docker('network', 'create', red);
  docker('run', '-d', '--name', api, '--network', red, '--network-alias', 'api', NODE, 'node', '-e',
    "require('http').createServer((q,r)=>{q.resume();q.on('end',()=>{r.writeHead(200,{'content-type':'text/plain'});r.end('ok')})}).listen(3120)");
  docker('run', '-d', '--name', web, '--network', red, '-p', '127.0.0.1::8080',
    '-e', 'API_UPSTREAM=http://api:3120', '-e', 'OIDC_ORIGIN=https://id.ejemplo.test', imagen);
  const base = `http://127.0.0.1:${docker('port', web, '8080/tcp').split('\n')[0].split(':').pop()}`;
  for (let i = 0; ; i++) {
    try {await fetch(`${base}/`); break;} catch {
      if (i > 60) throw new Error(`nginx no respondió: ${spawnSync('docker', ['logs', web], {encoding: 'utf8'}).stderr.slice(-600)}`);
      await new Promise(r => setTimeout(r, 500));
    }
  }
  const pedir = ruta => fetch(base + ruta, {redirect: 'manual'});
  const archivos = docker('exec', web, 'ls', '/usr/share/nginx/html/assets').split('\n').filter(Boolean);
  await caso('todo lo que se sirve en /assets lleva huella en el nombre', async () => {
    assert.ok(archivos.length > 0, 'sin archivos en /assets');
    const sin = archivos.filter(a => !HUELLA.test(a));
    assert.deepEqual(sin, [], `sin huella: ${sin.join(', ')}`);
  });
  for (const ruta of ['/', '/index.html', '/ordenes', '/configuracion/clientes/politicas']) {
    await caso(`${ruta}: index.html con Cache-Control no-cache`, async () => {
      const r = await pedir(ruta);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') ?? '', /text\/html/);
      assert.equal(r.headers.get('cache-control'), 'no-cache');
      assert.ok(r.headers.get('content-security-policy'), 'conserva la CSP');
      assert.match(await r.text(), /<div id="root">/);
    });
  }
  const html = await (await pedir('/')).text();
  const parte = html.match(/\/assets\/[^"']+\.js/)?.[0];
  await caso('una parte con huella: immutable, tipo JavaScript y nosniff', async () => {
    assert.ok(parte, 'index.html no referencia ninguna parte');
    const r = await pedir(parte);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /javascript/);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  });
  for (const ruta of ['/assets/no-existe-AbCdEf12.js', '/assets/sin-huella.js', '/assets/sub/no-existe.css']) {
    await caso(`${ruta}: 404, nunca index.html`, async () => {
      const r = await pedir(ruta);
      assert.equal(r.status, 404);
      assert.doesNotMatch(await r.text(), /<div id="root">/);
      assert.equal(r.headers.get('cache-control'), null, 'un 404 no se guarda como immutable');
    });
  }
} catch (e) {
  resultados.push(['no ejecutada', e.message]);
} finally {limpiar();}
for (const [estado, texto] of resultados) console.log(`${estado.padEnd(12)} ${texto}`);
process.exit(resultados.length && resultados.every(([s]) => s === 'aprobada') ? 0 : 1);
