import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
const roles=[role('diente_repuesto',false,true),role('pilar_removible',true)];
const totalSonda=()=>conceptoSonda(env,definicionSonda({category:'removible',display_name:'Total S24 SINTÉTICA',charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'total',restoration_kind:'no_aplica',material_mode:'incluye_material',roles}),{priceSource:'total_termo'});
const placaSonda=()=>conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name:'Placa base con rodillos S24 SINTÉTICA',charge_unit:'protesis',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}),{priceSource:'placa_base_rodillos'});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(body,status,code)=>{const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const reporte=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const estados=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
const MSG_V154='Marcó dientes de las dos arcadas en una sola prótesis. ¿Son dos prótesis? Usa «Ambas» para separarlas.';
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const posiciones17=(...cuadrantes)=>cuadrantes.flatMap(q=>Array.from({length:7},(_,i)=>q*10+i+1));
async function parcial(teeth,{clasp=null,arch}={}){const item=await parcialAcrilicaSonda(env),lista=[...rep(teeth),...(clasp?[{tooth:clasp,role:'pilar_removible'}]:[])],body=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch,teeth:lista}))],{states:estados(teeth)}),made=await crearSonda(env,body);return{item,made};}

test('CA-071 dado/cuando/entonces: «ambas» son dos trabajos, uno por arcada, 2,600 + placa base 300 cada uno, total 5,800',async()=>{
 const total=await totalSonda(),placa=await placaSonda();
 const trabajo=arch=>{const principal=lineaSonda(total,{line_no:1,arch}),extra=lineaSonda(placa,{line_no:2,arch});return{...trabajoSonda(total,principal),selected_type:'removible',lines:[principal,extra]};};
 const made=await crearSonda(env,cuerpoSonda(env,[trabajo('superior'),trabajo('inferior')])),quote=await cotizarSonda(env,made.order_id);
 assert.equal(quote.total,'5800.00');
 const d=await env.dto(made.order_id);assert.equal(d.works.length,2);
 assert.deepEqual(d.works.map(w=>w.lines[0].arch).sort(),['inferior','superior']);
 for(const w of d.works){assert.equal(w.catalog_item_id,total.id);assert.equal(w.lines.length,2);const extra=w.lines.find(l=>l.line_no===2);assert.equal(extra.catalog_item_id,placa.id);assert.equal(extra.arch,w.lines[0].arch);}
 const filas=(await owner.query('SELECT p.work_id,p.line_amount::text amount FROM order_price_lines p WHERE p.laboratory_id=$1 AND p.order_id=$2 AND p.quote_revision=$3',[config.labId,made.order_id,quote.quote_revision])).rows;
 for(const w of d.works)assert.deepEqual(filas.filter(f=>f.work_id===w.work_id).map(f=>f.amount).sort(),['2600.00','300.00']);
});

test('CA-071 sin variante en la inferior: 422 CAMPO_OBLIGATORIO, no se copia la superior ni se crea orden',async()=>{
 const total=await totalSonda(),placa=await placaSonda();
 const p=lineaSonda(total,{arch:'superior'}),superior={...trabajoSonda(total,p),selected_type:'removible',lines:[p,lineaSonda(placa,{line_no:2,arch:'superior'})]};
 const inferior={...trabajoSonda(total,lineaSonda(total,{arch:'inferior'})),selected_type:'removible',catalog_item_id:null,catalog_item_version:null,lines:[]};
 const r=await rechazar(cuerpoSonda(env,[superior,inferior]),422,'CAMPO_OBLIGATORIO');
 assert.equal(r.body.message,'Falta el tipo o la variante de la prótesis inferior.'); // V-151 literal
 assert.equal(inferior.catalog_item_id,null);
});

test('CA-071 dientes de dos arcadas en una prótesis: 422 DIENTE_DE_OTRA_ARCADA (V-154), reponer 16 y 36 o gancho en la otra arcada',async()=>{
 const item=await parcialAcrilicaSonda(env);
 const r1=await rechazar(cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep([16,36])}))],{states:estados([16,36])}),422,'DIENTE_DE_OTRA_ARCADA');
 assert.equal(r1.body.message,MSG_V154);assert.equal(r1.body.work_errors[0].codigo,'DIENTE_DE_OTRA_ARCADA');assert.equal(r1.body.work_errors[0].trabajo,1);
 const r2=await rechazar(cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[...rep([16,17]),{tooth:36,role:'pilar_removible'}]}))],{states:estados([16,17])}),422,'DIENTE_DE_OTRA_ARCADA');
 assert.equal(r2.body.message,MSG_V154);
 // Contraste: las mismas arcadas separadas en dos prótesis sí se guardan.
 const sup=trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep([16,17])})),inf=trabajoSonda(item,lineaSonda(item,{arch:'inferior',teeth:rep([36,37])}));
 const made=await crearSonda(env,cuerpoSonda(env,[sup,inf],{states:estados([16,17,36,37])}));assert.equal((await env.dto(made.order_id)).works.length,2);
});

test('CA-074 totales sin dientes se guardan con tipo y arcada (superior e inferior), sin V-157 ni V-158',async()=>{
 const total=await totalSonda();
 for(const arch of['superior','inferior']){
  const made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(total,lineaSonda(total,{arch})),selected_type:'removible'}])),d=await env.dto(made.order_id);
  assert.equal(d.works[0].catalog_item_id,total.id);assert.equal(d.works[0].lines[0].arch,arch);assert.deepEqual(d.works[0].lines[0].teeth,[]);assert.equal(d.works[0].lines[0].deduced_pieces,null);
  const r=await reporte(made.order_id);assert.deepEqual(r.warnings,[]);assert.deepEqual(r.suggestions,[]);
  assert.equal((await cotizarSonda(env,made.order_id)).total,'2600.00');
 }
});

test('CA-074 14 dientes (posiciones 1 a 7 de ambos lados): V-158 sugiere total en superior e inferior sin imponerla',async()=>{
 for(const[cuadrantes,arch]of[[[1,2],'superior'],[[3,4],'inferior']]){
  const f=await parcial(posiciones17(...cuadrantes),{arch}),r=await reporte(f.made.order_id);
  const s=r.suggestions.filter(x=>x.code==='V-158');assert.equal(s.length,1);assert.equal(s[0].tipo,'sugerencia');assert.equal(s[0].mensaje,`Marcó para reponer las posiciones 1 a 7 de ambos lados de la arcada ${arch}. ¿Es una prótesis total?`);
  assert.ok(!r.warnings.some(w=>w.code==='V-159'));
  const d=await env.dto(f.made.order_id);assert.equal(d.works[0].catalog_item_id,f.item.id);assert.equal(d.works[0].lines[0].deduced_pieces,14);
 }
 const sin27=await parcial(posiciones17(1,2).filter(n=>n!==27),{arch:'superior'});assert.ok(!(await reporte(sin27.made.order_id)).suggestions.some(x=>x.code==='V-158'));
});

test('CA-074 gancho en el 18: sin sugerencia, parcial de 8 o más a 2,700 y sin V-159 (el gancho no suma)',async()=>{
 const f=await parcial(posiciones17(1,2),{clasp:18,arch:'superior'}),r=await reporte(f.made.order_id);
 assert.deepEqual(r.suggestions,[]);assert.ok(!r.warnings.some(w=>w.code==='V-159'));
 assert.equal((await cotizarSonda(env,f.made.order_id)).total,'2700.00');
 const l=(await env.dto(f.made.order_id)).works[0].lines[0];assert.equal(l.deduced_pieces,14);assert.equal(l.cell_from_pieces,8);assert.equal(l.cell_extension,'bilateral');
});

test('CA-074 el 18 marcado para reponer: sugiere total y, si queda parcial, cuenta como pieza y avisa V-159',async()=>{
 const f=await parcial([...posiciones17(1,2),18],{arch:'superior'}),r=await reporte(f.made.order_id);
 assert.ok(r.suggestions.some(x=>x.code==='V-158'));
 const w=r.warnings.filter(x=>x.code==='V-159');assert.equal(w.length,1);assert.equal(w[0].tipo,'aviso');assert.equal(w[0].mensaje,'El tercer molar 18 cuenta como pieza para el tamaño de la prótesis.');
 const d=await env.dto(f.made.order_id),l=d.works[0].lines[0];assert.equal(d.works[0].catalog_item_id,f.item.id);assert.equal(l.deduced_pieces,15);assert.equal(l.cell_from_pieces,8);
 assert.equal((await cotizarSonda(env,f.made.order_id)).total,'2700.00');
});

test('CA-074 V-159 con un tercer molar suelto (38 inferior) y V-157 en una total con dientes y gancho',async()=>{
 const f=await parcial([36,37,38],{arch:'inferior'}),r=await reporte(f.made.order_id);
 assert.ok(r.warnings.some(x=>x.code==='V-159'&&x.mensaje==='El tercer molar 38 cuenta como pieza para el tamaño de la prótesis.'));assert.ok(!r.suggestions.some(x=>x.code==='V-158'));
 const total=await totalSonda(),made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(total,lineaSonda(total,{arch:'superior',teeth:[...rep([11,21]),{tooth:26,role:'pilar_removible'}]})),selected_type:'removible'}],{states:estados([11,21])}));
 const v=(await reporte(made.order_id)).warnings.filter(x=>x.code==='V-157');assert.equal(v.length,1);assert.equal(v[0].tipo,'aviso');
 assert.equal(v[0].mensaje,'Una prótesis total no lleva ganchos ni dientes remanentes, y esta tiene diente marcado 11, diente marcado 21, gancho en 26. Revisa el tipo.');
 assert.equal((await env.dto(made.order_id)).works[0].catalog_item_id,total.id);
});
