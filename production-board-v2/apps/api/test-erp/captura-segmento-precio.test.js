import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// C1/C5 (David, 2026-11-27; migración 231): los segmentos y el descuento del dentista se borraron de la base; el cliente paga la lista. Todo SINTÉTICO.
let app,http,admin,env,corona,impresion;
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
 await ajuste('ordenes.duplicados',{valor:72,unidad:'horas'});await ajuste('comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false});
 corona=await conceptoSonda(env,definicionSonda({display_name:'Corona segmento SINTÉTICA',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}),{prices:{unico:'2400.00'}});
 impresion=await conceptoSonda(env,definicionSonda({display_name:'Impresión segmento SINTÉTICA',concept_class:'extra',charge_unit:'cantidad',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}),{prices:{unico:'350.00'}});
});
after(async()=>{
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
test('C1: el cliente paga precio de lista (2,400 + 350)',async()=>{
 const id=await orden();
 assert.deepEqual(await precios(id),{total:'2750.00',lineas:[['Corona segmento SINTÉTICA','2400.00'],['Impresión segmento SINTÉTICA','350.00']]});
 assert.equal((await cotizarSonda(env,id)).total,'2750.00');
});

test('C1/C5: sin segmentos ni descuento del dentista en la base, el precio es el de lista (2,400 + 350, origen lista)',async()=>{
 const existe=async q=>(await owner.query(q)).rowCount;
 assert.equal(await existe("SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name IN('customer_segments','customer_segment_scopes')"),0);
 assert.equal(await existe("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND ((table_name='customer_profiles' AND column_name='segment_id')OR(table_name='dentist_profiles' AND column_name='discount_pct')OR(table_name='order_quote_works' AND column_name LIKE 'dentist_discount%')OR(table_name='order_quotes' AND(column_name LIKE 'segment%' OR column_name='dentist_discount_settings_revision')))"),0);
 const id=await orden();
 assert.deepEqual(await precios(id),{total:'2750.00',lineas:[['Corona segmento SINTÉTICA','2400.00'],['Impresión segmento SINTÉTICA','350.00']]});
 assert.equal((await cotizarSonda(env,id)).total,'2750.00');
 const origenes=(await owner.query(`SELECT unit_price::text,source_metadata->>'origen' AS origen FROM order_price_lines p WHERE laboratory_id=$1 AND order_id=$2
  AND quote_revision=(SELECT max(quote_revision) FROM order_price_lines WHERE laboratory_id=p.laboratory_id AND order_id=p.order_id) ORDER BY unit_price::numeric DESC`,[config.labId,id])).rows;
 assert.deepEqual(origenes.map(o=>[o.unit_price,o.origen]),[['2400.00','lista'],['350.00','lista']]);
});
