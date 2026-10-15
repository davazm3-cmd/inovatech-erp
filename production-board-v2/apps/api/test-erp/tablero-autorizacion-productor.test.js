import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {owner,config} from './helpers.js';
import {calcularTablero,autorizacionProductorTablero,PERMISOS_PRODUCTOR_TABLERO} from '../src/dominio/tablero-produccion.js';

// Catálogo de permisos: todo literal «modulo.accion» del código de la API (roles, rutas, dominios). Con todos concedidos,
// cada consulta labScope/requireAny casa con su permiso y la sonda registra exactamente cuáles consultó el productor.
function catalogoPermisos() {
  const raiz=fileURLToPath(new URL('../src/',import.meta.url)),archivos=[];
  const recorrer=d=>{for(const f of readdirSync(d)){const p=join(d,f);if(statSync(p).isDirectory())recorrer(p);else if(p.endsWith('.js'))archivos.push(p);}};
  recorrer(raiz);
  const modulos='ordenes|produccion|calidad|inventario|equipos|logistica|finanzas|dentistas|inteligencia|configuracion|auditoria|destajo|nomina|archivos';
  const re=new RegExp(`'((?:${modulos})\\.[a-z_]+)'`,'g'),permisos=new Set();
  for(const a of archivos)for(const m of readFileSync(a,'utf8').matchAll(re))permisos.add(m[1]);
  return [...permisos].sort();
}

test('el productor del tablero consulta exactamente los permisos declarados y ningún otro dato del actor',async()=>{
  const catalogo=catalogoPermisos(),consultados=new Set(),propiedades=new Set();
  const grants=new Proxy(catalogo.map(permission=>({permission,scope:'laboratorio'})),{
    get(objetivo,prop,receptor){
      if(prop==='some')return pred=>{for(const g of objetivo){if(pred(g)){consultados.add(g.permission);return true;}}return false;};
      if(prop==='filter')return pred=>objetivo.filter(g=>{const ok=pred(g);if(ok)consultados.add(g.permission);return ok;});
      if(prop==='find')return pred=>{for(const g of objetivo){if(pred(g)){consultados.add(g.permission);return g;}}return undefined;};
      return Reflect.get(objetivo,prop,receptor);
    }});
  const auth=new Proxy({grants,user_id:null},{get(o,prop){if(prop!=='grants'&&typeof prop==='string')propiedades.add(prop);return Reflect.get(o,prop);}});
  const c=await owner.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tablero=await calcularTablero(c,{...config},auth,{detalleEntregadas:true});
    assert.ok(tablero.model.units.length>=0);
    await c.query('ROLLBACK');
  }finally{c.release();}
  const declarados=[...new Set(PERMISOS_PRODUCTOR_TABLERO)].sort();
  // Con todo concedido, las alternativas («produccion.leer o calidad.leer») se cortan en la primera: lo consultado es un
  // subconjunto de lo declarado. Un permiso consultado fuera de la unión es un fallo: el productor sintético no lo tendría.
  const fuera=[...consultados].filter(p=>!declarados.includes(p));
  assert.deepEqual(fuera,[],'el camino del productor consulta permisos fuera de la unión declarada');
  assert.ok(consultados.size>=5,'la sonda registró las consultas del productor');
  assert.deepEqual([...propiedades].sort(),[],'el productor no lee ningún otro dato del actor (user_id, sesión…)');
  const sintetica=autorizacionProductorTablero();
  assert.deepEqual(sintetica.grants.map(g=>g.permission).sort(),declarados);
  assert.ok(Object.isFrozen(sintetica)&&Object.isFrozen(sintetica.grants));
});
