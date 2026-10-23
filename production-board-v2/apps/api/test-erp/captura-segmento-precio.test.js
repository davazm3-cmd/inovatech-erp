import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// Regla de David (2026-10-19): los únicos descuentos son los segmentos (Premium, pronto pago). Cada concepto tiene su precio
// de lista y el de cada segmento, que ya trae el descuento; un cliente sin segmento, o un concepto sin precio en la lista del
// segmento, paga el de lista. Un segmento dado de alta en Configuración basta: sin alcance ni redondeo declarados para Captura
// aplica a todo y redondea al centavo (antes la cotización respondía 409 CONFIGURACION_PENDIENTE). Todo SINTÉTICO.
let app,http,admin,env,corona,impresion,perfil;
async function ajuste(scope,payload){
 const revision=(await owner.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
 const operation=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SEGMENTO-PRECIO-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,operation]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,'Ajuste SINTÉTICO')",[config.labId,scope,revision,payload,USERS.admin,operation]);
 await owner.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);
}
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 await ajuste('ordenes.duplicados',{valor:72,unidad:'horas'});await ajuste('comercial.precios',{precio_por_segmento:true});
 corona=await conceptoSonda(env,definicionSonda({display_name:'Corona segmento SINTÉTICA',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}),{prices:{unico:'2400.00'}});
 impresion=await conceptoSonda(env,definicionSonda({display_name:'Impresión segmento SINTÉTICA',concept_class:'extra',charge_unit:'cantidad',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}),{prices:{unico:'350.00'}});
 perfil=(await owner.query('SELECT segment_id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0];
});
after(async()=>{
 if(perfil)await owner.query('UPDATE customer_profiles SET segment_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id,perfil.segment_id]);
 await app?.close();await owner.end();
});
async function orden(){
 const work={...trabajoSonda(corona,lineaSonda(corona,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]})),selected_type:'fija'};
 work.lines.push(lineaSonda(impresion,{line_no:2,quantity:'1'}));
 const prep=await env.post('/api/v1/captura/preparaciones',{context_id:env.context,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id});
 assert.equal(prep.status,201,JSON.stringify(prep.body));
 const link=await env.post(`/api/v1/captura/preparaciones/${prep.body.preparation_id}/escaneos`,{context_id:env.context,url:`https://example.org/segmento/${randomUUID()}`,additional:false,replaces_link_id:null});
 assert.equal(link.status,201,JSON.stringify(link.body));
 const r=await env.post('/api/v1/captura/ordenes/alta-directa',{...cuerpoSonda(env,[work]),preparation_id:prep.body.preparation_id,attachment_ids:[],scan_link_ids:[link.body.link_id],action:'registrar'});
 assert.equal(r.status,201,JSON.stringify(r.body));return r.body.order_id;
}
const precios=async id=>{const r=await http.get(admin,`/api/v1/tablero/ordenes/${id}/cotizacion`);assert.equal(r.status,200,JSON.stringify(r.body));
 return {total:r.body.pricing.total,lineas:r.body.pricing.lines.map(l=>[l.display_name,l.unit_price])};};
async function segmentoPremium(){
 const lista=await http.post(admin,'/api/v1/configuracion/listas-precios',{code:`premium-${randomUUID().slice(0,8)}`,name:'Lista Premium SINTÉTICA'});
 assert.equal(lista.status,201,JSON.stringify(lista.body));
 const seg=await http.post(admin,'/api/v1/configuracion/segmentos',{code:`premium-${randomUUID().slice(0,8)}`,name:'Premium SINTÉTICO',description:null,discount_pct:'0',price_list_id:lista.body.price_list_id});
 assert.equal(seg.status,201,JSON.stringify(seg.body));
 // La corona tiene precio Premium (ya con el descuento); la impresión no lo tiene y debe cobrarse a precio de lista.
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico','2000.00',false,NULL)",[config.labId,lista.body.price_list_id,corona.id]);
 await owner.query('UPDATE customer_profiles SET segment_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id,seg.body.segment_id]);
 return seg.body.segment_id;
}

test('Segmento: un cliente sin segmento paga precio de lista (2,400 + 350)',async()=>{
 await owner.query('UPDATE customer_profiles SET segment_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id]);
 const id=await orden();
 assert.deepEqual(await precios(id),{total:'2750.00',lineas:[['Corona segmento SINTÉTICA','2400.00'],['Impresión segmento SINTÉTICA','350.00']]});
 assert.equal((await cotizarSonda(env,id)).total,'2750.00');
});

test('Segmento: dado de alta solo en Configuración, cobra su precio y, sin él, el de lista (2,000 + 350)',async()=>{
 const segmento=await segmentoPremium();
 assert.equal((await owner.query('SELECT rounding_step FROM customer_segments WHERE laboratory_id=$1 AND id=$2',[config.labId,segmento])).rows[0].rounding_step,null);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM customer_segment_scopes WHERE laboratory_id=$1 AND segment_id=$2',[config.labId,segmento])).rows[0].n,0);
 const id=await orden();
 assert.deepEqual(await precios(id),{total:'2350.00',lineas:[['Corona segmento SINTÉTICA','2000.00'],['Impresión segmento SINTÉTICA','350.00']]});
 const q=await cotizarSonda(env,id);assert.equal(q.total,'2350.00');
 const origenes=(await owner.query(`SELECT unit_price::text,source_metadata->>'origen' AS origen FROM order_price_lines p WHERE laboratory_id=$1 AND order_id=$2
  AND quote_revision=(SELECT max(quote_revision) FROM order_price_lines WHERE laboratory_id=p.laboratory_id AND order_id=p.order_id) ORDER BY unit_price::numeric DESC`,[config.labId,id])).rows;
 assert.deepEqual(origenes.map(o=>[o.unit_price,o.origen]),[['2000.00','segmento (excepción)'],['350.00','segmento (regla)']]);
});
