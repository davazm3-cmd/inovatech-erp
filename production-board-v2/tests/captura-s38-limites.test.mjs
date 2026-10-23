// S38-T4 · CA-220/R-220: la tabla de límites de shared/ coincide con la SPEC §8.3 y la pantalla declara cada límite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {LIMITES_CAPTURA} from '../shared/captura-limites.mjs';

const raiz=fileURLToPath(new URL('..',import.meta.url));
const spec=readFileSync(new URL('../../docs/specs/SPEC-CAPTURA-ORDEN.md',import.meta.url),'utf8');
const filas=new Map([...spec.matchAll(/^\| (V-\d{3}) \|[^|]*\| ([\d,]+|—) \|/gm)].map(m=>[m[1],m[2]]));
const numero=t=>Number(t.replace(/,/g,''));

test('cada límite del registro es el literal de la fila de la SPEC §8.3',()=>{
  const esperado={'V-030':300,'V-031':10000,'V-032':10000,'V-033':4000,'V-034':500,'V-035':200,'V-037':100,'V-038':2048,'V-354':10000,'V-355':4000};
  for(const l of LIMITES_CAPTURA){
    if(l.v in esperado)assert.equal(l.max,esperado[l.v],`${l.v} ${l.campo}`);
    if(filas.has(l.v)&&filas.get(l.v)!=='—')assert.equal(l.max,numero(filas.get(l.v)),`${l.v} frente a la SPEC`);
  }
  for(const [v,max] of Object.entries(esperado))assert.ok(LIMITES_CAPTURA.some(l=>l.v===v&&l.max===max),`falta ${v}`);
});

test('el chat admite 2,000 (V-342) y la SPEC lo dice',()=>{
  assert.ok(/order_messages\.body[^\n]*1 a 2,000/.test(spec));
  assert.ok(LIMITES_CAPTURA.some(l=>l.columnas.includes('order_messages.body')&&l.max===2000));
});

test('V-034 baja los motivos antiguos de 2,000 a 500 y no hay columnas repetidas',()=>{
  const v34=LIMITES_CAPTURA.find(l=>l.v==='V-034');
  assert.equal(v34.max,500);
  const todas=LIMITES_CAPTURA.flatMap(l=>l.columnas);
  assert.equal(new Set(todas).size,todas.length);
});

test('la pantalla declara cada límite sin maxLength y con contador',()=>{
  for(const l of LIMITES_CAPTURA)for(const [archivo,fragmento] of l.pantalla){
    assert.ok(existsSync(raiz+archivo),archivo);
    const t=readFileSync(raiz+archivo,'utf8');
    assert.ok(t.includes(fragmento),`${l.v}: ${archivo} no contiene «${fragmento}»`);
  }
  const alta=readFileSync(raiz+'apps/web/src/components/captura/SolicitudAltaPortal.jsx','utf8');
  assert.ok(!/maxLength=\{500\}/.test(alta),'SolicitudAltaPortal no debe truncar con maxLength');
});
