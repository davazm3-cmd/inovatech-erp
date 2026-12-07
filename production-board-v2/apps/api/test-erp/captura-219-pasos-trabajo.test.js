// 219 · Pasos 4 a 6 del trabajo (David, 2026-10-30): colorímetro con las guías de Configuración, terminación cervical del
// catálogo del laboratorio y si requiere diseño (sí/no con nota). Se guardan por versión del trabajo. Datos SINTÉTICOS.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,item,guia;
const lab=config.labId,sfx=randomUUID().slice(0,8);
const TERM='term219-'+sfx,TERM_BAJA='baja219-'+sfx;
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 {const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','219-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana 219 SINTÉTICA')",[lab,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);}
 item=await conceptoSonda(env,definicionSonda({category:'fija',material_mode:'no_aplica',display_name:'Corona 219 SINTÉTICA '+sfx}),{prices:{unico:'100.00'}});
 {const route=(await owner.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[lab])).rows[0];
  assert.ok(route,'Ruta publicada SINTÉTICA requerida');
  await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[lab,item.id,route.line_id,route.id]);}
 for(const [code,label] of [[TERM,'Hombro 219 SINTÉTICO'],[TERM_BAJA,'Baja 219 SINTÉTICA']])
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'terminaciones_cervicales',$3,$4,'{}')",[lab,randomUUID(),code,label]);
 const r=await http.post(admin,'/api/v1/captura/configuracion/colores',{guide_id:null,expected_revision:null,label:'Guía 219 SINTÉTICA '+sfx,active:true,reason:'Guía de prueba 219',tones:[{code:'a2',label:'A2'},{code:'b1',label:'B1'}]});
 assert.equal(r.status,201,JSON.stringify(r.body));guia=r.body.guide_id;
});
after(async()=>{await app?.close();await owner.end();});

const trabajo=(diente,extra={})=>({...trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:diente,role:'unidad'}]})),...extra});
const cuerpo=(p1={},p2={})=>{const b=cuerpoSonda(env,[trabajo(11,p1),trabajo(21,p2)]);b.header.patient_reference='Paciente 219 '+randomUUID().slice(0,8);return b;};
const guardar=async b=>{const r=await env.post('/api/v1/captura/ordenes',b);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
// Edición del borrador con el mismo cuerpo y los work_id guardados; `p` reemplaza los pasos del trabajo 1 (sin `p`, no los manda).
const editar=(b0,made,p)=>({...b0,works:b0.works.map((w,i)=>{const x={...w,work_id:made.works[i].work_id};if(i===0){for(const k of ['shade','cervical_finish_code','cervical_finish_other','requires_design','design_note'])delete x[k];Object.assign(x,p??{});}return x;})});
const pasos=w=>({shade:w.shade,cervical_finish_code:w.cervical_finish_code,requires_design:w.requires_design,design_note:w.design_note});

test('a) color, terminación y diseño se guardan por trabajo; el que no los lleva queda sin valor',async()=>{
 const made=await guardar(cuerpo({shade:{guide:guia,tone:'a2'},cervical_finish_code:TERM,requires_design:true,design_note:'  Mandar diseño antes  '}));
 const dto=await env.dto(made.order_id);
 assert.deepEqual(pasos(dto.works[0]),{shade:{guide:guia,tone:'a2',guide_revision:'1'},cervical_finish_code:TERM,requires_design:true,design_note:'Mandar diseño antes'});
 assert.match(dto.works[0].shade_label,/A2/);
 assert.deepEqual(pasos(dto.works[1]),{shade:null,cervical_finish_code:null,requires_design:null,design_note:null});
});

test('b) Otro color, y la nota sin «requiere diseño» no se guarda',async()=>{
 const made=await guardar(cuerpo({shade:{other:'Bleach 219'},requires_design:false,design_note:'No va'}));
 const dto=await env.dto(made.order_id);
 assert.deepEqual(pasos(dto.works[0]),{shade:{other:'Bleach 219'},cervical_finish_code:null,requires_design:false,design_note:null});
 assert.equal(dto.works[0].shade_label,'Bleach 219');
});

test('c) tono fuera de la guía y terminación inexistente o desactivada dan 422 sin guardar',async()=>{
 for(const [p,code] of [[{shade:{guide:guia,tone:'zz'}},'COLOR_INVALIDO'],[{cervical_finish_code:'no-existe-219'},'TERMINACION_NO_VALIDA']]){
  const r=await env.post('/api/v1/captura/ordenes',cuerpo(p));assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,code);
 }
 const b0=cuerpo({cervical_finish_code:TERM_BAJA}),made=await guardar(b0);
 await owner.query("UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' AND code=$2",[lab,TERM_BAJA]);
 const r=await env.post('/api/v1/captura/ordenes',cuerpo({cervical_finish_code:TERM_BAJA}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'TERMINACION_NO_VALIDA');
 // La orden que ya la tenía la conserva al editar sin tocarla.
 const e=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...editar(b0,made),expected_revision:made.revision,reason:'Editar 219'});
 assert.equal(e.status,200,JSON.stringify(e.body));
 assert.equal((await env.dto(made.order_id)).works[0].cervical_finish_code,TERM_BAJA);
});

test('d) editar sin mandar los pasos los conserva; mandarlos los cambia y crea revisión del trabajo',async()=>{
 const b0=cuerpo({shade:{guide:guia,tone:'a2'},cervical_finish_code:TERM,requires_design:true,design_note:'Nota 219'}),made=await guardar(b0);
 const base=await env.dto(made.order_id),edit=p=>editar(b0,made,p);
 let r=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...edit(),expected_revision:base.revision,reason:'Sin pasos 219'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 let dto=await env.dto(made.order_id);assert.deepEqual(pasos(dto.works[0]),pasos(base.works[0]));
 r=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...edit({shade:{guide:guia,tone:'b1'},requires_design:false}),expected_revision:dto.revision,reason:'Cambia pasos 219'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 dto=await env.dto(made.order_id);
 assert.deepEqual(pasos(dto.works[0]),{shade:{guide:guia,tone:'b1',guide_revision:'1'},cervical_finish_code:TERM,requires_design:false,design_note:null});
});

test('e) la base rechaza nota sin diseño, color mal formado y terminación con formato inválido',async()=>{
 const made=await guardar(cuerpo());
 const w=(await owner.query('SELECT v.work_id,v.work_revision FROM work_versions v JOIN works k ON(k.laboratory_id,k.id)=(v.laboratory_id,v.work_id) WHERE v.laboratory_id=$1 AND k.order_id=$2 LIMIT 1',[lab,made.order_id])).rows[0];
 for(const [col,val] of [['design_note','x'],['shade','{"guide":"g"}'],['shade','{"other":"  "}'],['cervical_finish_code','Con Espacio']])
  await assert.rejects(owner.query(`UPDATE work_versions SET ${col}=$3 WHERE laboratory_id=$1 AND work_id=$2`,[lab,w.work_id,val]),/check|immutable|inmutable/i,`${col}=${val}`);
});

// 254 (David, 2026-12-06): «Otra» terminación con su descripción, en lugar del código del catálogo.
test('f) «Otra» terminación: se guarda recortada con su etiqueta, vacía el código y la base no admite las dos',async()=>{
 const b0=cuerpo({cervical_finish_other:'  Chaflán invertido 254  '}),made=await guardar(b0);
 let dto=await env.dto(made.order_id);
 assert.deepEqual([dto.works[0].cervical_finish_code,dto.works[0].cervical_finish_other,dto.works[0].cervical_finish_label],[null,'Chaflán invertido 254','Otra: Chaflán invertido 254']);
 assert.equal(dto.works[1].cervical_finish_other,null);
 const vacia=await env.post('/api/v1/captura/ordenes',cuerpo({cervical_finish_other:'   '}));assert.equal(vacia.status,422,JSON.stringify(vacia.body));assert.equal(vacia.body.code,'TERMINACION_NO_VALIDA');
 const largo=await env.post('/api/v1/captura/ordenes',cuerpo({cervical_finish_other:'x'.repeat(101)}));assert.equal(largo.status,400,JSON.stringify(largo.body));
 const ambos=await env.post('/api/v1/captura/ordenes',cuerpo({cervical_finish_code:TERM,cervical_finish_other:'Otra 254'}));
 assert.equal(ambos.status,422,JSON.stringify(ambos.body));assert.equal(ambos.body.code,'TERMINACION_NO_VALIDA');
 // Elegir del catálogo al editar vacía «Otra».
 const r=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...editar(b0,made,{cervical_finish_code:TERM}),expected_revision:dto.revision,reason:'Cambia terminación 254'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 dto=await env.dto(made.order_id);assert.deepEqual([dto.works[0].cervical_finish_code,dto.works[0].cervical_finish_other],[TERM,null]);
 const w=(await owner.query('SELECT v.work_id FROM work_versions v JOIN works k ON(k.laboratory_id,k.id)=(v.laboratory_id,v.work_id) WHERE v.laboratory_id=$1 AND k.order_id=$2 AND v.cervical_finish_code IS NOT NULL LIMIT 1',[lab,made.order_id])).rows[0];
 await assert.rejects(owner.query('UPDATE work_versions SET cervical_finish_other=$3 WHERE laboratory_id=$1 AND work_id=$2',[lab,w.work_id,'Otra']),/check|immutable|inmutable/i);
});

// Nota interna al crear (David, 2026-12-06): solo el laboratorio, solo en el alta; queda como aviso abierto de la orden.
test('g) nota interna al crear: se guarda como aviso con su evento; al editar se rechaza sin guardar',async()=>{
 const texto='Recepción 254: el modelo llegó fracturado '+sfx;
 const b0=cuerpo(),made=await guardar({...b0,internal_note:'  '+texto+'  '});
 const notas=(await owner.query('SELECT body,category,type,priority,status,created_by FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[lab,made.order_id])).rows;
 assert.deepEqual(notas,[{body:texto,category:'operativa',type:'aviso',priority:'normal',status:'abierta',created_by:USERS.admin}]);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='nota_creada'",[lab,made.order_id])).rows[0].n,1);
 const sinNota=await guardar(cuerpo());
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[lab,sinNota.order_id])).rows[0].n,0);
 const dto=await env.dto(made.order_id);
 const e=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...editar(b0,made),internal_note:'Otra nota',expected_revision:dto.revision,reason:'Editar 254'});
 assert.ok([400,403].includes(e.status),JSON.stringify(e.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[lab,made.order_id])).rows[0].n,1);
 const largo=await env.post('/api/v1/captura/ordenes',{...cuerpo(),internal_note:'x'.repeat(4001)});assert.equal(largo.status,400,JSON.stringify(largo.body));
});

test('h) prioridad al crear (David, 2026-12-06): Normal o Alta; en borrador se cambia; otro valor da 400; registrada, 422',async()=>{
 const prioridad=async id=>(await owner.query('SELECT priority FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].priority;
 // Con un elemento enviado del catálogo (SINTÉTICO), para poder registrarla al final.
 const modelo='mod254-'+sfx;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo 254 SINTÉTICO',$4)",[lab,randomUUID(),modelo,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const b0={...cuerpo(),sent_items:[{kind:'catalogo',item_code:modelo}]},made=await guardar({...b0,priority:'alta'});
 assert.equal(await prioridad(made.order_id),'alta');assert.equal((await env.dto(made.order_id)).cycle.priority,'alta');
 assert.equal(await prioridad((await guardar(cuerpo())).order_id),'normal');
 const dto=await env.dto(made.order_id);
 const e=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...editar(b0,made),priority:'normal',expected_revision:dto.revision,reason:'Prioridad 254'});
 assert.equal(e.status,200,JSON.stringify(e.body));assert.equal(await prioridad(made.order_id),'normal');
 const mala=await env.post('/api/v1/captura/ordenes',{...cuerpo(),priority:'urgente'});assert.equal(mala.status,400,JSON.stringify(mala.body));
 // Registrada, ya no se cambia desde la captura.
 const d2=await env.dto(made.order_id),reg=await env.post(`/api/v1/captura/ordenes/${made.order_id}/enviar`,{context_id:env.context,expected_revision:d2.revision,attachment_ids:[],scan_link_ids:[]});
 assert.ok([200,201].includes(reg.status),JSON.stringify(reg.body));{const d3=await env.dto(made.order_id);
  const tarde=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...editar(b0,made),priority:'alta',expected_revision:d3.revision,reason:'Prioridad tarde 254'});
  assert.equal(tarde.status,422,JSON.stringify(tarde.body));assert.equal(tarde.body.code,'PRIORIDAD_SOLO_BORRADOR');assert.equal(await prioridad(made.order_id),'normal');}
});

test('i) pruebas en texto libre: se guardan como «Otro» con su texto sin depender de «Permitir prueba Otro»',async()=>{
 const texto='Prueba de estructura y bizcocho '+sfx;
 const made=await guardar(cuerpo({planned_proofs:[{kind:'otro',other_text:texto}]}));
 const pruebas=(await owner.query('SELECT p.kind,p.other_text FROM order_proofs p WHERE p.laboratory_id=$1 AND p.order_id=$2',[lab,made.order_id])).rows;
 assert.deepEqual(pruebas,[{kind:'otro',other_text:texto}]);
 const largo=await env.post('/api/v1/captura/ordenes',cuerpo({planned_proofs:[{kind:'otro',other_text:'x'.repeat(101)}]}));assert.equal(largo.status,400,JSON.stringify(largo.body));
});

test('j) terminación cervical en la captura: sin ajuste, apagada; con el ajuste, encendida',async()=>{
 const ajuste=(await owner.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='captura.terminacion_cervical'",[lab])).rowCount;
 const r=await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}`,headers:{'x-order-context':env.context}});
 assert.equal(r.status,200,JSON.stringify(r.body));
 // Sin fila del ajuste (de fábrica) el paso no aparece. Si otra prueba ya creó la fila, eso no se puede comprobar aquí.
 if(!ajuste)assert.equal(r.body.terminacion_cervical,false);
 const URL='/api/v1/configuracion/ajustes/captura.terminacion_cervical';
 const fijar=async mostrar=>{const cur=(await http.get(admin,URL)).body,w=await http.post(admin,URL,{expected_revision:cur.revision??null,payload:{mostrar},reason:'Prueba 254 terminación SINTÉTICA'});assert.ok([200,201].includes(w.status),JSON.stringify(w.body));
  return (await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}`,headers:{'x-order-context':env.context}})).body.terminacion_cervical;};
 assert.equal(await fijar(true),true);
 // Se deja apagado, como de fábrica.
 assert.equal(await fijar(false),false);
});
