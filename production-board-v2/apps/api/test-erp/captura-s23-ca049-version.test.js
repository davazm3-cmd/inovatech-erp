import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// S23-T4: CA-049 (R-49). Lo ya guardado cambia con una versión nueva y la anterior queda en la historia con sus dientes.
// «Limpiar», «Quitar diente de esta línea» y «cambiar el tipo» son acciones del editor (sin guardar, con «Deshacer»; las cubre
// tests/captura-odontograma-acciones.e2e.mjs); en el servidor su efecto guardado es una edición con versión nueva.
// Solo datos sintéticos del arnés aislado.
let app,http,admin,env,corona,implante,elemento;
const unidad=[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}];
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const ajuste='/api/v1/configuracion/ajustes/ordenes.duplicados',actual=await http.get(admin,ajuste);assert.equal(actual.status,200,JSON.stringify(actual.body));
 const guardado=await http.post(admin,ajuste,{expected_revision:actual.body.revision,payload:{valor:24,unidad:'horas'},reason:'Ventana S23 SINTÉTICA'});assert.equal(guardado.status,200,JSON.stringify(guardado.body));
 const sent=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'s23-modelo',label:'Modelo S23 SINTÉTICO',description:null,attributes:{tipos_trabajo:['fija','implante'],avisar_si_falta_en:[]}});
 assert.equal(sent.status,201,JSON.stringify(sent.body));elemento={kind:'catalogo',item_code:'s23-modelo'};
 const base={material_mode:'no_aplica',restoration_kind:'definitiva',charge_unit:'pieza',roles:unidad};
 corona=await conceptoSonda(env,definicionSonda({...base,category:'fija',display_name:'Corona S23 SINTÉTICA'}),{prices:{unico:'400.00'}});
 implante=await conceptoSonda(env,definicionSonda({...base,category:'implante',display_name:'Implante S23 SINTÉTICO'}),{prices:{unico:'1200.00'}});
});
after(async()=>{await app?.close();await owner.end();});

const dientes=async(work,revision)=>(await owner.query('SELECT line_no::text,tooth::int,role FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 ORDER BY line_no,tooth',[config.labId,work,revision])).rows;
const versiones=async work=>(await owner.query(`SELECT v.work_revision::text,v.catalog_item_id,i.category FROM work_versions v JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)
 WHERE v.laboratory_id=$1 AND v.work_id=$2 ORDER BY v.work_revision`,[config.labId,work])).rows;
const editar=async(id,original,works,reason,header={})=>{const d=await env.dto(id);
 return env.post(`/api/v1/captura/ordenes/${id}/edicion`,{edit:{...original,header:{...original.header,...header},expected_revision:d.revision,reason,works},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});};
const historia=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/historia`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};

test('CA-049 S23: orden enviada con fija de 3 dientes; quitar un diente y cambiar el tipo crean versiones y la anterior queda con sus dientes',async()=>{
 const linea=lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'},{tooth:12,role:'unidad'},{tooth:13,role:'unidad'}]});
 const trabajo=trabajoSonda(corona,linea);trabajo.selected_type='fija';
 const body=cuerpoSonda(env,[trabajo],{items:[elemento]});
 const created=await env.post('/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));
 const id=created.body.order_id,work=created.body.works[0].work_id;
 let dto=await env.dto(id);
 const sent=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:dto.revision});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const original=structuredClone(body);
 assert.deepEqual((await dientes(work,'1')).map(d=>d.tooth),[11,12,13]);

 // Edición 1: se quita el diente 13 de la línea (conserva la clave de la línea).
 const e1=await editar(id,original,[{...trabajo,work_id:work,lines:[{...linea,teeth:[{tooth:11,role:'unidad'},{tooth:12,role:'unidad'}]}]}],'Quitar diente 13 S23 SINTÉTICO');
 assert.equal(e1.status,200,JSON.stringify(e1.body));
 assert.deepEqual((await dientes(work,'2')).map(d=>d.tooth),[11,12],'La versión 2 ya no tiene el 13');
 assert.deepEqual((await dientes(work,'1')).map(d=>d.tooth),[11,12,13],'La versión 1 conserva sus tres dientes');
 const dto2=await env.dto(id);
 assert.deepEqual(dto2.works[0].lines[0].teeth.map(t=>t.tooth),[11,12]);
 assert.equal(dto2.works[0].lines[0].line_key,linea.line_key);

 // Edición 2: cambia el tipo del trabajo (fija -> implante) con otro concepto y otra línea.
 const lineaImp=lineaSonda(implante,{teeth:[{tooth:11,role:'unidad'}]});
 const trabImp={...trabajoSonda(implante,lineaImp),client_work_key:trabajo.client_work_key,work_id:work,selected_type:'implante'};
 const e2=await editar(id,original,[trabImp],'Cambio de tipo fija a implante S23 SINTÉTICO');
 assert.equal(e2.status,200,JSON.stringify(e2.body));
 const v=await versiones(work);
 assert.deepEqual(v.map(x=>[x.work_revision,x.category]),[['1','fija'],['2','fija'],['3','implante']]);
 assert.deepEqual((await dientes(work,'3')).map(d=>d.tooth),[11]);
 assert.deepEqual((await dientes(work,'2')).map(d=>d.tooth),[11,12]);
 assert.deepEqual((await dientes(work,'1')).map(d=>d.tooth),[11,12,13],'La versión original sigue consultable con sus tres dientes');
 const w=(await owner.query('SELECT work_revision::text r FROM works WHERE laboratory_id=$1 AND id=$2',[config.labId,work])).rows[0];assert.equal(w.r,'3');
 // Nada se borró: la orden sigue con el mismo trabajo y el encabezado avanzó.
 // El encabezado también avanza con cada edición: versión 1 (alta) + una por edición; ninguna se borra.
 const hdr=(await owner.query('SELECT header_revision::text r FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,id])).rows.map(r=>r.r);
 assert.ok(hdr.length>=3&&hdr[0]==='1',JSON.stringify(hdr));

 // Historia: dos eventos «orden_editada» con el motivo, y en «Líneas clínicas» el antes (con sus dientes) y el después.
 const h=await historia(id);
 const ediciones=h.items.filter(x=>x.type==='orden_editada');assert.equal(ediciones.length,2,JSON.stringify(h.items.map(x=>x.type)));
 const dientesDe=l=>l[0].teeth.map(t=>t.tooth);
 const cambio=e=>e.changes.find(c=>c.field==='Líneas clínicas');
 const [nueva,vieja]=ediciones; // más reciente primero
 assert.equal(vieja.data.reason,'Quitar diente 13 S23 SINTÉTICO');assert.equal(nueva.data.reason,'Cambio de tipo fija a implante S23 SINTÉTICO');
 assert.deepEqual([dientesDe(cambio(vieja).before),dientesDe(cambio(vieja).after)],[[11,12,13],[11,12]],'La historia guarda los tres dientes de antes');
 assert.deepEqual([dientesDe(cambio(nueva).before),dientesDe(cambio(nueva).after)],[[11,12],[11]]);
 assert.equal(cambio(vieja).before[0].catalog_item_id,corona.id);assert.equal(cambio(nueva).after[0].catalog_item_id,implante.id);
});
