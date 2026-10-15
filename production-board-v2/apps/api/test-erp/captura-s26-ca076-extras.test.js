import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda,fuenteCatalogo}from'./captura-paridad-clinica-builder.mjs';
// S26-T2: CA-076 (R-76, V-163, SPEC §7.5). Todo SINTÉTICO; los importes salen de tests/oraculo/vertice.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
const rolGancho=[role('pilar_removible',true)],rolPieza=[role('diente_repuesto',false,true)];
const estados=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const gan=teeth=>teeth.map(tooth=>({tooth,role:'pilar_removible'}));
const precio=code=>`${fuenteCatalogo(code).precio}.00`;
const extra=(display_name,charge_unit,roles,prices,patch={})=>conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name,charge_unit,restoration_kind:'no_aplica',material_mode:'no_aplica',roles,...patch}),{prices});
const trabajo=(item,...lines)=>({...trabajoSonda(item,lines[0]),selected_type:'removible',lines});
const filas=async(id,rev)=>(await owner.query(`SELECT display_name,charge_unit,quantity::text,unit_price::text,line_amount::text FROM order_price_lines
 WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no`,[config.labId,id,rev])).rows;
const rechazar=async(body,codigo)=>{const r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,codigo,JSON.stringify(r.body));return r;};

test('CA-076 parcial acrílica con 2 ganchos colados adicionales y 3 dientes de alta estética: 1,500 + 2 × 300 + 3 × 120',async()=>{
 const item=await parcialAcrilicaSonda(env);
 const colado=await extra('Gancho colado adicional S26T2 SINTÉTICO','gancho',rolGancho,{unico:precio('gancho_colado_adicional')},{clasp_includable:false});
 const estetica=await extra('Dientes de alta estética S26T2 SINTÉTICO','pieza',rolPieza,{unico:precio('dientes_alta_estetica')});
 const principal=lineaSonda(item,{arch:'superior',teeth:rep([15,16,17])}),
  ganchos=lineaSonda(colado,{line_no:2,arch:'superior',teeth:gan([13,14])}),
  dientes=lineaSonda(estetica,{line_no:3,arch:'superior',teeth:rep([15,16,17])});
 const made=await crearSonda(env,cuerpoSonda(env,[trabajo(item,principal,ganchos,dientes)],{states:estados([15,16,17])})),quote=await cotizarSonda(env,made.order_id);
 const f=await filas(made.order_id,quote.quote_revision);
 const g=f.find(x=>x.display_name.startsWith('Gancho colado')),d=f.find(x=>x.display_name.startsWith('Dientes de alta'));
 assert.deepEqual([g.charge_unit,g.quantity,g.unit_price,g.line_amount],['gancho','2','300.00','600.00']);
 assert.deepEqual([d.charge_unit,d.quantity,d.unit_price,d.line_amount],['pieza','3','120.00','360.00']);
 assert.equal(quote.total,'2460.00');
});

test('CASO-025 con gancho forjado incluible: se cotiza, el gancho queda «incluido» sin fila ni $0',async()=>{
 const item=await parcialAcrilicaSonda(env);
 const forjado=await extra('Gancho forjado S26T2 SINTÉTICO','gancho',rolGancho,{unico:'50.00'},{clasp_includable:true});
 const dientes=[11,12,13,14,15,16,17,21,22,23,24,25];
 const principal=lineaSonda(item,{arch:'superior',teeth:rep(dientes)}),gancho=lineaSonda(forjado,{line_no:2,arch:'superior',teeth:gan([26])});
 const made=await crearSonda(env,cuerpoSonda(env,[trabajo(item,principal,gancho)],{states:estados(dientes)})),quote=await cotizarSonda(env,made.order_id);
 const f=await filas(made.order_id,quote.quote_revision);
 assert.equal(f.length,1,JSON.stringify(f));assert.equal(f[0].charge_unit,'protesis');
 assert.equal(quote.total,f[0].line_amount);assert.ok(!f.some(x=>x.line_amount==='0.00'));
});

test('R-76 la celda declara 1 gancho incluido: de 2 ganchos incluibles se cobra 1 (saldo por celda, no por línea)',async()=>{
 const cells=['unilateral','bilateral'].flatMap(extension=>[{from:1,to:3},{from:4,to:null}].map(r=>{const activa=extension==='unilateral'&&r.from===1;
  return{extension,from_pieces:r.from,to_pieces:r.to,active:false,charge_unit:'protesis',business_days:7,included_pieces:null,all_pieces_included:true,included_clasps:activa?1:null,all_clasps_included:!activa,price_key:`${extension}-${r.from}`};}));
 const def=definicionSonda({category:'removible',display_name:'Parcial con 1 gancho incluido S26T2 SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',cut_points:[3],separates_extension:true,roles:[role('diente_repuesto',false,true),role('pilar_removible',true)],cells});
 const base=await conceptoSonda(env,def);
 await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,base.id,'unilateral-1','1500.00']);
 const item=await conceptoSonda(env,{...def,cells:cells.map(c=>({...c,active:c.price_key==='unilateral-1'}))},{id:base.id,revision:base.revision});
 const forjado=await extra('Gancho forjado cobrable S26T2 SINTÉTICO','gancho',rolGancho,{unico:'50.00'},{clasp_includable:true});
 const principal=lineaSonda(item,{arch:'superior',teeth:rep([16,17])}),gancho=lineaSonda(forjado,{line_no:2,arch:'superior',teeth:gan([14,15])});
 const made=await crearSonda(env,cuerpoSonda(env,[trabajo(item,principal,gancho)],{states:estados([16,17])})),quote=await cotizarSonda(env,made.order_id);
 const f=await filas(made.order_id,quote.quote_revision),g=f.find(x=>x.charge_unit==='gancho');
 assert.deepEqual([g.quantity,g.line_amount],['1','50.00']);assert.equal(quote.total,'1550.00');
});

test('CA-076/V-163 cantidad tecleada en un extra por gancho o por pieza: 422 CANTIDAD_DEDUCIDA, sin orden',async()=>{
 const item=await parcialAcrilicaSonda(env);
 const colado=await extra('Gancho colado adicional S26T2 SINTÉTICO','gancho',rolGancho,{unico:'300.00'},{clasp_includable:false});
 const estetica=await extra('Dientes de alta estética S26T2 SINTÉTICO','pieza',rolPieza,{unico:'120.00'});
 const antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const principal=()=>lineaSonda(item,{arch:'superior',teeth:rep([16,17])});
 await rechazar(cuerpoSonda(env,[trabajo(item,principal(),lineaSonda(colado,{line_no:2,arch:'superior',teeth:gan([14]),quantity:'5'}))],{states:estados([16,17])}),'CANTIDAD_DEDUCIDA');
 await rechazar(cuerpoSonda(env,[trabajo(item,principal(),lineaSonda(estetica,{line_no:2,arch:'superior',teeth:rep([16,17]),quantity:'5'}))],{states:estados([16,17])}),'CANTIDAD_DEDUCIDA');
 assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);
});
