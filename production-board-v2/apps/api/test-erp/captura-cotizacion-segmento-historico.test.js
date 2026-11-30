import{test,before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{capturarConfiguracion,restaurarConfiguracion}from'./captura-configuracion-fixture.js';
import{textoPrecioSegmentoRetirado}from'../../../shared/captura-textos-cotizacion.mjs';
import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
// D5 (David, 2026-11-27): el precio histórico de un segmento se descarta; la línea queda sin precio y la orden se puede recotizar.
let app,http,admin,previa;
before(async()=>{previa=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');});
after(async()=>{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);if(app)await app.close();await owner.end();});
async function fixture(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'ConceptoSegmentoSINTÉTICO','pieza','sin-detalles-v1',true,false,'principal','conceptosegmento','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
  VALUES($1,$2,1,'Paciente105SINTÉTICO',$3,'adulta')`,[lab,order,dentist]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,order]);
 const context=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,USERS.admin,ctx.customer_id]);
 const operation=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)
  VALUES($1,$2,$3,'guardarCotizacionCaptura','105sintetico')`,[lab,USERS.admin,operation]);
 return{lab,order,work,item,line,dentist,context,operation,customer:ctx.customer_id};
}
test('D5: un precio conservado de origen segmento se descarta y la cotización se guarda sin precio',async()=>{
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",[f.lab,list,f.item]);
  const payload={redondeo:'ninguno',mostrar_iva_incluido:false};
  const next=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope='comercial.precios'",[f.lab])).rows[0].rev;
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,'comercial.precios',$2,$3,$4,$5,$6)",[f.lab,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA del ensayo']);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,'comercial.precios',$2) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision",[f.lab,next]);
  // Cotización histórica 1 con línea de origen «segmento» (la CHECK conserva el valor por historia).
  await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
   pricing_settings_revision,total,missing_count,created_by,context_id,operation_id)
   VALUES($1,$2,1,'guardada',1,$3,$4,1,100,0,$5,$6,$7)`,[f.lab,f.order,f.customer,f.dentist,USERS.admin,f.context,f.operation]);
  await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total)
   VALUES($1,$2,1,$3,1,100,false,100)`,[f.lab,f.order,f.work]);
  await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,
   work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status,price_origin,source_metadata)
   VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,100,100,'con_precio','segmento',$6)`,[f.lab,f.order,f.work,f.item,f.line,
   JSON.stringify({id:`${f.line}:concepto:unico`,concepto_id:f.item,material_id:null,celda_id:null,origen:'segmento',origen_referencias:{lista_id:null}})]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query("UPDATE order_admin SET current_quote_revision=1,amount=100,amount_source='cotizacion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const path=`/api/v1/captura/ordenes/${f.order}/cotizacion`;
 const revision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;
 const prev=await http.raw(admin,{method:'GET',url:`${path}/preview`,headers:{'x-order-context':f.context}});
 assert.equal(prev.status,200,JSON.stringify(prev.body));
 const aviso=(prev.body.avisos??[]).find(a=>a.codigo==='PRECIO_SEGMENTO_RETIRADO');
 assert.ok(aviso,`falta el aviso: ${JSON.stringify(prev.body)}`);
 assert.equal(aviso.mensaje,textoPrecioSegmentoRetirado({linea:'ConceptoSegmentoSINTÉTICO'}));
 const save=await http.post(admin,path,{context_id:f.context,expected_revision:revision,kind:'guardada',reason:'Recotización SINTÉTICA tras retirar segmentos'});
 assert.ok([200,201].includes(save.status),`no debe rechazar el guardado: ${save.status} ${JSON.stringify(save.body)}`);
 const linea=(await owner.query("SELECT price_status,unit_price::text,price_origin,line_amount::text,carried_from_quote_revision FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=(SELECT max(quote_revision) FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2)",[f.lab,f.order])).rows;
 assert.equal(linea.length,1);assert.equal(linea[0].price_status,'sin_precio');assert.equal(linea[0].unit_price,null);assert.equal(linea[0].carried_from_quote_revision,null);
 assert.ok(Number(save.body.quote_revision??2)>=2);
});
