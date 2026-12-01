import {poolRuntime} from '../src/conexiones.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{montar,OK,CALENDARIO_BASE}from'./captura-s30-cotejo-comun.js';
import{procesarEventos}from'./helpers.js';
import{materialPorFaltarSql}from'../src/modulos/inventarios/abastecimiento-sql.js';
import{fechaLaboratorio}from'../src/dominio/inventarios.js';
import{almacenPredeterminado}from'../src/almacen.js';
// Material por faltar S4 (David 2026-10-21; docs/ERP-MATERIAL-POR-FALTAR-PLAN.md): un pedido de Captura en revisión todavía no
// tiene evento orden_enviada, pero su receta vigente ya cuenta en la necesidad del almacén predeterminado, con su folio y el aviso
// a Surtido. Al aceptarlo pasa a la demanda real y no se cuenta dos veces. Datos SINTÉTICOS: artículo propio sin existencia.
// Usa el montaje de Captura s30, que cambia configuración global: grupo aislado en dev/erp/test-api.mjs.
let e,sku,almacen;const POR_PIEZA=3;
before(async()=>{e=await montar();if(!await e.calendarioActual())await e.guardarCalendario(CALENDARIO_BASE());almacen=await almacenPredeterminado(e.owner,e.config);});
after(async()=>{await e?.cerrar();});
const lab=()=>e.config.labId;
const fila=async()=>{const r=await materialPorFaltarSql(e.owner,e.config,await fechaLaboratorio(e.owner,e.config),{skuId:sku});return r.items[0]??null;};
const folioDe=async id=>(await e.owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab(),id])).rows[0].folio;
const avisos=async()=>(await e.owner.query(`SELECT n.id,n.body,n.audience_permission,
  EXISTS(SELECT 1 FROM notification_resolutions s WHERE (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)) AS resuelto
  FROM notifications n WHERE n.laboratory_id=$1 AND n.kind='inventario.material_por_faltar' AND n.entity='articulo' AND n.entity_id=$2`,[lab(),sku])).rows;
// Receta vigente del concepto: POR_PIEZA unidades del artículo sintético por pieza.
async function receta(item){const c=await e.owner.connect();try{await c.query('BEGIN');
  if(!sku){sku=randomUUID();await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material S4 SINTÉTICO','unidad',true)",[lab(),sku,'mpf-s4-'+randomUUID().slice(0,8)]);}
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,1,1,'Receta S4 SINTÉTICA',true,'sintetica')",[lab(),item]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,1,1,1,$3,$4,'unidad')",[lab(),item,sku,POR_PIEZA]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,1,1)',[lab(),item]);await c.query('COMMIT');}
 catch(err){await c.query('ROLLBACK');throw err;}finally{c.release();}}
const enviar=async f=>{const scan=OK(await e.post(`/api/v1/captura/ordenes/${f.id}/escaneos`,{context_id:e.context,url:'https://example.com/escaneo-mpf-s4-sintetico',replaces_link_id:null}),201);
  const s=await e.dto(f.id);OK(await e.post(`/api/v1/captura/ordenes/${f.id}/enviar`,{context_id:e.context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));};

test('S4: el pedido de Captura en revisión suma su receta en el almacén predeterminado con su folio y avisa a Surtido; al aceptarlo no se cuenta dos veces',async()=>{
 assert.ok(almacen,'la base de ejemplo tiene almacén predeterminado');
 const f=await e.crear({days:[7],receivedAt:'2026-09-19T15:00:00Z',send:false});await receta(f.items[0]);
 assert.equal(await fila(),null,'en borrador el pedido no cuenta');
 await enviar(f);
 assert.equal((await e.owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab(),f.id])).rows[0].review_status,'en_revision');
 assert.equal((await e.owner.query("SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[lab(),f.id])).rows[0].n,0,'en Captura el evento nace al aceptar');
 const folio=await folioDe(f.id);let x=await fila();
 assert.ok(x,'el artículo sin existencia queda por faltar');assert.equal(x.warehouse_id,almacen);
 assert.equal(Number(x.demand),POR_PIEZA);assert.equal(Number(x.review_demand),POR_PIEZA);assert.equal(Number(x.need),POR_PIEZA);assert.equal(x.short,true);
 assert.deepEqual(x.folios,[folio]);
 let a=await avisos();assert.equal(a.length,1,JSON.stringify(a));assert.equal(a[0].resuelto,false);assert.equal(a[0].audience_permission,'inventario.surtir');assert.ok(a[0].body.includes(folio),a[0].body);

 // Aceptar crea el evento: sale de la revisión y, al procesarlo, lo que no cabe vuelve como faltante, una sola vez.
 OK(await e.aceptar(f,await e.hoy(7)));
 x=await fila();assert.equal(Number(x?.review_demand??0),0);
 const runtime=poolRuntime(e.config);try{await procesarEventos(runtime,f.id);}finally{await runtime.end();}
 x=await fila();assert.ok(x,'lo que no cupo sigue por faltar como reserva faltante');
 assert.equal(Number(x.review_demand),0);assert.equal(Number(x.demand),0);assert.equal(Number(x.shortages),POR_PIEZA);assert.equal(Number(x.need),POR_PIEZA,'no se cuenta dos veces');
 assert.deepEqual(x.folios,[folio]);
 a=await avisos();assert.equal(a.length,1,'sin aviso repetido mientras siga abierto');
});
