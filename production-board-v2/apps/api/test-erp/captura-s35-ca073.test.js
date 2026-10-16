import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
// S35-T1: CA-073 (R-73, SPEC §5.7 y §7.5). CASO-019, CASO-022 y CASO-025 por API. Todo SINTÉTICO; los importes son los de la SPEC
// (§7.5, tabla de Vértice en la estructura de DP23) y coinciden con la tabla de Vértice de la SPEC.
// CASO-022: la SPEC lo cierra en 2,300 − 390 = 1,910 por el segmento de Convenio; esta sonda no fija segmento, así que cotiza la celda B 4–7 = 2,300.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const estados=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
const trabajo=(item,...lines)=>({...trabajoSonda(item,lines[0]),selected_type:'removible',lines});
const reporte=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const filas=async(id,rev)=>(await owner.query('SELECT display_name,charge_unit,quantity::text,unit_price::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no',[config.labId,id,rev])).rows;
const crear=async(item,line,teeth,extraLines=[])=>{const made=await crearSonda(env,cuerpoSonda(env,[trabajo(item,line,...extraLines)],{states:estados(teeth)})),quote=await cotizarSonda(env,made.order_id);return{made,quote,dto:await env.dto(made.order_id),line:null};};
const deduccion=(l,arch,extension,pieces)=>{assert.equal(l.deduced_arch,arch);assert.equal(l.deduced_extension,extension);assert.equal(l.deduced_pieces,pieces);};

// Parcial acrílica con las cuatro celdas activas de Vértice (B 4–7 = 2,300 incluida) y la tabla completa de rangos.
test('CASO-019 (R-73): superior, 16 y 17, unilateral, 2 piezas; celda U 1–3 = 1,500, sin aviso de extensión',async()=>{
 const item=await parcialAcrilicaSonda(env),r=await crear(item,lineaSonda(item,{arch:'superior',teeth:rep([16,17])}),[16,17]);
 const l=r.dto.works[0].lines[0];deduccion(l,'superior','unilateral',2);
 assert.equal(l.cell_extension,'unilateral');assert.equal(l.cell_from_pieces,1);assert.ok(!l.bilateral_design);
 assert.equal(r.quote.total,'1500.00');
 assert.deepEqual((await filas(r.made.order_id,r.quote.quote_revision)).map(f=>[f.charge_unit,f.line_amount]),[['protesis','1500.00']]);
 const w=(await reporte(r.made.order_id)).warnings;
 for(const code of['EXTENSION_DECLARADA_DISTINTA','ARCADA_DECLARADA_DISTINTA','V-153','V-155','V-157'])assert.ok(!w.some(x=>x.code===code),code);
});

test('CASO-019 con «diseño bilateral» (R-73, S-15): bilateral, 2 piezas, celda B 1–3 = 1,900',async()=>{
 const item=await parcialAcrilicaSonda(env),r=await crear(item,lineaSonda(item,{arch:'superior',bilateral_design:true,teeth:rep([16,17])}),[16,17]);
 const l=r.dto.works[0].lines[0];deduccion(l,'superior','bilateral',2);
 assert.equal(l.bilateral_design,true);assert.equal(l.cell_extension,'bilateral');assert.equal(l.cell_from_pieces,1);
 assert.equal(r.quote.total,'1900.00');
 assert.deepEqual((await filas(r.made.order_id,r.quote.quote_revision)).map(f=>f.line_amount),['1900.00']);
});

test('CASO-019 «como en el original» (S-14): declarado «bilateral hasta 3» sin diseño; avisa y cotiza la celda deducida U 1–3 = 1,500',async()=>{
 const item=await parcialAcrilicaSonda(env),r=await crear(item,lineaSonda(item,{arch:'superior',declared_extension:'bilateral',bilateral_design:false,teeth:rep([16,17])}),[16,17]);
 assert.equal(r.quote.total,'1500.00');
 const l=r.dto.works[0].lines[0];assert.equal(l.declared_extension,'bilateral');deduccion(l,'superior','unilateral',2);assert.equal(l.cell_extension,'unilateral');
 const aviso=(await reporte(r.made.order_id)).warnings.find(w=>w.code==='EXTENSION_DECLARADA_DISTINTA');assert.ok(aviso);
 assert.equal(aviso.mensaje,'La extensión declarada bilateral no coincide con la deducida unilateral. Se cotiza la celda deducida; revise el diseño.');
 assert.equal(aviso.tipo,'aviso');
});

test('CASO-022 (R-73): inferior, 36, 37, 45, 46 y 47, bilateral, 5 piezas; celda B 4–7 = 2,300 (los ganchos no suman)',async()=>{
 const item=await parcialAcrilicaSonda(env),dientes=[36,37,45,46,47],r=await crear(item,lineaSonda(item,{arch:'inferior',teeth:rep(dientes)}),dientes);
 const l=r.dto.works[0].lines[0];deduccion(l,'inferior','bilateral',5);
 assert.equal(l.cell_extension,'bilateral');assert.equal(l.cell_from_pieces,4,'el rango B 4–7 empieza en 4');
 assert.equal(r.quote.total,'2300.00');
 assert.deepEqual(l.teeth.map(t=>t.tooth).sort(),dientes);
 const w=(await reporte(r.made.order_id)).warnings;assert.ok(!w.some(x=>['EXTENSION_DECLARADA_DISTINTA','ARCADA_DECLARADA_DISTINTA','V-155','V-157'].includes(x.code)));
});

test('CASO-022: un gancho (35) no cambia las piezas ni la celda; sumar un diente a reponer sí (R-73: los ganchos no suman)',async()=>{
 const item=await parcialAcrilicaSonda(env),forjado=await conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name:'Gancho forjado S35T1 SINTÉTICO',charge_unit:'incluido',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[role('pilar_removible',true)]}));
 const dientes=[36,37,45,46,47],gancho=lineaSonda(forjado,{line_no:2,arch:'inferior',teeth:[{tooth:35,role:'pilar_removible'}]});
 const r=await crear(item,lineaSonda(item,{arch:'inferior',teeth:rep(dientes)}),dientes,[gancho]);
 deduccion(r.dto.works[0].lines[0],'inferior','bilateral',5);assert.equal(r.quote.total,'2300.00');
 const ocho=[36,37,38,44,45,46,47,48],s=await crear(item,lineaSonda(item,{arch:'inferior',teeth:rep(ocho)}),ocho);
 deduccion(s.dto.works[0].lines[0],'inferior','bilateral',8);assert.equal(s.quote.total,'2700.00','8 piezas: B 8+ = 2,700');
 assert.ok((await reporte(s.made.order_id)).warnings.some(w=>w.code==='V-159'),'terceros molares 38 y 48 avisan');
});

// CASO-025: la «provisional» de Vértice no separa extensión y corta en 3: 1–3 = 900; 4 o más = 1,300.
const provisional=async()=>{
 const cells=[{from:1,to:3,key:'sin_separar-1',price:'900.00'},{from:4,to:null,key:'sin_separar-4',price:'1300.00'}].map(c=>({extension:'sin_separar',from_pieces:c.from,to_pieces:c.to,active:false,charge_unit:'protesis',business_days:3,included_pieces:null,all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key:c.key}));
 const def=definicionSonda({category:'removible',display_name:'Parcial provisional autocurable S35T1 SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',cut_points:[3],separates_extension:false,removable_clinical_mode:'parcial',roles:[role('diente_repuesto',false,true),role('pilar_removible',true)],cells});
 const base=await conceptoSonda(env,def);
 for(const[key,price]of[['sin_separar-1','900.00'],['sin_separar-4','1300.00']])await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,base.id,key,price]);
 return conceptoSonda(env,{...def,cells:cells.map(c=>({...c,active:true}))},{id:base.id,revision:base.revision});
};

test('CASO-025 (R-73, R-74): superior, 11 a 17 y 21 a 25, gancho en 26; 12 piezas, celda «4 o más» = 1,300; el gancho no suma y no sugiere total',async()=>{
 const item=await provisional(),dientes=[11,12,13,14,15,16,17,21,22,23,24,25];
 const forjado=await conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name:'Gancho forjado S35T1 SINTÉTICO',charge_unit:'gancho',restoration_kind:'no_aplica',material_mode:'no_aplica',clasp_includable:true,roles:[role('pilar_removible',true)]},{}),{prices:{unico:'50.00'}});
 const gancho=lineaSonda(forjado,{line_no:2,arch:'superior',teeth:[{tooth:26,role:'pilar_removible'}]});
 const r=await crear(item,lineaSonda(item,{arch:'superior',teeth:rep(dientes)}),dientes,[gancho]);
 const l=r.dto.works[0].lines[0];deduccion(l,'superior','bilateral',12);
 assert.equal(l.cell_extension,'sin_separar');assert.equal(l.cell_from_pieces,4,'celda «4 o más»');
 assert.equal(r.quote.total,'1300.00');
 const f=await filas(r.made.order_id,r.quote.quote_revision);assert.equal(f.length,1,JSON.stringify(f));assert.deepEqual([f[0].charge_unit,f[0].line_amount],['protesis','1300.00']);
 const rep1=await reporte(r.made.order_id);
 assert.ok(!JSON.stringify(rep1).includes('V-158'),'no sugiere total: 27 y 17 no están completos y 26 lleva gancho');
 for(const code of['V-153','V-155','V-157','ARCADA_DECLARADA_DISTINTA','EXTENSION_DECLARADA_DISTINTA'])assert.ok(!rep1.warnings.some(w=>w.code===code),code);
});

test('CASO-025: 1 a 3 piezas cotiza la celda hermana (900) y la diferencia con «4 o más» es solo el conteo de dientes repuestos',async()=>{
 const item=await provisional(),tres=[11,12,13],r=await crear(item,lineaSonda(item,{arch:'superior',teeth:rep(tres)}),tres);
 deduccion(r.dto.works[0].lines[0],'superior','unilateral',3);assert.equal(r.dto.works[0].lines[0].cell_from_pieces,1);assert.equal(r.quote.total,'900.00');
});
