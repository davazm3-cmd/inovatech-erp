import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,fuenteElementos}from'./captura-paridad-clinica-builder.mjs';
import{ordenBoca}from'../../../shared/captura-odontograma.mjs';
import{prepararParidad70}from'./captura-paridad-clinica-api-70-fixture.mjs';
import{casosReferencia}from'./captura-paridad-clinica-api-70-casos.mjs';
// S28-T2: cotejo por API de CA-092, CA-093, CA-094, CA-095 y CA-098 contra la SPEC. Datos SINTÉTICOS (catálogo de ejemplo Vértice).
// Las pruebas de CA-098 cambian políticas compartidas (precio por segmento, segmentos, lista del cliente): van al final, en un grupo aislado.
// Lo que depende de pantalla (el texto «incluido en Provisional PMMA fresado» del desglose) no se cotea aquí: solo la anotación guardada.
let app,http,admin,env,paridad;
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(e,body,status,code)=>{const antes=await nOrdenes(),r=await e.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'una orden rechazada no se guarda');return r;};
const filas=async id=>(await owner.query(`SELECT display_name,line_kind,charge_unit,quantity::text q,unit_price::text unit_price,line_amount::text amount,price_key,price_origin,price_list_id,list_unit_price::text list_price
 FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=(SELECT max(quote_revision) FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2) ORDER BY line_no`,[config.labId,id])).rows;
const corona=()=>conceptoSonda(env,definicionSonda({display_name:'Corona S28 SINTÉTICA',material_mode:'pide_material'}),{priceSource:'corona'});
const material=(code,name)=>conceptoSonda(env,definicionSonda({display_name:name,concept_class:'material',roles:[]}),{priceSource:code});
const dientes=(lista,papel='unidad')=>lista.map(tooth=>({tooth,role:papel}));

// ------------------------------------------------------------------ CA-092 (R-92 · S-36 · V-163 · V-181)
test('CA-092 CASO-043: corona en 13 a 17 cobra 5 contadas en el odontograma (6,500); enviar cantidad se rechaza con CANTIDAD_DEDUCIDA',async()=>{
 const principal=await corona(),zirconia=await material('zirconia_monolitica','Zirconia monolítica S28 SINTÉTICA');
 const linea=extra=>lineaSonda(principal,{arch:'superior',teeth:dientes([13,14,15,16,17]),material_item_id:zirconia.id,material_item_version:zirconia.revision,...extra});
 const r=await rechazar(env,cuerpoSonda(env,[trabajoSonda(principal,linea({quantity:'5'}))]),422,'CANTIDAD_DEDUCIDA');
 assert.match(r.body.message,/dientes marcados \(5\)/,'el mensaje dice cuántos dientes cuentan');
 await rechazar(env,cuerpoSonda(env,[trabajoSonda(principal,linea({quantity:'3'}))]),422,'CANTIDAD_DEDUCIDA');
 const hecha=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(principal,linea())])),cot=await cotizarSonda(env,hecha.order_id);
 assert.equal(Number(cot.total),6500);
 const f=await filas(hecha.order_id);assert.equal(f.length,2);
 const c=f.find(x=>x.line_kind==='concepto'),m=f.find(x=>x.line_kind==='material');
 assert.deepEqual([c.q,c.unit_price,c.amount],['5','400.00','2000.00']);assert.deepEqual([m.q,m.unit_price,m.amount],['5','900.00','4500.00']);
});
test('CA-092 concepto por cantidad: cantidad 0 se rechaza con CANTIDAD_INVALIDA; 1.5 y otros formatos se rechazan nombrando el campo, sin redondear ni guardar',async()=>{
 const item=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad S28 SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}),{prices:{unico:'100.00'}});
 await rechazar(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'0',teeth:[{tooth:11,role:'unidad'}]}))]),422,'CANTIDAD_INVALIDA');
 for(const quantity of['1.5','1,5','-1','']){
  const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity,teeth:[{tooth:11,role:'unidad'}]}))]));
  assert.ok(r.status>=400&&r.status<500,JSON.stringify(r.body));
  assert.ok(r.body.code==='CANTIDAD_INVALIDA'||r.body.work_errors?.some(e=>e.campo==='works[0].lines[0].quantity'||e.codigo==='CANTIDAD_INVALIDA'),'el rechazo señala la cantidad: '+JSON.stringify(r.body));
  assert.equal(await nOrdenes(),antes,'no se guarda ni se redondea a 1 o 2');
 }
 const valida=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'2',teeth:[{tooth:11,role:'unidad'}]}))]));
 assert.equal((await env.dto(valida.order_id)).works[0].lines[0].quantity,'2');
});
test('CA-092 / V-181: el concepto por cantidad con 1.5 se rechaza con 422 CANTIDAD_INVALIDA y el texto literal',async()=>{
 const item=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad S28 decimal SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}),{prices:{unico:'100.00'}});
 const r=await rechazar(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'1.5',teeth:[{tooth:11,role:'unidad'}]}))]),422,'CANTIDAD_INVALIDA');
 assert.match(r.body.message,/^Cantidad de «.+»: escriba un número entero mayor que cero/);
});
test('CA-092 el rechazo de cantidad 0 nombra el campo (trabajo y línea)',async()=>{
 const item=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad S28 campo SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}),{prices:{unico:'100.00'}});
 const r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'0',teeth:[{tooth:11,role:'unidad'}]}))]));
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.ok(r.body.work_errors?.some(e=>e.codigo==='CANTIDAD_INVALIDA'&&e.trabajo===1&&e.linea===1),JSON.stringify(r.body));
});

// ------------------------------------------------------------------ CA-093 (R-93 · §7.10)
let incluido,pmma,ordenPmma;
test('CA-093 la lista rechaza el precio de un concepto «incluido» (API) y el disparador lo repite (SQL directo)',async()=>{
 incluido=await conceptoSonda(env,definicionSonda({display_name:'Material de provisional (incluido en el tratamiento) S28 SINTÉTICO',concept_class:'material',charge_unit:'incluido',roles:[]}));
 const r=await http.post(admin,'/api/v1/captura/precios',{price_list_id:env.list,catalog_item_id:incluido.id,price_key:'unico',expected_revision:'0',price:'10.00',zero_declared:false,zero_reason:null,reason:'Precio a un incluido SINTÉTICO'});
 assert.ok(r.status>=400&&r.status<500,JSON.stringify(r.body));assert.ok(['PRECIO_NO_PERMITIDO','PRECIO_INCLUIDO'].includes(r.body.code),JSON.stringify(r.body));
 await assert.rejects(owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,incluido.id,'unico','10.00']),/PRECIO_INCLUIDO|PRECIO_NO_PERMITIDO/);
 assert.equal((await owner.query('SELECT count(*)::int n FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=$2',[config.labId,incluido.id])).rows[0].n,0,'no queda ningún precio del incluido');
});
test('CA-093 CASO-007: dos provisionales PMMA (37 y 45) con material incluido cotizan 900 + urgencia 30 % = 1,170 sin cobrar el incluido',async()=>{
 pmma=await conceptoSonda(env,definicionSonda({display_name:'Provisional PMMA fresado S28 SINTÉTICO',material_mode:'pide_material',restoration_kind:'provisional'}),{priceSource:'provisional_pmma'});
 const linea=lineaSonda(pmma,{arch:'inferior',teeth:dientes([37,45]),restoration_kind:'provisional',material_item_id:incluido.id,material_item_version:incluido.revision});
 const hecha=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(pmma,linea),urgent:true}]));ordenPmma=hecha.order_id;
 const d=await env.dto(ordenPmma),w=d.works[0];
 const u=await env.post(`/api/v1/captura/ordenes/${ordenPmma}/urgencia`,{context_id:env.context,expected_revision:w.admin_revision,work_id:w.work_id,pct:'30',reason:'Urgencia del 30 % de CASO-007 SINTÉTICA'});
 assert.equal(u.status,200,JSON.stringify(u.body));
 const cot=await cotizarSonda(env,ordenPmma);assert.equal(Number(cot.total),1170);
 const f=await filas(ordenPmma);assert.equal(f.length,1,'el incluido no es línea de precio');
 assert.deepEqual([f[0].line_kind,f[0].q,f[0].unit_price,f[0].amount],['concepto','2','450.00','900.00']);
 const trabajo=(await owner.query('SELECT urgency_pct::text pct,urgency_base::text base,urgency_amount::text amount,total::text total,included_annotations FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,ordenPmma])).rows[0];
 assert.deepEqual([Number(trabajo.pct),Number(trabajo.base),Number(trabajo.amount),Number(trabajo.total)],[30,900,270,1170]);
 assert.equal(trabajo.included_annotations.length,1,'el incluido queda anotado');
 assert.equal(trabajo.included_annotations[0].unidad,'incluido');assert.equal(trabajo.included_annotations[0].concepto_id,incluido.id);
});
test('CA-093 el descuento sobre el concepto «incluido» se rechaza (la línea no existe como cobro)',async()=>{
 const d=await env.dto(ordenPmma),linea=d.works[0].lines[0];
 const r=await env.post(`/api/v1/captura/ordenes/${ordenPmma}/comercial`,{context_id:env.context,expected_revision:'0',work_line_key:linea.line_key,line_kind:'material',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:'otro',reason:'Descuento a un incluido SINTÉTICO'});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'LINEA_INEXISTENTE');
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,ordenPmma])).rows[0].n,0,'no se guardó ningún descuento');
});

// ------------------------------------------------------------------ CA-094 (R-94 · S-04 · S-24 · S-25)
test('CA-094 CASO-001 con los 11 elementos enviados de Vértice sigue en 1,550 y no abre líneas de cobro',async()=>{
 const principal=await conceptoSonda(env,definicionSonda({display_name:'Incrustación S28 SINTÉTICA',material_mode:'pide_material'}),{priceSource:'incrustacion'}),disilicato=await material('disilicato_maquillado','Disilicato S28 SINTÉTICO');
 const items=[];for(const e of fuenteElementos){if(e.codigo==='otro'){items.push({kind:'otro',other_text:'Otro S28 SINTÉTICO'});continue;}
  const code='s28-'+e.codigo,r=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code,label:e.nombre,description:null,attributes:{tipos_trabajo:['fija'],avisar_si_falta_en:[]}});
  assert.equal(r.status,201,JSON.stringify(r.body));items.push({kind:'catalogo',item_code:code});}
 assert.equal(items.length,11);
 const linea=lineaSonda(principal,{arch:'superior',teeth:dientes([17]),material_item_id:disilicato.id,material_item_version:disilicato.revision});
 const hecha=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(principal,linea)],{items})),cot=await cotizarSonda(env,hecha.order_id);
 assert.equal(Number(cot.total),1550);assert.equal((await env.dto(hecha.order_id)).sent_items.length,11);
 const f=await filas(hecha.order_id);assert.equal(f.length,2);assert.deepEqual(new Set(f.map(x=>x.line_kind)),new Set(['concepto','material']));
});
test('CA-094 una prueba del catálogo no admite precio: se rechaza y no se crea',async()=>{
 const n=async()=>(await owner.query("SELECT count(*)::int n FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='pruebas'",[config.labId])).rows[0].n,antes=await n();
 for(const precio of['100.00',100,'0.00']){
  const r=await env.post('/api/v1/configuracion/catalogos/pruebas',{label:'Prueba con precio S28 SINTÉTICA',description:null,attributes:{tipos_trabajo:['fija'],precio}});
  assert.ok(r.status>=400&&r.status<500,JSON.stringify(r.body));
 }
 assert.equal(await n(),antes);
 assert.equal((await owner.query("SELECT count(*)::int n FROM price_list_items p JOIN tech_catalog_items t ON t.id=p.catalog_item_id WHERE t.laboratory_id=$1 AND t.catalog_key='pruebas'",[config.labId])).rows[0].n,0);
});
// S-24: la SPEC (nota de la tabla de paridad) aclara que PRUEBA_CON_PRECIO no llega a ser un error de la orden: el catálogo de pruebas no tiene precio (R-94); el rechazo del atributo basta.
test('CA-094 CASO-010: coronas en 13 y 16 con 14 y 15 Ausentes suman 2,200; la corona en el 14 se bloquea',async()=>{
 const principal=await corona(),metal=await material('metal_porcelana','Metal-porcelana S28 SINTÉTICO');
 const cuerpo=unidades=>cuerpoSonda(env,[trabajoSonda(principal,lineaSonda(principal,{arch:'superior',teeth:dientes(unidades),material_item_id:metal.id,material_item_version:metal.revision}))],{states:[14,15].map(tooth=>({tooth,state:'ausente'}))});
 await rechazar(env,cuerpo([13,14,16]),422,'ESTADO_PAPEL_IMPOSIBLE');
 const hecha=await crearSonda(env,cuerpo([13,16])),cot=await cotizarSonda(env,hecha.order_id);
 assert.equal(Number(cot.total),2200);const f=await filas(hecha.order_id);
 assert.deepEqual(f.map(x=>[x.line_kind,x.q,x.amount]).sort(),[['concepto','2','800.00'],['material','2','1400.00']]);
});
test('CA-094 cambiar tipo de póntico, de pilar, conectores o color no cambia ningún importe',async()=>{
 const puente=await conceptoSonda(env,definicionSonda({display_name:'Puente S28 SINTÉTICO',charge_unit:'papel_puente',material_mode:'pide_material',roles:[role('pilar_puente',true),role('pontico',false,true)]}),{prices:{pilar_puente:'450.00',pontico:'450.00'}}),zirconia=await material('zirconia_monolitica','Zirconia puente S28 SINTÉTICA');
 const boca=ordenBoca([46,47,48]),conectores=[{tooth_a:boca[0],tooth_b:boca[1]},{tooth_a:boca[1],tooth_b:boca[2]}],orden=n=>boca.indexOf(n)+1;
 const hacer=async({pontico,pilar,conectores:c=conectores,color={}})=>{
  const dientesPuente=[{tooth:46,role:'pilar_puente',mouth_order:orden(46),abutment_type:pilar,...color},{tooth:47,role:'pontico',mouth_order:orden(47),pontic_type:pontico,...color},{tooth:48,role:'pilar_puente',mouth_order:orden(48),abutment_type:pilar,...color}];
  const hecha=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(puente,lineaSonda(puente,{arch:'inferior',teeth:dientesPuente,connectors:c,material_item_id:zirconia.id,material_item_version:zirconia.revision}))],{states:[{tooth:47,state:'ausente'}]}));
  const cot=await cotizarSonda(env,hecha.order_id);return{total:Number(cot.total),filas:(await filas(hecha.order_id)).map(x=>[x.line_kind,x.price_key,x.q,x.unit_price,x.amount])};
 };
 const base=await hacer({pontico:'anatomico',pilar:'corona_completa'});
 assert.equal(base.total,4050,'2 pilares + 1 póntico a 450 y 3 piezas de zirconia a 900');
 for(const variante of[{pontico:'reducido',pilar:'corona_completa'},{pontico:'prensado',pilar:'cofia'},{pontico:'anatomico',pilar:'cofia'},{pontico:'anatomico',pilar:'corona_completa',color:{shade_other:'Color S28 SINTÉTICO'}}])
  assert.deepEqual(await hacer(variante),base,JSON.stringify(variante));
});

// ------------------------------------------------------------------ CA-095 (R-95)
test('CA-095 CASO-001 sin segmento ni precio especial: incrustación 250 y disilicato maquillado 1,300 de la lista predeterminada con origen «lista»',async()=>{
 const principal=await conceptoSonda(env,definicionSonda({display_name:'Incrustación S28 lista SINTÉTICA',material_mode:'pide_material'}),{priceSource:'incrustacion'}),disilicato=await material('disilicato_maquillado','Disilicato S28 lista SINTÉTICO');
 const hecha=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(principal,lineaSonda(principal,{arch:'superior',teeth:dientes([17]),material_item_id:disilicato.id,material_item_version:disilicato.revision}))])),cot=await cotizarSonda(env,hecha.order_id);
 assert.equal(Number(cot.total),1550);const f=await filas(hecha.order_id);
 const c=f.find(x=>x.line_kind==='concepto'),m=f.find(x=>x.line_kind==='material');
 assert.deepEqual([c.unit_price,c.price_origin,c.price_list_id,c.list_price],['250.00','lista',env.list,'250.00']);
 assert.deepEqual([m.unit_price,m.price_origin,m.price_list_id,m.list_price],['1300.00','lista',env.list,'1300.00']);
 assert.equal((await owner.query('SELECT is_default FROM price_lists WHERE laboratory_id=$1 AND id=$2',[config.labId,env.list])).rows[0].is_default,true);
});

// ------------------------------------------------------------------ CA-098 (R-98 · S-11) · GRUPO AISLADO: cambia políticas compartidas
// Activa «precio por segmento» y crea los segmentos «Convenio clínicas» y «Maquila laboratorios» (prepararParidad70), asigna Convenio al
// cliente de DOC-04 y le crea una lista propia con la zirconia especial. Por eso va al final: lo que corra después ve el precio por segmento activo.
test('CA-098 CASO-008 Convenio: zirconia especial de 850 da 3 × 850 + 3 × 410 = 3,780; en la línea especial no rige la regla ni la excepción del segmento',async()=>{
 paridad=await prepararParidad70(http,admin,await sesion('logistica'));
 const caso=casosReferencia.find(c=>c.id==='CASO-008');assert.ok(caso);
 const{env:e,body}=await paridad.bodyFor(caso);
 const hecha=await crearSonda(e,body),sin=await cotizarSonda(e,hecha.order_id);
 assert.equal(Number(sin.total),3660,'antes del especial: 3 × 810 (regla −10 % a la decena) + 3 × 410');
 const linea=body.works[0].lines[0],zirconia=linea.material_item_id;assert.ok(zirconia);
 const perfil=(await owner.query('SELECT p.segment_id,s.price_list_id seg_list,s.discount_pct::text pct FROM customer_profiles p JOIN customer_segments s ON(s.laboratory_id,s.id)=(p.laboratory_id,p.segment_id) WHERE p.laboratory_id=$1 AND p.customer_id=$2',[config.labId,e.customer_id])).rows[0];
 assert.ok(perfil,'DOC-04 pertenece al segmento Convenio');assert.equal(Number(perfil.pct),10);
 // Excepción del segmento sobre la zirconia (700): no debe tocar la línea con precio especial.
 let listaSegmento=perfil.seg_list;if(!listaSegmento){listaSegmento=randomUUID();await owner.query('INSERT INTO price_lists(laboratory_id,id,code,name)VALUES($1,$2,$3,$4)',[config.labId,listaSegmento,'seg_'+listaSegmento.slice(0,8),'Lista de segmento SINTÉTICA']);await owner.query('UPDATE customer_segments SET price_list_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,perfil.segment_id,listaSegmento]);}
 await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,listaSegmento,zirconia,'unico','700.00']);
 const especial=randomUUID();await owner.query('INSERT INTO price_lists(laboratory_id,id,code,name)VALUES($1,$2,$3,$4)',[config.labId,especial,'esp_'+especial.slice(0,8),'Lista del cliente SINTÉTICA']);
 await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,especial,zirconia,'unico','850.00']);
 await owner.query('UPDATE customer_profiles SET price_list_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,e.customer_id,especial]);
 const d=await e.dto(hecha.order_id),r=await e.post(`/api/v1/captura/ordenes/${hecha.order_id}/cotizacion`,{context_id:e.context,expected_revision:d.admin_revision,kind:'recotizacion',reason:'Precio especial de zirconia SINTÉTICO'});
 assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(Number(r.body.total),3780);
 const f=await filas(hecha.order_id),m=f.find(x=>x.line_kind==='material'),p=f.find(x=>x.line_kind==='concepto');
 assert.deepEqual([m.q,m.unit_price,m.amount,m.price_origin],['3','850.00','2550.00','especial'],'la zirconia especial no recibe regla ni excepción');
 assert.deepEqual([p.q,p.unit_price,p.amount,p.price_origin],['3','410.00','1230.00','segmento'],'el puente conserva la regla del segmento');
});
