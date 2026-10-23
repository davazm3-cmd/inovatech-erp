import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
import{prepararParidad70}from'./captura-paridad-clinica-api-70-fixture.mjs';
import{casosReferencia}from'./captura-paridad-clinica-api-70-casos.mjs';
import{cantidadPrecioCaptura}from'../../web/src/components/captura/cotizacion-ui.mjs';
// S26-T4: CA-077, CA-078 y CA-080. Conceptos SINTÉTICOS; precios de la SPEC §7.5 cuando existen. Los que la SPEC no fija
// (diente por extraer, aditamento) llevan un precio de ejemplo propio de la prueba.
let app,http,admin,env,fixture;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
// El arnés de paridad fija precio por segmento: se prepara solo al llegar a CA-080 para no alterar las sondas de CA-077/078.
const paridad=async()=>fixture??=await prepararParidad70(http,admin,await sesion('logistica'));
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false,implant=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:implant});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(e,body,status,code,subcode=null)=>{const antes=await nOrdenes(),r=await e.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));if(subcode)assert.equal(r.body.subcode,subcode,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const reporte=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const msgV108=n=>`El diente ${n} está presente y lo marcó para reponer. ¿Se extraerá o es una sobredentadura sobre raíz? Escriba el motivo.`;
const rep=(teeth,mark)=>teeth.map(tooth=>({tooth,role:'diente_repuesto',...(mark?{tooth_mark:'se_extraera',mark_text:mark}:{})}));
const lineasPrecio=async(id,rev)=>(await owner.query('SELECT work_line_key,quantity::text q,line_amount::text amount FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_amount',[config.labId,id,rev])).rows;
const parcialExtraer=async()=>{ // parcial acrílica cuyo diente repuesto admite Normal (diente presente que se extraerá); precios Vértice pa_uni_1_3 y pa_bi_hasta_3
 const range=[{from:1,to:3},{from:4,to:7},{from:8,to:null}],src={'unilateral:1':'pa_uni_1_3','bilateral:1':'pa_bi_hasta_3'},precio={'pa_uni_1_3':'1500.00','pa_bi_hasta_3':'1900.00'};
 const cells=['unilateral','bilateral'].flatMap(extension=>range.map(r=>({extension,from_pieces:r.from,to_pieces:r.to,active:false,charge_unit:'protesis',business_days:7,included_pieces:null,all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key:`${extension}-${r.from}`})));
 const def=definicionSonda({category:'removible',display_name:'Parcial inmediata S26 SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',removable_clinical_mode:'parcial',cut_points:[3,7],separates_extension:true,roles:[role('diente_repuesto',true,true),role('pilar_removible',true)],cells});
 const item=await conceptoSonda(env,def);
 for(const c of cells){const code=src[`${c.extension}:${c.from_pieces}`];if(code)await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,item.id,c.price_key,precio[code]]);}
 return conceptoSonda(env,{...def,cells:cells.map(c=>({...c,active:Boolean(src[`${c.extension}:${c.from_pieces}`])}))},{id:item.id,revision:item.revision});
};
const totalSonda=(source='total_provisional')=>conceptoSonda(env,definicionSonda({category:'removible',display_name:'Total provisional inmediata S26 SINTÉTICA',charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'total',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[role('diente_repuesto',true,true),role('pilar_removible',true)]}),{priceSource:source});
const sobredentadura=()=>conceptoSonda(env,definicionSonda({category:'implante',implant_data_policy:'aviso',display_name:'Sobredentadura con retención S26 SINTÉTICA',charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'sobredentadura',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[role('diente_repuesto',true,true,true)]}),{priceSource:'sobredentadura_retencion'});
const aditamento=(price='400.00')=>conceptoSonda(env,definicionSonda({category:'implante',implant_data_policy:'aviso',concept_class:'extra',display_name:'Aditamento de retención S26 SINTÉTICO',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[role('anclaje_componente',false,false,true)]}),{prices:{unico:price}});
const porExtraer=(price='120.00')=>conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name:'Diente por extraer S26 SINTÉTICO',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[role('diente_repuesto',true,true)]}),{prices:{unico:price}});

// ------------------------------------------------------------------ CA-077
test('CA-077 parcial inmediata: 11 y 21 Normal + diente repuesto sin motivo avisan V-164 (texto V-108) y no crean orden',async()=>{
 const item=await parcialExtraer();
 const body=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep([11,21])}))]);
 const r=await rechazar(env,body,422,'DATOS_INVALIDOS','AVISO_SIN_MOTIVO');
 assert.deepEqual(r.body.work_errors.map(w=>[w.diente,w.aviso,w.mensaje]),[[11,'V-108',msgV108(11)],[21,'V-108',msgV108(21)]],JSON.stringify(r.body));
 const con11=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'diente_repuesto',tooth_mark:'se_extraera',mark_text:'se extraerá'},{tooth:21,role:'diente_repuesto',tooth_mark:'se_extraera'}]}))]);
 const r2=await rechazar(env,con11,422,'DATOS_INVALIDOS','AVISO_SIN_MOTIVO');assert.deepEqual(r2.body.work_errors.map(w=>[w.diente,w.mensaje]),[[21,msgV108(21)]],JSON.stringify(r2.body));
});

test('CA-077 parcial inmediata con motivo «se extraerá»: se guarda, cuentan como piezas (celda U 1-3 = 1,500) y el motivo queda en el diente',async()=>{
 const item=await parcialExtraer(),body=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep([11,21],'se extraerá')}))]);
 const made=await crearSonda(env,body),d=await env.dto(made.order_id),l=d.works[0].lines[0];
 assert.equal(l.deduced_pieces,2);assert.equal(l.cell_from_pieces,1);assert.equal(l.cell_extension,'bilateral','11 y 21 están en lados distintos');
 assert.deepEqual(l.teeth.map(t=>[t.tooth,t.role,t.mark_text]).sort((a,b)=>a[0]-b[0]),[[11,'diente_repuesto','se extraerá'],[21,'diente_repuesto','se extraerá']]);
 assert.equal((await cotizarSonda(env,made.order_id)).total,'1900.00','bilateral hasta 3 piezas: 1,900 (Vértice pa_bi_hasta_3)');
 const r=await reporte(made.order_id);assert.ok(!r.warnings.some(w=>w.code==='V-157'));
});

test('CA-077 extra «por diente por extraer» en 11 y 21: cantidad 2, unidad pieza, importe 2 × precio sumado a la celda',async()=>{
 const item=await parcialExtraer(),extra=await porExtraer('120.00');
 const principal=lineaSonda(item,{arch:'superior',teeth:rep([11,21],'se extraerá')}),linea=lineaSonda(extra,{line_no:2,arch:'superior',teeth:rep([11,21],'se extraerá')});
 const made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(item,principal),lines:[principal,linea]}])),quote=await cotizarSonda(env,made.order_id);
 const d=await env.dto(made.order_id),l2=d.works[0].lines.find(l=>l.line_no===2);assert.equal(l2.catalog_item_id,extra.id);
 const f=await lineasPrecio(made.order_id,quote.quote_revision),fe=f.find(x=>x.work_line_key===linea.line_key);
 assert.equal(fe.q,'2');assert.equal(fe.amount,'240.00');assert.equal(quote.total,'2140.00');
});

test('CA-077 total inmediata superior: 11 y 21 marcados avisan V-157, sin cantidad de dientes por extraer; importe 1,800 de la total',async()=>{
 const total=await totalSonda(),made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(total,lineaSonda(total,{arch:'superior',teeth:rep([11,21],'se extraerá')})),selected_type:'removible'}]));
 const v=(await reporte(made.order_id)).warnings.filter(x=>x.code==='V-157');assert.equal(v.length,1);assert.equal(v[0].tipo,'aviso');
 assert.equal(v[0].mensaje,'Una prótesis total no lleva ganchos ni dientes remanentes, y esta tiene diente marcado 11, diente marcado 21. Revise el tipo.');
 const quote=await cotizarSonda(env,made.order_id);assert.equal(quote.total,'1800.00');
 const f=await lineasPrecio(made.order_id,quote.quote_revision);assert.equal(f.length,1,'una sola línea: sin cobro por dientes por extraer');
 assert.equal((await env.dto(made.order_id)).works[0].lines[0].deduced_pieces,null);
});

// ------------------------------------------------------------------ CA-078
async function sobreInferior({adit=true,arch='inferior'}={}){
 const sob=await sobredentadura(),ad=adit?await aditamento('400.00'):null;
 const teeth=[33,43].map(tooth=>({tooth,role:'diente_repuesto'})),principal=lineaSonda(sob,{arch,teeth}),lines=[principal];
 if(ad)lines.push(lineaSonda(ad,{line_no:2,arch,quantity:'2',teeth:[33,43].map(tooth=>({tooth,role:'anclaje_componente'}))}));
 const body=cuerpoSonda(env,[{...trabajoSonda(sob,principal),selected_type:'implante',lines}],{states:[33,43].map(tooth=>({tooth,state:'implante'}))});
 return{sob,ad,body,principal,lines};
}
test('CA-078 sobredentadura inferior con 33 y 43 Implante + diente repuesto: por arcada, sin tamaño, sin avisos de motivo; 6,500 la base',async()=>{
 const{sob,body}=await sobreInferior({adit:false}),made=await crearSonda(env,body),d=await env.dto(made.order_id),l=d.works[0].lines[0];
 assert.equal(d.works[0].catalog_item_id,sob.id);assert.equal(l.arch,'inferior');assert.equal(l.cell_from_pieces??null,null,'sin tamaño');assert.equal(l.deduced_pieces??null,null);
 assert.deepEqual(l.teeth.map(t=>[t.tooth,t.role]).sort(),[[33,'diente_repuesto'],[43,'diente_repuesto']]);
 const r=await reporte(made.order_id);assert.ok(!r.warnings.some(w=>/Escriba el motivo/.test(w.mensaje??'')||w.code==='V-108'),JSON.stringify(r.warnings));
 assert.equal((await cotizarSonda(env,made.order_id)).total,'6500.00');
});
test('CA-078 los aditamentos cobrados son una línea de anclaje_componente: 6,500 + 2 × 400 = 7,300',async()=>{
 const{ad,body}=await sobreInferior(),made=await crearSonda(env,body),quote=await cotizarSonda(env,made.order_id),d=await env.dto(made.order_id);
 assert.equal(d.works[0].lines.length,2);const l2=d.works[0].lines[1];assert.equal(l2.catalog_item_id,ad.id);assert.deepEqual(l2.teeth.map(t=>[t.tooth,t.role]).sort(),[[33,'anclaje_componente'],[43,'anclaje_componente']]);
 const f=await lineasPrecio(made.order_id,quote.quote_revision);assert.deepEqual(f.map(x=>x.amount).sort(),['6500.00','800.00']);assert.equal(quote.total,'7300.00');
});
test('CA-078 sobredentadura sin arcada: 422 ARCADA_REQUERIDA (V-152) y no crea orden',async()=>{
 const{body}=await sobreInferior({adit:false});body.works[0].lines[0].arch=null;
 const r=await rechazar(env,body,422,'ARCADA_REQUERIDA');assert.equal(r.body.message,'La prótesis Sobredentadura con retención S26 SINTÉTICA pide su arcada: superior o inferior.');
});

// ------------------------------------------------------------------ CA-080 (CASO-020, Convenio)
const caso020=()=>{const c=casosReferencia.find(x=>x.id==='CASO-020');assert.ok(c);return c;};
test('CA-080 CASO-020: una guarda superior, cantidad 1, 1,170 con Convenio (1,300 − 10 %)',async()=>{
 const{env:e,body}=await(await paridad()).bodyFor(caso020());assert.equal(body.works.length,1);assert.equal(body.works[0].lines[0].arch,'superior');
 const r=await e.post('/api/v1/captura/ordenes',body);assert.equal(r.status,201,JSON.stringify(r.body));
 const d=await e.dto(r.body.order_id);assert.equal(d.works.length,1);assert.equal(d.works[0].lines.length,1);assert.equal(d.works[0].lines[0].arch,'superior');
 const q=await e.post(`/api/v1/captura/ordenes/${r.body.order_id}/cotizacion`,{context_id:e.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
 assert.equal(q.body.total,'1170.00');const f=await lineasPrecio(r.body.order_id,q.body.quote_revision);assert.equal(f.length,1);assert.equal(f[0].q,'1');assert.equal(f[0].amount,'1170.00');
});
test('CA-080 guarda sin arcada: 422 ARCADA_REQUERIDA con el texto de V-170',async()=>{
 const{env:e,body}=await(await paridad()).bodyFor(caso020());body.works[0].lines[0].arch=null;
 const r=await rechazar(e,body,422,'ARCADA_REQUERIDA');assert.equal(r.body.message,'Elija la arcada de la guarda: superior o inferior.');
});
test('CA-080 cantidad 0: 422 CANTIDAD_INVALIDA (solo el código; el texto V-176 lo cambia otra tarea)',async()=>{
 const{env:e,body}=await(await paridad()).bodyFor(caso020());
 // La guarda de CASO-020 cobra por arcada (cantidad deducida): la cantidad capturada 0 va en el trabajo.
 body.works[0].quantity='0';
 await rechazar(e,body,422,'CANTIDAD_INVALIDA');
});
test('CA-080 guarda cobrada por aparato con cantidad 0 en la línea: 422 CANTIDAD_INVALIDA',async()=>{
 const{env:e,body}=await(await paridad()).bodyFor(caso020());
 const g=await conceptoSonda(e,definicionSonda({category:'guardas',display_name:'Guarda por aparato S26 SINTÉTICA',charge_unit:'aparato',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],roles:[]}),{prices:{unico:'1300.00'}});
 const linea=lineaSonda(g,{arch:'superior',quantity:'0'}),b=cuerpoSonda(e,[{...trabajoSonda(g,linea),selected_type:'guardas'}]);
 await rechazar(e,b,422,'CANTIDAD_INVALIDA');
});
// Decisión de David (2026-10-21, D-CAP-32): la fórmula por línea es «cantidad × precio unitario = importe».
test('CA-080 la línea de la guarda lleva su fórmula: 1 × $1,170.00 = $1,170.00 (CASO-020)',async()=>{
 const{env:e,body}=await(await paridad()).bodyFor(caso020());
 const r=await e.post('/api/v1/captura/ordenes',body);assert.equal(r.status,201,JSON.stringify(r.body));
 const d=await e.dto(r.body.order_id);
 const q=await e.post(`/api/v1/captura/ordenes/${r.body.order_id}/cotizacion`,{context_id:e.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
 const l=(await owner.query('SELECT quantity::text,unit_price::text,gross_amount::text,line_amount::text,price_status,charge_unit FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,r.body.order_id,q.body.quote_revision])).rows;
 assert.equal(l.length,1,'una línea por aparato');
 assert.equal(cantidadPrecioCaptura(l[0]),'1 × $1,170.00 = $1,170.00');
});
