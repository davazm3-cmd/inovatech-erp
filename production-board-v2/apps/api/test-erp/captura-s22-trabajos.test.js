import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// S2.2: CA-029 (R-29, CASO-057 con dos trabajos) y CA-034 (R-34, paciente con llave de comparación).
// Solo datos sintéticos del arnés aislado.
let app,http,admin,env,implante,pilar,corona,disilicato,elemento;
const unidad=[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}];
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const ajuste='/api/v1/configuracion/ajustes/ordenes.duplicados',actual=await http.get(admin,ajuste);assert.equal(actual.status,200,JSON.stringify(actual.body));
 const guardado=await http.post(admin,ajuste,{expected_revision:actual.body.revision,payload:{valor:24,unidad:'horas'},reason:'Ventana S22 SINTÉTICA'});assert.equal(guardado.status,200,JSON.stringify(guardado.body));
 const base={material_mode:'no_aplica',restoration_kind:'definitiva',charge_unit:'pieza',roles:unidad},extra={concept_class:'extra',restoration_kind:'no_aplica'};
 const sent=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'s22-modelo',label:'Modelo S22 SINTÉTICO',description:null,attributes:{tipos_trabajo:['fija','implante'],avisar_si_falta_en:[]}});
 assert.equal(sent.status,201,JSON.stringify(sent.body));elemento={kind:'catalogo',item_code:'s22-modelo'};
 implante=await conceptoSonda(env,definicionSonda({...base,category:'implante',display_name:'Implante S22 SINTÉTICO'}),{prices:{unico:'1200.00'}});
 pilar=await conceptoSonda(env,definicionSonda({...base,category:'implante',...extra,display_name:'Pilar S22 SINTÉTICO'}),{prices:{unico:'900.00'}});
 corona=await conceptoSonda(env,definicionSonda({...base,category:'fija',display_name:'Corona S22 SINTÉTICA'}),{prices:{unico:'400.00'}});
 disilicato=await conceptoSonda(env,definicionSonda({...base,category:'fija',...extra,display_name:'Disilicato S22 SINTÉTICO'}),{prices:{unico:'1300.00'}});
});
after(async()=>{await app?.close();await owner.end();});

// CASO-057: trabajo de implantes (1,200 + 900) y trabajo de fija (corona 400 + disilicato 1,300) = 3,800.
const caso057=()=>{
 const wi=trabajoSonda(implante,lineaSonda(implante,{teeth:[{tooth:15,role:'unidad'}]}));
 wi.selected_type='implante';
 wi.lines.push(lineaSonda(pilar,{line_no:2,teeth:[{tooth:15,role:'unidad'}]}));
 const wf=trabajoSonda(corona,lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'}]}));
 wf.selected_type='fija';
 wf.lines.push(lineaSonda(disilicato,{line_no:2,teeth:[{tooth:11,role:'unidad'}]}));
 return cuerpoSonda(env,[wi,wf],{items:[elemento]});
};
const trabajosBD=async id=>(await owner.query(`SELECT w.id,w.position,w.work_revision::text AS work_revision,v.quantity::text AS quantity,v.catalog_item_id
  FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,id])).rows;
const lineasBD=async(work,revision)=>(await owner.query('SELECT line_no::text,line_key::text,catalog_item_id FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 ORDER BY line_no',[config.labId,work,revision])).rows;
// Edición pública de una orden ya enviada (ruta /edicion): el trabajo sin cambios conserva su work_revision.
const editar=async(id,original,works,reason)=>{const d=await env.dto(id);
 return env.post(`/api/v1/captura/ordenes/${id}/edicion`,{edit:{...original,expected_revision:d.revision,reason,works},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});};

test('CA-029 S22: CASO-057 con dos trabajos; editar uno conserva el otro y las claves; quantity del trabajo no cobra',async()=>{
 const body=caso057(),[wi,wf]=body.works;
 const created=await env.post('/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));
 const id=created.body.order_id,[workI,workF]=created.body.works.map(w=>w.work_id);
 assert.equal(created.body.works.length,2);assert.notEqual(workI,workF);
 // Dos trabajos, cada uno con un concepto principal y su UP (la UP nace al incorporar a producción: un trabajo = una UP; aquí se afirma un concepto principal por trabajo).
 const bd1=await trabajosBD(id);assert.equal(bd1.length,2);
 assert.deepEqual(bd1.map(w=>w.catalog_item_id),[implante.id,corona.id]);
 assert.deepEqual(bd1.map(w=>w.work_revision),['1','1']);
 for(const w of bd1){
  const principales=(await owner.query(`SELECT count(*)::int n FROM work_lines l JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(l.laboratory_id,l.catalog_item_id,l.catalog_item_version)
   WHERE l.laboratory_id=$1 AND l.work_id=$2 AND l.work_revision=$3 AND v.concept_class='principal'`,[config.labId,w.id,w.work_revision])).rows[0].n;
  assert.equal(principales,1,'Cada trabajo tiene exactamente un concepto principal');
 }
 // Cotización previa: 1,200 + 900 + 400 + 1,300 = 3,800.
 let dto=await env.dto(id);
 const q1=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
 assert.equal(q1.status,201,JSON.stringify(q1.body));assert.equal(q1.body.total,'3800.00');
 dto=await env.dto(id);
 const sent=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:dto.revision});assert.equal(sent.status,200,JSON.stringify(sent.body));
 // Edición: solo cambia el trabajo de fija (descripción y diente del disilicato); la corona y el trabajo de implantes no se tocan.
 const original=structuredClone(body);
 const editWf={...wf,work_id:workF,description:'Fija editada S22 SINTÉTICA',lines:[wf.lines[0],{...wf.lines[1],teeth:[{tooth:12,role:'unidad'}]}]};
 const editWi={...wi,work_id:workI};
 const e1=await editar(id,original,[editWi,editWf],'Edición S22 solo del trabajo de fija SINTÉTICA');
 assert.equal(e1.status,200,JSON.stringify(e1.body));
 const bd2=await trabajosBD(id);
 assert.equal(bd2.find(w=>w.id===workI).work_revision,'1','El trabajo de implantes no editado conserva su work_revision');
 assert.equal(bd2.find(w=>w.id===workF).work_revision,'2','El trabajo de fija editado pasa a la revisión 2');
 // Claves de línea: todas conservan su clave entre versiones, y la corona (sin cambios) también.
 assert.deepEqual((await lineasBD(workI,'1')).map(l=>l.line_key),wi.lines.map(l=>l.line_key));
 assert.deepEqual((await lineasBD(workF,'1')).map(l=>l.line_key),wf.lines.map(l=>l.line_key));
 assert.deepEqual((await lineasBD(workF,'2')).map(l=>l.line_key),wf.lines.map(l=>l.line_key));
 assert.equal((await lineasBD(workF,'2'))[0].line_key,wf.lines[0].line_key,'La corona sin cambios conserva su clave');
 const dtoEd=await env.dto(id);
 assert.deepEqual(dtoEd.works.find(w=>w.work_id===workF).lines.map(l=>l.line_key),wf.lines.map(l=>l.line_key));
 assert.deepEqual(dtoEd.works.find(w=>w.work_id===workI).lines.map(l=>l.line_key),wi.lines.map(l=>l.line_key));

 // work_versions.quantity no cobra: cambiar la cantidad del trabajo sin tocar líneas.
 const editQ={...editWf,quantity:'5'};
 const e2=await editar(id,original,[{...editWi},editQ],'Cambio de cantidad del trabajo S22 SINTÉTICO');
 // La API acepta quantity en el cuerpo del trabajo (z.object del contrato); si lo rechazara, la aserción siguiente lo mostrará.
 assert.equal(e2.status,200,JSON.stringify(e2.body));
 const bd3=await trabajosBD(id);
 assert.equal(bd3.find(w=>w.id===workF).quantity,'5');assert.equal(bd3.find(w=>w.id===workI).work_revision,'1');
 assert.deepEqual((await lineasBD(workF,bd3.find(w=>w.id===workF).work_revision)).map(l=>l.line_key),wf.lines.map(l=>l.line_key));
 dto=await env.dto(id);
 const q2=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
 assert.equal(q2.status,201,JSON.stringify(q2.body));assert.equal(q2.body.total,'3800.00','La cantidad del trabajo no mueve el total');
 const lines=(await owner.query('SELECT work_line_key::text,quantity::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY work_line_key',[config.labId,id,q2.body.quote_revision])).rows;
 assert.equal(lines.length,4);assert.ok(lines.every(l=>l.quantity==='1'),JSON.stringify(lines));
 assert.equal(lines.reduce((s,l)=>s+Number(l.line_amount),0),3800);
});

test('CA-034 S22: misma llave de comparación en dos dentistas, nombre tal cual (trim) y el técnico lo ve en el detalle',async()=>{
 const dentistas=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id',[config.labId,env.customer_id])).rows.map(r=>r.dentist_id);
 let otro=dentistas.find(d=>d!==env.dentist_id);
 if(!otro){otro=randomUUID();
  await owner.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Dentista S22 SINTÉTICO')",[config.labId,otro]);
  await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[config.labId,env.customer_id,otro]);}
 const nombres=[['Jorge Santiago Cortés',env.dentist_id],['  jorge   santiago cortes ',otro],['JORGE SANTIAGO CORTÉS',otro]];
 const llaves=[],ids=[];
 for(const[nombre,dentista]of nombres){
  const b=cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'}]}))],{items:[{kind:'catalogo',item_code:'s22-modelo'}]});
  b.header.patient_reference=nombre;b.header.requesting_dentist_id=dentista;
  const r=await env.post('/api/v1/captura/ordenes',b);assert.equal(r.status,201,JSON.stringify(r.body));
  const h=(await owner.query(`SELECT h.patient_reference,h.patient_comparison_key,h.requesting_dentist_id FROM order_header_versions h WHERE h.laboratory_id=$1 AND h.order_id=$2 AND h.header_revision=1`,[config.labId,r.body.order_id])).rows[0];
  assert.equal(h.patient_reference,nombre.trim(),'Se guarda como se escribió, sin espacios de los bordes');
  assert.equal(h.requesting_dentist_id,dentista);
  llaves.push(h.patient_comparison_key);ids.push(r.body.order_id);
 }
 assert.deepEqual(llaves,['jorge santiago cortes','jorge santiago cortes','jorge santiago cortes']);
 assert.notEqual(nombres[0][1],nombres[1][1]);
 // 301 caracteres: se rechaza sin recortar.
 const largo=cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'}]}))]);largo.header.patient_reference='P'.repeat(301);
 const antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const rechazada=await env.post('/api/v1/captura/ordenes',largo);assert.equal(rechazada.status,400,JSON.stringify(rechazada.body));assert.equal(rechazada.body.code,'DATOS_INVALIDOS');assert.deepEqual(rechazada.body.field_errors.map(e=>[e.campo,e.codigo]),[['header.patient_reference','TEXTO_DEMASIADO_LARGO']]);
 assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);

 // El técnico (rol sin economía) ve el nombre del paciente en el detalle de la orden del tablero (la ruta que usa la pantalla de la orden).
 const id=ids[1],dto=await env.dto(id);
 const sent=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:dto.revision});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const tecnico=await sesion('tecnico');
 const detalle=await http.get(tecnico,`/api/v1/tablero/ordenes/${id}`);
 assert.equal(detalle.status,200,JSON.stringify(detalle.body));
 assert.equal(detalle.body.patient_reference,'jorge   santiago cortes','El técnico ve el nombre del paciente tal como se guardó');
 assert.equal(detalle.body.economy.visible,false,'El técnico no tiene economía');
});
