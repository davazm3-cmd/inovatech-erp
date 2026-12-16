import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {abrirFuente, API, WEB} from '../dev/erp/auditoria/reglas/comun.mjs';
import {REGLAS} from '../dev/erp/auditoria/reglas/codigo.mjs';
import {admitir, correrRegla} from '../dev/erp/auditoria/reglas.mjs';

const clases = new Set(JSON.parse(readFileSync(new URL('../dev/erp/auditoria/banco/clases.json', import.meta.url), 'utf8')).clases.map((c) => c.id));
const PROXY = 'production-board-v2/deploy/railway/web/default.conf.template';

function con(archivos, usar) {
  const raiz = mkdtempSync(path.join(tmpdir(), 'regla-'));
  try {
    for (const [a, t] of Object.entries(archivos)) { mkdirSync(path.dirname(path.join(raiz, a)), {recursive: true}); writeFileSync(path.join(raiz, a), t); }
    return usar(abrirFuente(raiz));
  } finally { rmSync(raiz, {recursive: true, force: true}); }
}
const avisos = (id, archivos) => con(archivos, (f) => correrRegla(REGLAS.find((r) => r.id === id), f).avisos.length);

test('cada regla tiene una clase del catálogo, casos de origen y motivo en cada excepción', () => {
  assert.equal(new Set(REGLAS.map((r) => r.id)).size, REGLAS.length);
  for (const r of REGLAS) {
    assert.ok(clases.has(r.clase), `${r.id}: clase ${r.clase} desconocida`);
    assert.ok(r.casos.length, `${r.id}: sin casos`);
    for (const x of r.excepciones ?? []) assert.ok(x.motivo && x.contiene, `${r.id}: excepción sin motivo o demasiado amplia`);
  }
});

// [regla, con el fallo, sin el fallo]
const PARES = [
  ['conversion-sin-validar', {[`${API}/a.js`]: "q(`SELECT (e.d->>'sku_id')::uuid FROM eventos e`)"}, {[`${API}/a.js`]: "q(`SELECT CASE WHEN pg_input_is_valid(e.d->>'sku_id','uuid') THEN (e.d->>'sku_id')::uuid END FROM eventos e`); q(`SELECT (x->>'n')::int FROM jsonb_array_elements($1::jsonb) x`)"}],
  ['ventana-tras-espera', {[`${WEB}/h.js`]: 'export function abrirHoja(){return window.open("")}', [`${WEB}/a.jsx`]: "import {abrirHoja} from './h'; const f=async()=>{await g(); abrirHoja();}"}, {[`${WEB}/h.js`]: 'export function abrirHoja(){return window.open("")}', [`${WEB}/a.jsx`]: "import {abrirHoja} from './h'; const f=async()=>{const w=abrirHoja(); await g();}; const h=()=>{const abrirHoja=()=>{}; return async()=>{await g(); abrirHoja();}}"}],
  ['cifra-solo-loading', {[`${WEB}/a.jsx`]: "const X=()=><b>{q.loading ? '…' : money(v?.saldo ?? fila?.saldo)}</b>"}, {[`${WEB}/a.jsx`]: "const X=()=><b>{(q.loading || !q.data) ? '…' : money(v?.saldo ?? fila?.saldo)}{q.loading ? null : (q.data ?? [])}</b>"}],
  ['clave-repetida', {[`${WEB}/a.jsx`]: 'const X=()=><div>{a&&<A key={id}/>}{b&&<B key={id}/>}</div>'}, {[`${WEB}/a.jsx`]: 'const X=()=><div>{a&&<A key={`a-${id}`}/>}{b&&<B key={`b-${id}`}/>}</div>'}],
  ['get-que-escribe', {[`${API}/a.js`]: "const quita=async()=>{await q('UPDATE sesiones SET fin=now()')}; app.get('/x',{},async()=>{await quita()})"}, {[`${API}/a.js`]: "app.get('/x',{},async()=>q('SELECT 1')); app.post('/x',{},async()=>q('UPDATE sesiones SET fin=now()'))"}],
  ['enlace-sin-contexto', {[`${WEB}/a.jsx`]: 'const X=()=><Link to={`/ordenes/${id}`}>ver</Link>'}, {[`${WEB}/a.jsx`]: 'const X=()=><Link to={`/ordenes/${id}?context=${c}`}>ver</Link>; api(`/ordenes/${id}`)'}],
  ['codigo-a-la-vista', {[`${WEB}/a.jsx`]: 'const X=()=><b>{ruta.status}</b>'}, {[`${WEB}/a.jsx`]: 'const X=()=><b a={ruta.status}>{ESTADOS[ruta.status]}</b>'}],
  ['vista-sin-permiso', {[`${WEB}/components/configuracion/e.js`]: "export const V=[{kind:'vista',view:'colores'}]"}, {[`${WEB}/components/configuracion/e.js`]: "export const V=[{kind:'vista',view:'colores',leer:['catalogo.gestionar']}]"}],
  ['movimiento-sin-pieza-entera', {[`${API}/modulos/inventarios/a.js`]: 'export async function baja(c){await insertarMovimiento(c)}'}, {[`${API}/modulos/inventarios/a.js`]: 'export async function baja(c){await exigirPiezaEntera(c); await insertarMovimiento(c)}'}],
];
for (const [id, mal, bien] of PARES) test(`${id}: avisa con el fallo y calla sin él`, () => {
  assert.equal(avisos(id, mal), 1);
  assert.equal(avisos(id, bien), 0);
});

test('proxy-contra-api: método negado y tamaño sin ampliar, en lectura, comando y ruta directa', () => {
  const rutas = {[`${API}/a.js`]: "app.get('/api/v1/archivos',{},h); command('/api/v1/importar',{name:'x',bodyLimit:7000000}); app.post('/api/v1/validar',{bodyLimit:7000000},h)"};
  const general = 'server {\n    location ~ ^/(api|auth)(/|$) {\n        proxy_pass x;\n    }\n';
  assert.equal(avisos('proxy-contra-api', {...rutas, [PROXY]: `${general}    location = /api/v1/archivos {\n        limit_except POST { deny all; }\n    }\n}`}), 3);
  assert.equal(avisos('proxy-contra-api', {...rutas, [PROXY]: `server {\n    location = /api/v1/archivos {\n        limit_except GET POST { deny all; }\n    }\n    location ~ ^/api/v1/(importar|validar)$ {\n        client_max_body_size 8m;\n    }\n${general.slice(9)}}`}), 0); // nginx usa la primera que coincide
});

test('la admisión exige detectar antes y callar después', () => {
  const regla = REGLAS.find((r) => r.id === 'codigo-a-la-vista'), caso = {archivo: `${WEB}/a.jsx`, contiene: 'ruta.status'};
  const mal = {[`${WEB}/a.jsx`]: 'const X=()=><b>{ruta.status}</b>'}, bien = {[`${WEB}/a.jsx`]: 'const X=()=><b>{E[ruta.status]}</b>'};
  con(mal, (a) => con(bien, (d) => assert.deepEqual(admitir(regla, a, d, caso), {previos: 1, quedan: 0, detecta: true, calla: true})));
  con(mal, (a) => con(mal, (d) => assert.equal(admitir(regla, a, d, caso).calla, false)));
});

test('un archivo que no se puede analizar se declara', () => con({[`${WEB}/a.jsx`]: 'const X=()=><b>{ruta.status}'}, (f) => {
  correrRegla(REGLAS.find((r) => r.id === 'codigo-a-la-vista'), f);
  assert.equal(f.ilegibles.length, 1);
}));
