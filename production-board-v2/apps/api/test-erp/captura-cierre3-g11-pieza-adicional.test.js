import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// Decisión 11 de cierre (2026-10-21, R-76/CA-076): la pieza por encima de las incluidas se cobra con el concepto «pieza adicional»
// que elige el laboratorio (ajuste captura.pieza_adicional, sin valor de fábrica); el saldo de ganchos incluidos va en orden de captura.
// Todo SINTÉTICO. Cambia un ajuste compartido: debe correr en grupo aislado de dev/erp/test-api.mjs.
const SCOPE='captura.pieza_adicional',URL=`/api/v1/configuracion/ajustes/${SCOPE}`;
let app,http,admin,env,original;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);original=(await http.get(admin,URL)).body;});
const fijar=async concepto_id=>{const cur=(await http.get(admin,URL)).body,r=await http.post(admin,URL,{expected_revision:cur.revision,payload:{concepto_id},reason:'Prueba G11 pieza adicional'});assert.ok([200,201].includes(r.status),JSON.stringify(r.body));};
after(async()=>{try{await fijar(original?.payload?.concepto_id??null);}finally{await app?.close();await owner.end();}});
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
const estados=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'})),gan=teeth=>teeth.map(tooth=>({tooth,role:'pilar_removible'}));
const filas=async(id,rev)=>(await owner.query(`SELECT display_name,charge_unit,quantity::text,unit_price::text,line_amount::text FROM order_price_lines
 WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no`,[config.labId,id,rev])).rows;
const extra=(display_name,charge_unit,prices,patch={})=>conceptoSonda(env,definicionSonda({category:'removible',concept_class:'extra',display_name,charge_unit,restoration_kind:'no_aplica',material_mode:'no_aplica',
 roles:[charge_unit==='gancho'?role('pilar_removible',true):role('diente_repuesto',false,true)],...patch}),{prices});
// Celda unilateral 1–3 activa: 2 piezas y 1 gancho incluidos.
const parcial=async()=>{
 const cells=['unilateral','bilateral'].flatMap(extension=>[{from:1,to:3},{from:4,to:null}].map(r=>{const activa=extension==='unilateral'&&r.from===1;
  return{extension,from_pieces:r.from,to_pieces:r.to,active:false,charge_unit:'protesis',business_days:7,included_pieces:activa?2:null,all_pieces_included:!activa,included_clasps:activa?1:null,all_clasps_included:!activa,price_key:`${extension}-${r.from}`};}));
 const def=definicionSonda({category:'removible',display_name:'Parcial 2 piezas y 1 gancho incluidos G11 SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',cut_points:[3],
  separates_extension:true,roles:[role('diente_repuesto',false,true),role('pilar_removible',true)],cells});
 const base=await conceptoSonda(env,def);
 await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,base.id,'unilateral-1','1500.00']);
 return conceptoSonda(env,{...def,cells:cells.map(c=>({...c,active:c.price_key==='unilateral-1'}))},{id:base.id,revision:base.revision});
};
const armar=async()=>{
 const item=await parcial(),forjado=await extra('Gancho forjado G11 SINTÉTICO','gancho',{unico:'50.00'},{clasp_includable:true});
 const principal=lineaSonda(item,{arch:'superior',teeth:rep([15,16,17])}),g1=lineaSonda(forjado,{line_no:2,arch:'superior',teeth:gan([13])}),g2=lineaSonda(forjado,{line_no:3,arch:'superior',teeth:gan([14])});
 const body=cuerpoSonda(env,[{...trabajoSonda(item,principal),selected_type:'removible',lines:[principal,g1,g2]}],{states:estados([15,16,17])});
 return crearSonda(env,body);
};
test('pieza sobrante cobrada con su concepto configurado; saldo de ganchos por orden de captura (la 1.ª línea lo agota)',async()=>{
 const adicional=await extra('Pieza adicional G11 SINTÉTICA','pieza',{unico:'80.00'});
 await fijar(adicional.id);
 const made=await armar(),quote=await cotizarSonda(env,made.order_id),f=await filas(made.order_id,quote.quote_revision);
 const a=f.filter(x=>x.display_name.startsWith('Pieza adicional')),g=f.filter(x=>x.display_name.startsWith('Gancho forjado'));
 assert.equal(a.length,1,JSON.stringify(f));assert.deepEqual([a[0].charge_unit,a[0].quantity,a[0].unit_price,a[0].line_amount],['pieza','1','80.00','80.00']);
 assert.equal(g.length,1,JSON.stringify(f));assert.deepEqual([g[0].quantity,g[0].line_amount],['1','50.00']);
 assert.equal(quote.total,'1630.00');
});
test('sin concepto «pieza adicional» configurado: faltante explícito, sin precio inventado ni total',async()=>{
 await fijar(null);
 const made=await armar(),r=await env.post(`/api/v1/captura/ordenes/${made.order_id}/cotizacion`,{context_id:env.context,expected_revision:(await env.dto(made.order_id)).admin_revision,kind:'guardada',reason:null});
 const q=r.body;assert.equal(r.status,201,JSON.stringify(q));
 // El faltante es el único: el gancho sí tiene precio. Sin concepto no se inventa precio ni fila de pieza adicional.
 assert.equal(q.estado,'sin_cotizar',JSON.stringify(q));assert.equal(q.total,null);
 assert.equal((await owner.query('SELECT missing_count FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,made.order_id,q.quote_revision])).rows[0].missing_count,1);
 assert.ok(!(await filas(made.order_id,q.quote_revision)).some(x=>x.display_name.startsWith('Pieza adicional')));
 const prev=await app.inject({url:`/api/v1/captura/ordenes/${made.order_id}/cotizacion/preview`,headers:{cookie:`innovatech_session=${admin.token}`,'x-order-context':env.context}});
 const p=(prev.json()?.pendientes??[]).find(x=>x.codigo==='PIEZA_ADICIONAL_SIN_CONCEPTO');
 assert.ok(p,prev.body);
 assert.equal(p.mensaje,'El trabajo 1 lleva 1 pieza por encima de las incluidas y el laboratorio no ha elegido el concepto de pieza adicional en Configuración.');
});
