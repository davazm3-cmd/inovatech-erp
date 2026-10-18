import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda,fuenteCatalogo}from'./captura-paridad-clinica-builder.mjs';
import{ordenBoca}from'../../../shared/captura-odontograma.mjs';
// S25-T4: CA-065 (R-65, SPEC §5.7), CA-068 (R-68, §7.3) y CA-069 (R-69, §7.4). Todo SINTÉTICO: los importes son los de la SPEC
// y de tests/oraculo/vertice (fuenteCatalogo); ningún concepto sale de semillas.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false,implant=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:implant});
const rolesRemovible=[role('diente_repuesto',false,true),role('pilar_removible',true)];
const estados=(teeth,state='ausente')=>teeth.map(tooth=>({tooth,state}));
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const precio=code=>`${fuenteCatalogo(code).precio}.00`;
const reporte=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const filas=async(id,rev)=>(await owner.query(`SELECT line_no,line_kind,material_for_line_no,display_name,charge_unit,quantity::text,unit_price::text,line_amount::text,price_status,work_line_key
  FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no`,[config.labId,id,rev])).rows;
const trabajo=(item,tipo,...lines)=>({...trabajoSonda(item,lines[0]),selected_type:tipo,lines});
const buscar=async(category,q)=>{const r=await http.raw(admin,{url:`/api/v1/captura/catalogo?category=${category}&q=${encodeURIComponent(q)}`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.items.map(i=>i.definition.display_name);};
const gancho=()=>conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name:'Gancho de alambre forjado S25T4 SINTÉTICO',charge_unit:'incluido',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[role('pilar_removible',true)]}));
const totalSonda=(display_name,source)=>conceptoSonda(env,definicionSonda({category:'removible',display_name,charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'total',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[]}),{priceSource:source});
const guarda=(display_name,source,patch={})=>conceptoSonda(env,definicionSonda({category:'guardas',display_name,charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],roles:[],...patch}),{priceSource:source});
const aparato=(display_name,source)=>conceptoSonda(env,definicionSonda({category:'ortodoncia',display_name,charge_unit:'aparato',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[]}),{priceSource:source});
const servicio=(display_name,source,charge_unit)=>conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name,charge_unit,material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{priceSource:source});
const crearYCotizar=async body=>{const made=await crearSonda(env,body),quote=await cotizarSonda(env,made.order_id);return{made,quote,dto:await env.dto(made.order_id)};};

// ---------------------------------------------------------------- CA-065 · Removible con tamaño (CASO-019)
test('CA-065 CASO-019: removible con celda, deducción y diseño bilateral en la línea principal, dientes diente_repuesto',async()=>{
 const item=await parcialAcrilicaSonda(env);
 // Como viene (unilateral, 2 piezas, 16 y 17 superiores) = U 1-3 = 1,500
 const uni=await crearYCotizar(cuerpoSonda(env,[trabajo(item,'removible',lineaSonda(item,{arch:'superior',teeth:rep([16,17])}))],{states:estados([16,17])}));
 assert.equal(uni.quote.total,'1500.00');
 const l=uni.dto.works[0].lines[0];
 assert.equal(uni.dto.works[0].catalog_item_id,item.id);
 assert.equal(l.arch,'superior');assert.equal(l.cell_extension,'unilateral');assert.equal(l.cell_from_pieces,1);
 assert.equal(l.deduced_arch,'superior');assert.equal(l.deduced_extension,'unilateral');assert.equal(l.deduced_pieces,2);
 assert.ok(!l.bilateral_design);
 assert.deepEqual(l.teeth.map(t=>[t.tooth,t.role]).sort(),[[16,'diente_repuesto'],[17,'diente_repuesto']]);
 const f=await filas(uni.made.order_id,uni.quote.quote_revision);assert.deepEqual(f.map(x=>x.line_amount),['1500.00']);
 // Con «diseño bilateral» (S-15): B hasta 3 = 1,900, la celda y el diseño van en la misma línea principal
 const bi=await crearYCotizar(cuerpoSonda(env,[trabajo(item,'removible',lineaSonda(item,{arch:'superior',teeth:rep([16,17]),bilateral_design:true}))],{states:estados([16,17])}));
 assert.equal(bi.quote.total,'1900.00');
 const b=bi.dto.works[0].lines[0];assert.equal(b.bilateral_design,true);assert.equal(b.cell_extension,'bilateral');assert.equal(b.cell_from_pieces,1);
 assert.equal(b.deduced_extension,'bilateral','con diseño bilateral la deducción de la línea ya es bilateral');assert.equal(b.deduced_pieces,2);
});

test('CA-065 removible: cada gancho es una línea extra (unidad «incluido») con papel pilar_removible',async()=>{
 const item=await parcialAcrilicaSonda(env),g=await gancho();
 const principal=lineaSonda(item,{arch:'superior',teeth:rep([16,17])}),extra=lineaSonda(g,{line_no:2,arch:'superior',teeth:[{tooth:15,role:'pilar_removible'}]});
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(item,'removible',principal,extra)],{states:estados([16,17])}));
 const lines=r.dto.works[0].lines;assert.equal(lines.length,2);
 assert.equal(lines[1].catalog_item_id,g.id);assert.deepEqual(lines[1].teeth.map(t=>[t.tooth,t.role]),[[15,'pilar_removible']]);
 assert.deepEqual(lines[0].teeth.map(t=>t.tooth).sort(),[16,17],'el gancho no es diente repuesto de la línea principal');
 assert.equal(lines[1].charge_unit??'incluido','incluido');
 const f=await filas(r.made.order_id,r.quote.quote_revision);
 assert.deepEqual(f.map(x=>[x.charge_unit,x.line_amount]),[['protesis','1500.00']]);assert.equal(r.quote.total,'1500.00');
});

// ---------------------------------------------------------------- CA-065 · Total (CASO-009)
test('CA-065 CASO-009: total = concepto y arcada, sin dientes; 3,200',async()=>{
 const total=await totalSonda('Total en acrílico de alto impacto S25T4 SINTÉTICO','total_alto_impacto');
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(total,'removible',lineaSonda(total,{arch:'superior'}))]));
 assert.equal(r.quote.total,'3200.00');
 const w=r.dto.works[0],l=w.lines[0];assert.equal(w.catalog_item_id,total.id);assert.equal(l.arch,'superior');assert.deepEqual(l.teeth,[]);
 assert.equal(l.cell_extension??null,null);assert.equal(l.deduced_pieces??null,null);
 assert.deepEqual((await reporte(r.made.order_id)).warnings,[]);
});

// ---------------------------------------------------------------- CA-065 · Guardas (CASO-046 «ambas», doble arcada)
test('CA-065 CASO-046 en «ambas»: dos trabajos, uno por arcada, 1,800 + 1,800 = 3,600',async()=>{
 const g=await guarda('Férula de descarga fresada en PMMA S25T4 SINTÉTICA','ferula_fresada');
 const un=await crearYCotizar(cuerpoSonda(env,[trabajo(g,'guardas',lineaSonda(g,{arch:'superior'}))]));
 assert.equal(un.quote.total,'1800.00');assert.equal(un.dto.works.length,1);
 const dos=await crearYCotizar(cuerpoSonda(env,['superior','inferior'].map(arch=>trabajo(g,'guardas',lineaSonda(g,{arch})))));
 assert.equal(dos.quote.total,'3600.00');assert.equal(dos.dto.works.length,2);
 assert.deepEqual(dos.dto.works.map(w=>w.lines.length),[1,1]);assert.deepEqual(dos.dto.works.map(w=>w.lines[0].arch).sort(),['inferior','superior']);
 const f=await filas(dos.made.order_id,dos.quote.quote_revision);assert.deepEqual(f.map(x=>x.line_amount),['1800.00','1800.00']);
});

test('CA-065 concepto de doble arcada: un solo trabajo con arcada «ambas» y su propio precio',async()=>{
 // Precio propio SINTÉTICO (la SPEC no fija un importe para el concepto de doble arcada): 3,000.
 const doble=await conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda doble arcada S25T4 SINTÉTICA',charge_unit:'aparato',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:true,coverages:[],roles:[]}),{prices:{unico:'3000.00'}});
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(doble,'guardas',lineaSonda(doble,{arch:'ambas',quantity:'1'}))]));
 assert.equal(r.dto.works.length,1);assert.equal(r.dto.works[0].lines[0].arch,'ambas');
 const f=await filas(r.made.order_id,r.quote.quote_revision);assert.equal(f.length,1);
 assert.equal(r.quote.total,'3000.00','«ambas» en doble arcada cuenta uno, a su propio precio');
});

// ---------------------------------------------------------------- CA-065 · Ortodoncia (CASO-048)
test('CA-065 CASO-048: ortodoncia = concepto y cantidad entera; 1 × 900, 2 × 900 = 1,800',async()=>{
 const hawley=await aparato('Placa Hawley con tornillo de expansión S25T4 SINTÉTICA','hawley_tornillo');
 const uno=await crearYCotizar(cuerpoSonda(env,[trabajo(hawley,'ortodoncia',lineaSonda(hawley,{quantity:'1'}))]));
 assert.equal(uno.quote.total,'900.00');assert.equal(uno.dto.works[0].lines[0].quantity,'1');assert.deepEqual(uno.dto.works[0].lines[0].teeth,[]);
 const dos=await crearYCotizar(cuerpoSonda(env,[trabajo(hawley,'ortodoncia',lineaSonda(hawley,{quantity:'2'}))]));
 assert.equal(dos.quote.total,'1800.00');
 const antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const frac=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajo(hawley,'ortodoncia',lineaSonda(hawley,{quantity:'1.5'}))]));
 assert.equal(frac.status,422,JSON.stringify(frac.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);
});

// ---------------------------------------------------------------- CA-065 · Servicios (CASO-033 externo)
test('CA-065 servicios: concepto y arcadas (modelo impreso por arcada: una arcada 350, «ambas» 700)',async()=>{
 const modelo=await servicio('Modelo impreso 3D S25T4 SINTÉTICO','modelo_impreso','arcada');
 const una=await crearYCotizar(cuerpoSonda(env,[trabajo(modelo,'servicios',lineaSonda(modelo,{arch:'superior'}))]));
 assert.equal(una.quote.total,'350.00');assert.equal(una.dto.works[0].lines[0].arch,'superior');
 const ambas=await crearYCotizar(cuerpoSonda(env,[trabajo(modelo,'servicios',lineaSonda(modelo,{arch:'ambas'}))]));
 assert.equal(ambas.quote.total,'700.00');
});

test('CA-065 CASO-033 (Convenio, 350 − 250 = 100): fuente externa de CA-000, no se prueba aquí',{skip:'externa: CASO-033 depende del segmento Convenio y del descuento de línea (CA-088/CA-000)'},()=>{});

// ---------------------------------------------------------------- CA-068 · Puente provisional
test('CA-068 forma (b) CASO-003: puente genérico 8 × 450 = 3,600 + material de provisional «incluido»; la línea dice «provisional»',async()=>{
 const puente=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Puente (por unidad) S25T4 SINTÉTICO',charge_unit:'unidad_puente',material_mode:'pide_material',restoration_kind:'ambas',roles:[role('pilar_puente',true),role('pontico',false,true)]}),{priceSource:'puente'});
 const material=await conceptoSonda(env,definicionSonda({category:'fija',concept_class:'material',display_name:'Material de provisional (incluido) S25T4 SINTÉTICO',charge_unit:'incluido',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}));
 const dientes=ordenBoca([15,14,13,12,11,21,22,23]),teeth=dientes.map((tooth,i)=>({tooth,role:'pilar_puente',mouth_order:i+1}));
 const linea=lineaSonda(puente,{arch:'superior',teeth,restoration_kind:'provisional',material_item_id:material.id,material_item_version:material.revision,connectors:teeth.slice(1).map((t,i)=>({tooth_a:teeth[i].tooth,tooth_b:t.tooth}))});
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(puente,'fija',linea)]));
 assert.equal(r.quote.total,'3600.00');
 const l=r.dto.works[0].lines[0];assert.equal(l.restoration_kind,'provisional');assert.equal(l.material_item_id,material.id);
 const f=await filas(r.made.order_id,r.quote.quote_revision);
 const pr=f.find(x=>x.line_kind==='concepto'),mt=f.find(x=>x.line_kind==='material');
 assert.equal(pr.quantity,'8');assert.equal(pr.unit_price,'450.00');assert.equal(pr.line_amount,'3600.00');
 console.log('CA-068 (b) filas:',JSON.stringify(f));assert.equal(f.length,1,'el material «incluido» no genera importe ni fila de precio; consta en la línea (material_item_id)');assert.equal(mt,undefined);
 console.log('CA-068 (b) filas:',JSON.stringify(f));
});

test('CA-068 forma (a) con concepto propio: unidades × precio, sin material aparte',async()=>{
 const propio=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Puente provisional (incluye material) (ejemplo) S25T4 SINTÉTICO',charge_unit:'unidad_puente',material_mode:'incluye_material',restoration_kind:'provisional',roles:[role('pilar_puente',true),role('pontico',false,true)]}),{prices:{unico:'450.00'}});
 const dientes=ordenBoca([15,14,13,12,11,21,22,23]),teeth=dientes.map((tooth,i)=>({tooth,role:'pilar_puente',mouth_order:i+1}));
 const linea=lineaSonda(propio,{arch:'superior',teeth,restoration_kind:'provisional',connectors:teeth.slice(1).map((t,i)=>({tooth_a:teeth[i].tooth,tooth_b:t.tooth}))});
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(propio,'fija',linea)]));
 assert.equal(r.quote.total,'3600.00');
 const f=await filas(r.made.order_id,r.quote.quote_revision);
 assert.equal(f.length,1,'sin línea de material aparte');assert.equal(f[0].line_kind,'concepto');assert.equal(f[0].quantity,'8');assert.equal(f[0].line_amount,'3600.00');
 assert.equal(r.dto.works[0].lines[0].material_item_id??null,null);assert.equal(r.dto.works[0].lines[0].restoration_kind,'provisional');
 // 9 unidades (CASO-028): 9 × 450 = 4,050
 const nueve=ordenBoca([15,14,13,12,11,21,22,23,24]).map((tooth,i)=>({tooth,role:'pilar_puente',mouth_order:i+1}));
 const r9=await crearYCotizar(cuerpoSonda(env,[trabajo(propio,'fija',lineaSonda(propio,{arch:'superior',teeth:nueve,restoration_kind:'provisional',connectors:nueve.slice(1).map((t,i)=>({tooth_a:nueve[i].tooth,tooth_b:t.tooth}))}))]));
 assert.equal(r9.quote.total,'4050.00');
});

// ---------------------------------------------------------------- CA-069 · Implantes
const conceptosImplante=async()=>{
 const puente=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Puente sobre implantes S25T4 SINTÉTICO',charge_unit:'unidad_puente',material_mode:'no_aplica',restoration_kind:'definitiva',implant_data_policy:'aviso',retention:'atornillada_directa',roles:[role('pilar_puente',true,false,true),role('pontico',false,true)]}),{prices:{unico:'1200.00'}});
 const corona=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante atornillada S25T4 SINTÉTICA',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',implant_data_policy:'aviso',retention:'atornillada_directa',roles:[role('unidad',false,false,true)]}),{priceSource:'corona_implante_atornillada'});
 const zirconia=await conceptoSonda(env,definicionSonda({category:'implante',concept_class:'material',display_name:'Zirconia monolítica S25T4 SINTÉTICA (Implantes)',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{priceSource:'zirconia_monolitica'});
 return{puente,corona,zirconia};
};
test('CA-069: puente 34 Implante, 35 Ausente, 36 Implante en Implantes se guarda sin avisos',async()=>{
 const{puente}=await conceptosImplante();
 const teeth=[{tooth:34,role:'pilar_puente',mouth_order:1},{tooth:35,role:'pontico',mouth_order:2},{tooth:36,role:'pilar_puente',mouth_order:3}];
 const linea=lineaSonda(puente,{arch:'inferior',teeth,connectors:[{tooth_a:34,tooth_b:35},{tooth_a:35,tooth_b:36}]});
 const body=cuerpoSonda(env,[trabajo(puente,'implante',linea)],{states:[{tooth:34,state:'implante'},{tooth:35,state:'ausente'},{tooth:36,state:'implante'}]});
 const made=await crearSonda(env,body),d=await env.dto(made.order_id);
 assert.equal(d.works.length,1);assert.equal(d.works[0].selected_type,'implante');
 assert.deepEqual(d.works[0].lines[0].teeth.map(t=>[t.tooth,t.role]).sort(),[[34,'pilar_puente'],[35,'pontico'],[36,'pilar_puente']]);
 const r=await reporte(made.order_id);assert.deepEqual(r.warnings,[],JSON.stringify(r.warnings));
});

test('CA-069: «Corona sobre implante» solo aparece en Implantes, no en Fija',async()=>{
 await conceptosImplante();
 const enImplantes=await buscar('implante','Corona sobre implante'),enFija=await buscar('fija','Corona sobre implante');
 assert.ok(enImplantes.some(n=>n.startsWith('Corona sobre implante atornillada S25T4')),JSON.stringify(enImplantes));
 assert.ok(!enFija.some(n=>/corona sobre implante/i.test(n)),JSON.stringify(enFija));
});

test('CA-069 CASO-017: corona sobre implante atornillada × 3 × 1,200 + zirconia × 3 × 900 = 6,300',async()=>{
 const{corona,zirconia}=await conceptosImplante();
 const teeth=[41,46,47].map(tooth=>({tooth,role:'unidad'}));
 const linea=lineaSonda(corona,{arch:'inferior',teeth,restoration_kind:'definitiva',material_item_id:zirconia.id,material_item_version:zirconia.revision});
 const r=await crearYCotizar(cuerpoSonda(env,[trabajo(corona,'implante',linea)],{states:estados([41,46,47],'implante')}));
 assert.equal(r.quote.total,'6300.00');
 const f=await filas(r.made.order_id,r.quote.quote_revision);
 assert.deepEqual(f.map(x=>[x.line_kind,x.quantity,x.unit_price,x.line_amount]),[['concepto','3','1200.00','3600.00'],['material','3','900.00','2700.00']]);
});

test('CA-000 fuentes externas: CASO-015, 021, 022, 023, 033, 034 y 069 se prueban en el circuito de los 70 casos',{skip:'externas: no se prueban en S25-T4'},()=>{});
