import{randomUUID}from'node:crypto';
import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
import{prepararParidad70}from'./captura-paridad-clinica-api-70-fixture.mjs';
import{casosReferencia,sourceConcept}from'./captura-paridad-clinica-api-70-casos.mjs';
// S27-T4: CA-083, CA-084, CA-088 y CA-089. Conceptos SINTÉTICOS; precios de la SPEC (catálogo de ejemplo Vértice) cuando existen.
// El precio del extra «diente en la guarda» no lo fija la SPEC: lleva un precio de ejemplo propio de la prueba.
// Orden: primero las sondas sin segmento; el arnés de paridad (precio por segmento) se prepara al llegar a CASO-020/CASO-033.
let app,http,admin,env,fixture;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
const paridad=async()=>fixture??=await prepararParidad70(http,admin,await sesion('logistica'));
after(async()=>{await app?.close();await owner.end();});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(e,body,status,code)=>{const antes=await nOrdenes(),r=await e.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));if(code)assert.equal(r.body.code,code,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const lineasPrecio=async(id,rev)=>(await owner.query('SELECT work_line_key,quantity::text q,line_amount::text amount,line_discount_amount::text discount FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_amount DESC',[config.labId,id,rev])).rows;
const configurarDuplicados=async()=>{ // Ventana de duplicados SINTÉTICA (24 h) en la base desechable del arnés; /enviar la exige. Solo ordenes.duplicados.
 const c=await owner.connect();try{await c.query('BEGIN');const op=randomUUID(),actor=USERS.admin;
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s39-SINTETICO')",[config.labId,actor,op]);
 const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ensayo SINTÉTICO S39')",[config.labId,rev,JSON.stringify({valor:24,unidad:'horas'}),actor,op]);
 await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,actor,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
};
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});

// ------------------------------------------------------------------ CA-084
const guardaCobertura=(patch={})=>conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda con cobertura S27 SINTÉTICA',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,coverages:['completa','parcial_anterior'],roles:[],clinical_fields:['grosor','esquema_oclusal','borde','nivel_proteccion','espacio_interoclusal'],...patch}),{prices:{unico:'1300.00'}});
const guardaBody=(item,line)=>cuerpoSonda(env,[{...trabajoSonda(item,line),selected_type:'guardas'}]);
test('CA-084 cobertura parcial anterior con grosor vacío y «Otro» en esquema oclusal con su texto: se guarda y vuelve igual',async()=>{
 const item=await guardaCobertura(),data={esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other:'Esquema S27 SINTÉTICO'}};
 const made=await crearSonda(env,guardaBody(item,lineaSonda(item,{arch:'superior',coverage:'parcial_anterior',clinical_data:data})));
 const l=(await env.dto(made.order_id)).works[0].lines[0];
 assert.equal(l.coverage,'parcial_anterior');assert.deepEqual(l.clinical_data,data);assert.equal(l.clinical_data.grosor,undefined,'el grosor vacío no se inventa');
 const fila=(await owner.query('SELECT coverage,clinical_data FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[config.labId,made.order_id])).rows;
 assert.equal(fila.length,1);assert.equal(fila[0].coverage,'parcial_anterior');assert.equal(fila[0].clinical_data.esquema_oclusal.other,'Esquema S27 SINTÉTICO');
});
test('CA-084 cobertura completa se guarda y vuelve; sin datos clínicos (todos vacíos) no bloquea',async()=>{
 const item=await guardaCobertura(),made=await crearSonda(env,guardaBody(item,lineaSonda(item,{arch:'inferior',coverage:'completa'})));
 const l=(await env.dto(made.order_id)).works[0].lines[0];assert.equal(l.coverage,'completa');assert.deepEqual(l.clinical_data??{},{});
});
test('CA-084 con grosor, «Otro» en borde y espacio interoclusal: todo vuelve; cobertura fuera de la lista se rechaza',async()=>{
 const item=await guardaCobertura(),data={grosor:'2.5',borde:{catalog_key:'guarda_bordes',code:'otro',other:'Borde S27 SINTÉTICO'},espacio_interoclusal:'Espacio estrecho SINTÉTICO'};
 const made=await crearSonda(env,guardaBody(item,lineaSonda(item,{arch:'superior',coverage:'parcial_anterior',clinical_data:data})));
 assert.deepEqual((await env.dto(made.order_id)).works[0].lines[0].clinical_data,data);
 await rechazar(env,guardaBody(item,lineaSonda(item,{arch:'superior',coverage:'parcial_posterior'})),422,'COBERTURA_INVALIDA');
});
// R-84 (S27): una opción configurada por el laboratorio se guarda sin `other`; antes el contrato le ponía other:null y el disparador de 147 respondía 503.
test('CA-084 opción configurada del laboratorio (guarda_esquemas, código distinto de «otro») se guarda y vuelve igual',async()=>{
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,gen_random_uuid(),'guarda_esquemas','s27_canino','Guía canina S27 SINTÉTICA','{}'::jsonb)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId]);
 const item=await guardaCobertura(),data={esquema_oclusal:{catalog_key:'guarda_esquemas',code:'s27_canino'}};
 const made=await crearSonda(env,guardaBody(item,lineaSonda(item,{arch:'superior',coverage:'completa',clinical_data:data})));
 assert.deepEqual((await env.dto(made.order_id)).works[0].lines[0].clinical_data,data);
});
test('CA-084 un solo valor de cobertura declarado: la cobertura queda opcional y vacía no bloquea',async()=>{
 const item=await guardaCobertura({coverages:['completa']}),made=await crearSonda(env,guardaBody(item,lineaSonda(item,{arch:'superior'})));
 assert.equal((await env.dto(made.order_id)).works[0].lines[0].coverage??null,null);
});

// ------------------------------------------------------------------ CA-088
const servicio=(nombre,codigo,unidad,grupo='digital',precio=null)=>conceptoSonda(env,definicionSonda({category:'servicios',display_name:nombre,service_group:grupo,charge_unit:unidad,material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{prices:{unico:`${precio??sourceConcept(codigo).precio}.00`}});
const trabajoServicio=(item,line)=>({...trabajoSonda(item,line),selected_type:'servicios'});
test('CA-088 CASO-024: guía quirúrgica en Servicios, sin dientes, se guarda y cotiza 1,900',async()=>{
 const guia=await servicio('Guía quirúrgica impresa (1 a 2 implantes) S27 SINTÉTICA','guia_quirurgica_1_2','cantidad');
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoServicio(guia,lineaSonda(guia,{quantity:'1'}))]));
 const d=await env.dto(made.order_id);assert.equal(d.works.length,1);assert.equal(d.works[0].selected_type,'servicios');assert.deepEqual(d.works[0].lines[0].teeth,[]);assert.equal(d.works[0].lines[0].catalog_item_id,guia.id);
 assert.equal((await cotizarSonda(env,made.order_id)).total,'1900.00');
});
test('CA-088 una orden de Servicios sin líneas se rechaza (trabajo sin líneas y orden sin trabajos) y no crea orden',async()=>{
 const guia=await servicio('Guía quirúrgica sin líneas S27 SINTÉTICA','guia_quirurgica_1_2','cantidad');
 const sinLineas=cuerpoSonda(env,[{...trabajoServicio(guia,lineaSonda(guia,{quantity:'1'})),lines:[]}]);
 const r1=await rechazar(env,sinLineas,422,null);assert.ok(r1.body.code,JSON.stringify(r1.body));
 const sinTrabajos=cuerpoSonda(env,[]);
 const antes=await nOrdenes(),r2=await env.post('/api/v1/captura/ordenes',sinTrabajos);
 assert.ok([400,422].includes(r2.status),JSON.stringify(r2.body));assert.equal(await nOrdenes(),antes);
});
test('CA-088 servicio por cantidad y por arcada: cantidad entera mayor que cero (V-181) y arcada elegida a mano se conserva',async()=>{
 const guia=await servicio('Guía S27 cantidad SINTÉTICA','guia_quirurgica_1_2','cantidad'),modelo=await servicio('Modelo impreso S27 SINTÉTICO','modelo_impreso','arcada');
 await rechazar(env,cuerpoSonda(env,[trabajoServicio(guia,lineaSonda(guia,{quantity:'0'}))]),422,'CANTIDAD_INVALIDA');
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoServicio(modelo,lineaSonda(modelo,{arch:'inferior'}))]));
 const l=(await env.dto(made.order_id)).works[0].lines[0];assert.equal(l.arch,'inferior');assert.equal((await cotizarSonda(env,made.order_id)).total,'350.00');
});

// ------------------------------------------------------------------ CA-089
test('CA-089 ajuste por arcada sobre un trabajo existente conserva orden, trabajo y arcada; sin arcada se rechaza',async()=>{
 const guarda=await conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda original S27 SINTÉTICA',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],roles:[]}),{prices:{unico:'1300.00'}});
 const original=await env.dto((await crearSonda(env,guardaBody(guarda,lineaSonda(guarda,{arch:'superior'})))).order_id);
 const ajuste=await servicio('Ajuste de guarda por arcada S27 SINTÉTICO','ajuste_guarda','arcada','trabajo_existente');
 const objetivo={target_order_id:original.order_id,target_work_id:original.works[0].work_id};
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoServicio(ajuste,lineaSonda(ajuste,{arch:'superior',...objetivo}))]));
 const l=(await env.dto(made.order_id)).works[0].lines[0];
 assert.equal(l.arch,'superior');assert.equal(l.target_order_id,original.order_id);assert.equal(l.target_work_id,original.works[0].work_id);assert.equal(l.target_description,null);
 for(const tabla of['order_repetitions','reworks'])assert.equal((await owner.query(`SELECT count(*)::int n FROM ${tabla} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,made.order_id])).rows[0].n,0);
 assert.equal((await cotizarSonda(env,made.order_id)).total,'250.00');
 const r=await rechazar(env,cuerpoSonda(env,[trabajoServicio(ajuste,lineaSonda(ajuste,{...objetivo}))]),422,'ARCADA_REQUERIDA');
 assert.equal(r.body.message,'Elija las arcadas de «Ajuste de guarda por arcada S27 SINTÉTICO»: se cobra por arcada.');
 const ext=await crearSonda(env,cuerpoSonda(env,[trabajoServicio(ajuste,lineaSonda(ajuste,{arch:'inferior',target_description:'Guarda hecha en otro laboratorio SINTÉTICA'}))]));
 const e=(await env.dto(ext.order_id)).works[0].lines[0];assert.equal(e.arch,'inferior');assert.equal(e.target_description,'Guarda hecha en otro laboratorio SINTÉTICA');assert.equal(e.target_order_id,null);
});
test('CA-089 con la guarda original en estado entregada: el ajuste conserva orden y trabajo, no crea vínculo de repetición ni retrabajo y la original no cambia',async()=>{
 const guarda=await conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda entregada S27 SINTÉTICA',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],roles:[]}),{prices:{unico:'1300.00'}});
 const original=await env.dto((await crearSonda(env,guardaBody(guarda,lineaSonda(guarda,{arch:'superior'})))).order_id);
 // La orden original pasa a «entregada» (cierre ya cubierto por el circuito de CA-180); aquí solo se fija ese estado por SQL en datos de prueba.
 // Se lleva por la API hasta «enviada» (cotiza, escaneo, envío) y solo la entrega se fija por SQL, como en captura-ca238-hilo.
 await configurarDuplicados();const base='/api/v1/captura/ordenes';await cotizarSonda(env,original.order_id);
 const scan=await env.post(`${base}/${original.order_id}/escaneos`,{context_id:env.context,url:'https://example.com/s27-entregada',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const ids=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,original.order_id])).rows.map(r=>r.id);
 const antesEnvio=await env.dto(original.order_id);
 const sent=await env.post(`${base}/${original.order_id}/enviar`,{context_id:env.context,expected_revision:antesEnvio.revision,attachment_ids:[],scan_link_ids:ids});assert.equal(sent.status,200,JSON.stringify(sent.body));
 await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,original.order_id]);
 const entregada=(await owner.query("SELECT delivered_at IS NOT NULL AS entregada,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2",[config.labId,original.order_id])).rows[0];
 assert.deepEqual([entregada.entregada,entregada.cancelled_at],[true,null]);
 const ajuste=await servicio('Ajuste de guarda entregada S27 SINTÉTICO','ajuste_guarda','arcada','trabajo_existente','250');
 const objetivo={target_order_id:original.order_id,target_work_id:original.works[0].work_id};
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoServicio(ajuste,lineaSonda(ajuste,{arch:'superior',...objetivo}))]));
 const l=(await env.dto(made.order_id)).works[0].lines[0];
 assert.equal(l.target_order_id,original.order_id);assert.equal(l.target_work_id,original.works[0].work_id);assert.equal(l.target_description,null);assert.notEqual(made.order_id,original.order_id);
 for(const tabla of['order_repetitions','reworks'])assert.equal((await owner.query(`SELECT count(*)::int n FROM ${tabla} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,made.order_id])).rows[0].n,0,tabla);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND original_order_id=$2",[config.labId,original.order_id])).rows[0].n,0,'la original no queda con repeticiones');
 const despues=await env.dto(original.order_id);assert.equal(despues.works.length,1);assert.equal(despues.works[0].work_id,original.works[0].work_id);
 assert.ok((await owner.query('SELECT delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,original.order_id])).rows[0].delivered_at,'la original sigue entregada');
});

// ------------------------------------------------------------------ CA-083 y CA-088 CASO-033 (Convenio, arnés de paridad)
test('CA-083 CASO-020: el 16 Ausente como excepción sin papel no cambia el precio (1,170); el extra por pieza en el 16 suma su precio × 1',async()=>{
 const caso=casosReferencia.find(c=>c.id==='CASO-020');assert.ok(caso);
 const{env:e,body}=await(await paridad()).bodyFor(caso);assert.equal(body.works[0].lines[0].arch,'superior');
 const base=await e.post('/api/v1/captura/ordenes',{...structuredClone(body),header:{...body.header,patient_reference:'Base CA-083 SINTÉTICO'}});assert.equal(base.status,201,JSON.stringify(base.body));
 const cot=async id=>{const d=await e.dto(id),q=await e.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:e.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));return q.body;};
 assert.equal((await cot(base.body.order_id)).total,'1170.00');
 const excepcion=structuredClone(body);excepcion.header.patient_reference='Excepción CA-083 SINTÉTICO';excepcion.tooth_states=[{tooth:16,state:'ausente'}];excepcion.works[0].lines[0].teeth=[{tooth:16}];
 const ex=await e.post('/api/v1/captura/ordenes',excepcion);assert.equal(ex.status,201,JSON.stringify(ex.body));
 const dex=await e.dto(ex.body.order_id);assert.deepEqual(dex.works[0].lines[0].teeth.map(t=>[t.tooth,t.role??null]),[[16,null]]);assert.deepEqual(dex.tooth_states.map(s=>[s.tooth,s.state]),[[16,'ausente']]);
 assert.equal((await cot(ex.body.order_id)).total,'1170.00','la excepción no cambia el precio');
 const diente=await conceptoSonda(e,definicionSonda({category:'guardas',concept_class:'extra',display_name:'Diente en la guarda S27 SINTÉTICO',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[role('diente_repuesto',false,true)]}),{prices:{unico:'150.00'}});
 const conExtra=structuredClone(excepcion);conExtra.header.patient_reference='Extra CA-083 SINTÉTICO';
 conExtra.works[0].lines.push(lineaSonda(diente,{line_no:2,arch:'superior',teeth:[{tooth:16,role:'diente_repuesto'}]}));
 const ce=await e.post('/api/v1/captura/ordenes',conExtra);assert.equal(ce.status,201,JSON.stringify(ce.body));
 const q=await cot(ce.body.order_id),f=await lineasPrecio(ce.body.order_id,q.quote_revision);
 const fe=f.find(x=>x.work_line_key===conExtra.works[0].lines[1].line_key);assert.equal(fe.q,'1');assert.equal(fe.amount,'150.00');assert.equal(q.total,'1320.00');
});
test('CA-088 CASO-033 (Convenio): modelo impreso por arcada × 1 arcada, 350 − 250 de descuento de línea = 100, sin segmento (fuera de alcance)',async()=>{
 const caso=casosReferencia.find(c=>c.id==='CASO-033');assert.ok(caso);
 const{env:e,body}=await(await paridad()).bodyFor(caso);
 assert.equal(body.works[0].selected_type,'servicios');assert.deepEqual(body.works[0].lines[0].teeth,[]);
 body.works[0].lines[0].arch='superior';
 const made=await e.post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));
 const linea=body.works[0].lines[0];
 const d=await e.dto(made.body.order_id);assert.equal(d.works[0].lines[0].arch,'superior');
 const desc=await e.post(`/api/v1/captura/ordenes/${made.body.order_id}/comercial`,{context_id:e.context,expected_revision:'0',work_line_key:linea.line_key,line_kind:'concepto',price_key:'unico',action:'descuento',pct:null,amount:'250.00',reason_code:'otro',reason:'Descuento de línea CASO-033 SINTÉTICO'});
 assert.equal(desc.status,200,JSON.stringify(desc.body));
 const q=await e.post(`/api/v1/captura/ordenes/${made.body.order_id}/cotizacion`,{context_id:e.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
 const f=await lineasPrecio(made.body.order_id,q.body.quote_revision);assert.equal(f.length,1);
 assert.equal(f[0].q,'1');assert.equal(f[0].discount,'250.00');assert.equal(f[0].amount,'100.00','350 de lista sin el 10 % del segmento: el servicio está fuera de su alcance');assert.equal(q.body.total,'100.00');
});
