import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// S32-T4: cotejo por API del odontograma (CA-042, CA-044, CA-045, CA-047). Datos SINTÉTICOS; no se fijan los textos de mensajes
// de shared/captura-odontograma.mjs (otras tareas los cambian): solo status, code y subcode. Los conceptos se crean en el
// catálogo de la instalación de prueba (arnés aislado). «El sistema propone el papel» es de interfaz y no se prueba por API.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false,implant=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:implant});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(body,status,code,subcode=null)=>{const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));if(subcode)assert.equal(r.body.subcode,subcode,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const lineasPrecio=async(id,rev)=>(await owner.query('SELECT line_kind,display_name,quantity::text q,unit_price::text unit_price,line_amount::text amount FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_kind,display_name',[config.labId,id,rev])).rows;
const dientes=(ns,role='unidad')=>ns.map(tooth=>({tooth,role}));

// ------------------------------------------------------------------ CA-042
test('CA-042: puente 34 Implante, 35 Ausente, 36 Implante: el papel se guarda por diente (pilar, póntico, pilar) y se puede cambiar',async()=>{
 const bridge=await conceptoSonda(env,definicionSonda({display_name:'Puente sobre implantes CA-042 SINTÉTICO',charge_unit:'papel_puente',implant_data_policy:'aviso',roles:[role('pilar_puente',true,false,true),role('pontico',true,true,true)]}),{prices:{pilar_puente:'1000.00',pontico:'800.00'}});
 const cuerpo=(roles,conMotivo=false)=>{const linea=lineaSonda(bridge,{arch:'inferior',retention:'cementada',teeth:[34,35,36].map((tooth,i)=>({tooth,role:roles[i],mouth_order:i+1,...(roles[i]==='pontico'?{pontic_type:'anatomico'}:{})})),connectors:[{tooth_a:34,tooth_b:35},{tooth_a:35,tooth_b:36}]}),trabajo=trabajoSonda(bridge,linea),body=cuerpoSonda(env,[trabajo],{states:[{tooth:34,state:'implante'},{tooth:35,state:'ausente'},{tooth:36,state:'implante'}]});
  return conMotivo?{...body,motivos:[{aviso:'V-109',objetivo:{work_key:trabajo.client_work_key,line_key:linea.line_key,tooth:36},motivo:'Implante en cicatrización'}]}:body;};
 const papeles=async id=>{const d=await env.dto(id);return Object.fromEntries(d.works[0].lines[0].teeth.map(t=>[t.tooth,t.role]));};
 const estados=async id=>{const d=await env.dto(id);return Object.fromEntries(d.tooth_states.map(t=>[t.tooth,t.state]));};
 const a=await crearSonda(env,cuerpo(['pilar_puente','pontico','pilar_puente']));
 assert.deepEqual(await papeles(a.order_id),{34:'pilar_puente',35:'pontico',36:'pilar_puente'});
 assert.deepEqual(await estados(a.order_id),{34:'implante',35:'ausente',36:'implante'});
 const q=await cotizarSonda(env,a.order_id);assert.equal(q.total,'2800.00','2 pilares x 1000 + 1 póntico x 800');
 // el usuario cambia el papel de 36 a póntico (implante admite póntico): se guarda tal cual
 const b=await crearSonda(env,cuerpo(['pilar_puente','pontico','pontico'],true));
 assert.deepEqual(await papeles(b.order_id),{34:'pilar_puente',35:'pontico',36:'pontico'});
 // un papel que el estado no admite (pilar sobre ausente) se rechaza sin guardar
 await rechazar(cuerpo(['pilar_puente','pilar_puente','pilar_puente']),422,'ESTADO_PAPEL_IMPOSIBLE');
});
test('CA-042: una prótesis total por arcada no pide papel por diente',async()=>{
 const total=await conceptoSonda(env,definicionSonda({category:'removible',display_name:'Total CA-042 SINTÉTICA',charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'total',restoration_kind:'no_aplica',material_mode:'incluye_material',roles:[role('diente_repuesto',false,true),role('pilar_removible',true)]}),{priceSource:'total_termo'});
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(total,lineaSonda(total,{arch:'superior'}))]));
 const d=await env.dto(made.order_id);assert.equal(d.works[0].lines[0].teeth.length,0);assert.equal(d.works[0].lines[0].arch,'superior');
});

// ------------------------------------------------------------------ CA-044
const parcialExtraer=async()=>{
 const range=[{from:1,to:3},{from:4,to:7},{from:8,to:null}],src={'unilateral:1':'1500.00','bilateral:1':'1900.00'};
 const cells=['unilateral','bilateral'].flatMap(extension=>range.map(r=>({extension,from_pieces:r.from,to_pieces:r.to,active:Boolean(src[`${extension}:${r.from}`]),charge_unit:'protesis',business_days:7,included_pieces:null,all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key:`${extension}-${r.from}`})));
 const def=definicionSonda({category:'removible',display_name:'Parcial inmediata CA-044 SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',removable_clinical_mode:'parcial',cut_points:[3,7],separates_extension:true,roles:[role('diente_repuesto',true,true),role('pilar_removible',true)],cells:cells.map(c=>({...c,active:false}))});
 const item=await conceptoSonda(env,def);
 for(const c of cells)if(src[`${c.extension}:${c.from_pieces}`])await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,item.id,c.price_key,src[`${c.extension}:${c.from_pieces}`]]);
 return conceptoSonda(env,{...def,cells},{id:item.id,revision:item.revision});
};
test('CA-044: parcial inmediata: los estados son solo Normal/Ausente/Implante; «por extraer» no existe como estado',async()=>{
 const item=await parcialExtraer();
 const body=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'diente_repuesto',tooth_mark:'se_extraera',mark_text:'se extraerá'}]}))],{states:[{tooth:11,state:'por_extraer'}]});
 await rechazar(body,400,'DATOS_INVALIDOS');
});
test('CA-044: 11 queda Normal con papel diente_repuesto y motivo «se extraerá»; sin motivo avisa AVISO_SIN_MOTIVO (V-164)',async()=>{
 const item=await parcialExtraer(),linea=extra=>lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'diente_repuesto',...extra}]});
 const sin=await rechazar(cuerpoSonda(env,[trabajoSonda(item,linea({}))]),422,'DATOS_INVALIDOS','AVISO_SIN_MOTIVO');
 assert.ok(sin.body.work_errors?.some(e=>e.diente===11),JSON.stringify(sin.body));
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,linea({tooth_mark:'se_extraera',mark_text:'se extraerá'}))]));
 const d=await env.dto(made.order_id),t=d.works[0].lines[0].teeth.find(x=>x.tooth===11);
 assert.equal(t.role,'diente_repuesto');assert.equal(t.mark_text,'se extraerá');
 assert.ok(!d.tooth_states.some(s=>s.tooth===11&&s.state!=='normal'),'11 no tiene estado distinto de Normal');
});

// ------------------------------------------------------------------ CA-045
test('CASO-029/CA-045: dos trabajos, definitiva 7 800 y provisional 2 700, una línea por diente, total 10 500, sin materiales en $0',async()=>{
 const corona=await conceptoSonda(env,definicionSonda({display_name:'Corona CA-045 SINTÉTICA',material_mode:'pide_material'}),{priceSource:'corona'});
 const zirconia=await conceptoSonda(env,definicionSonda({display_name:'Zirconia monolítica CA-045 SINTÉTICA',concept_class:'material',roles:[]}),{priceSource:'zirconia_monolitica'});
 const provisional=await conceptoSonda(env,definicionSonda({display_name:'Provisional PMMA CA-045 SINTÉTICO',material_mode:'incluye_material',restoration_kind:'provisional'}),{priceSource:'provisional_pmma'});
 const teeth=[11,12,13,21,22,23];
 const defin=(patch={})=>trabajoSonda(corona,lineaSonda(corona,{arch:'superior',restoration_kind:'definitiva',teeth:dientes(teeth),material_item_id:zirconia.id,material_item_version:zirconia.revision,...patch}));
 const prov=(patch={})=>trabajoSonda(provisional,lineaSonda(provisional,{line_no:1,arch:'superior',restoration_kind:'provisional',teeth:dientes(teeth),...patch}));
 await rechazar(cuerpoSonda(env,[defin({material_item_id:null,material_item_version:null})]),422,'MATERIAL_REQUERIDO');
 await rechazar(cuerpoSonda(env,[prov({material_item_id:zirconia.id,material_item_version:zirconia.revision})]),422,'MATERIAL_INCLUIDO');
 const made=await crearSonda(env,cuerpoSonda(env,[defin(),prov()]));
 const q=await cotizarSonda(env,made.order_id);assert.equal(Number(q.total),10500);
 const lineas=await lineasPrecio(made.order_id,q.quote_revision);
 const suma=k=>lineas.filter(l=>l.line_kind===k).reduce((s,l)=>s+Number(l.amount),0);
 assert.ok(lineas.every(l=>Number(l.amount)>0),'ninguna línea de cobro en $0: '+JSON.stringify(lineas));
 assert.equal(lineas.filter(l=>l.display_name.includes('Provisional')).reduce((s,l)=>s+Number(l.amount),0),2700);
 assert.equal(lineas.filter(l=>!l.display_name.includes('Provisional')).reduce((s,l)=>s+Number(l.amount),0),7800);
 assert.equal(suma('material'),5400,'zirconia 900 x 6');
 assert.equal(lineas.filter(l=>l.display_name.includes('Provisional')).reduce((s,l)=>s+Number(l.q),0),6,'una unidad por diente');
});

// ------------------------------------------------------------------ CA-047
test('CA-047: clave desconocida en details, en un diente, o un precio enviado: 400 y no se guarda nada',async()=>{
 const item=await conceptoSonda(env,definicionSonda({display_name:'Corona CA-047 SINTÉTICA'}),{priceSource:'corona'});
 const base=()=>trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:dientes([14])}));
 const conTrabajo=extra=>({...base(),...extra});
 await rechazar(cuerpoSonda(env,[conTrabajo({details:{color_inventado:'A2'}})]),400,'DATOS_INVALIDOS');
 await rechazar(cuerpoSonda(env,[conTrabajo({details:{colors:{work:{other:'A2'},fantasma:{other:'x'}}}})]),400,'DATOS_INVALIDOS');
 const dienteRaro=trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:14,role:'unidad',campo_inventado:1}]}));
 await rechazar(cuerpoSonda(env,[dienteRaro]),400,'DATOS_INVALIDOS');
 await rechazar(cuerpoSonda(env,[conTrabajo({price:'1.00'})]),400,'DATOS_INVALIDOS');
 const conPrecioLinea=trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:dientes([14]),unit_price:'1.00'}));
 await rechazar(cuerpoSonda(env,[conPrecioLinea]),400,'DATOS_INVALIDOS');
});
test('CA-047: todo campo visible vuelve igual del servidor; el color faltante no se inventa como 0, --- ni $0.00',async()=>{
 const item=await conceptoSonda(env,definicionSonda({display_name:'Corona CA-047b SINTÉTICA',details_schema_version:'captura-colores-v1'}),{priceSource:'corona'});
 const diente={tooth:14,role:'unidad',shade_other:'A2 según foto',tooth_mark:'se_extraera',mark_text:'texto visible'};
 const w=trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[diente]}));
 const made=await crearSonda(env,cuerpoSonda(env,[{...w,details:{colors:{work:{other:'A2 manual'}}}}]));
 const d=await env.dto(made.order_id),work=d.works[0],t=work.lines[0].teeth[0];
 assert.equal(t.shade_other,'A2 según foto');assert.equal(t.mark_text,'texto visible');assert.equal(t.role,'unidad');
 assert.deepEqual(work.details.colors.work,{other:'A2 manual'});
 for(const k of ['substrate','gum'])assert.ok(work.details.colors[k]==null,`color ${k} faltante debe ser null/ausente`);
 assert.ok(!/(^|[^0-9])0(\.0+)?"|---|\$0\.00/.test(JSON.stringify(work.details)),'sin marcadores inventados: '+JSON.stringify(work.details));
 // sin colores: details vacío o con colores nulos, nunca valores inventados
 const sinColor=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:dientes([15])}))]));
 const w2=(await env.dto(sinColor.order_id)).works[0];
 for(const k of ['work','substrate','gum'])assert.ok(w2.details?.colors?.[k]==null,`color ${k} sin dato debe ser null`);
});
