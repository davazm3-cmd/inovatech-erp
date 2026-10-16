import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

// CA-179 / R-179: el estado de la orden y del trabajo se deriva al leer; ningun
// comando lo guarda. Se barren las migraciones (apps/api/migrations/*.sql) y el
// codigo del servidor (apps/api/src/**/*.js) buscando (a) columnas cuyo nombre sea
// un estado de Captura y (b) UPDATE/INSERT que escriban esas columnas. Lo que si se
// guarda son registros de fase (review_status, incorporation_status, *_at, revision)
// y la unidad de produccion (production_units.status), de las que el estado se deriva.
const raiz=fileURLToPath(new URL('..',import.meta.url));
function archivos(dir,ext){return readdirSync(dir).flatMap(n=>{const p=join(dir,n);return statSync(p).isDirectory()?archivos(p,ext):p.endsWith(ext)?[p]:[]})}
const sql=archivos(join(raiz,'apps/api/migrations'),'.sql').map(p=>[relative(raiz,p),readFileSync(p,'utf8')]);
const js=archivos(join(raiz,'apps/api/src'),'.js').map(p=>[relative(raiz,p),readFileSync(p,'utf8')]);
const nombresEstado='capture_state|capture_status|cycle_status|order_state|estado_captura|estado_orden|derived_status|work_state|estado_trabajo';
const tablas='orders|order_admin|works|work_admin';

test('CA179 barrido: la base no declara ninguna columna de estado derivado',()=>{
 assert.ok(sql.length>100&&js.length>20,'el barrido debe cubrir migraciones y codigo');
 const re=new RegExp(`^\\s*(?:ALTER TABLE[^;]*ADD COLUMN\\s+(?:IF NOT EXISTS\\s+)?|)(?:${nombresEstado})\\s+(?:text|integer|smallint|varchar|public\\.)`,'im');
 const hallazgos=sql.filter(([,t])=>re.test(t)).map(([f])=>f);
 assert.deepEqual(hallazgos,[]);
});

test('CA179 barrido: ningun comando escribe una columna de estado de Captura',()=>{
 const escribe=new RegExp(`(?:UPDATE\\s+(?:public\\.)?(?:${tablas})\\s+(?:\\w+\\s+)?SET[^;\`]*?\\b(?:${nombresEstado})\\s*=)|(?:\\b(?:${nombresEstado})\\b\\s*(?:=|,)[^;\`]*?(?:RETURNING|WHERE)\\b[^;\`]*(?:${tablas}))`,'is');
 const hallazgos=js.filter(([,t])=>escribe.test(t)).map(([f])=>f);
 assert.deepEqual(hallazgos,[]);
 const insertan=new RegExp(`INSERT INTO\\s+(?:public\\.)?(?:${tablas})\\s*\\([^)]*\\b(?:${nombresEstado})\\b`,'is');
 assert.deepEqual(js.filter(([,t])=>insertan.test(t)).map(([f])=>f),[]);
});

test('CA179 barrido: ni orders ni works ni work_admin guardan un campo status de ciclo',()=>{
 const set=/UPDATE\s+(?:public\.)?(orders|works|work_admin|order_admin)\s+(?:\w+\s+)?SET\s+([^;`]*?)(?:WHERE|RETURNING|`)/gis;
 const permitidas=/^(?:status|state)$/i;
 const malas=[];
 for(const [f,t] of js)for(const m of t.matchAll(set))for(const col of m[2].matchAll(/(?:^|,)\s*(\w+)\s*=/g))
  if(m[1]!=='works'&&m[1]!=='orders'&&permitidas.test(col[1]))malas.push(`${f}: ${m[1]}.${col[1]}`);
 assert.deepEqual(malas,[]);
});

test('CA179 el modulo del servidor solo deriva: no contiene sentencias de escritura',()=>{
 const t=readFileSync(join(raiz,'apps/api/src/dominio/captura-estados.js'),'utf8');
 assert.doesNotMatch(t,/\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM)\b/i);
});
