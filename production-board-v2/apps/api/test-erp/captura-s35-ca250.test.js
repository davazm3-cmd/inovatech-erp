// S35-T2 (CA-250, R-250): guía quirúrgica con sitios de implante planeados. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';import assert from 'node:assert/strict';
import {config,owner,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';
let app,http,admin,env,guia,guiaDos,modelo,corona,coronaDos;
const path='/api/v1/captura/ordenes';
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
const rol=(role,n,a,i=false)=>({role,admits_normal:n,admits_ausente:a,admits_implante:i});
const servicio=(display_name,patch={})=>definicionSonda({category:'servicios',service_group:'digital',display_name,charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[],...patch});
const ausentes=(...ns)=>ns.map(tooth=>({tooth,state:'ausente'}));
const dientes=(role,...ns)=>ns.map(tooth=>({tooth,role}));
const cuerpo=(item,teeth,states,extra={})=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth,...extra}))],{states});
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 guia=await conceptoSonda(env,servicio('Guía quirúrgica (ejemplo)',{roles:[rol('sitio_planeado',false,true)]}),{prices:{unico:'800.00'}});
 guiaDos=await conceptoSonda(env,servicio('Guía de prueba (ejemplo)',{restoration_kind:'definitiva',roles:[rol('sitio_planeado',false,true)]}),{prices:{unico:'300.00'}});
 modelo=await conceptoSonda(env,servicio('Modelo impreso (ejemplo)',{charge_unit:'arcada'}),{prices:{unico:'200.00'}});
 coronaDos=await conceptoSonda(env,definicionSonda({display_name:'Corona dos CA-250 SINTÉTICA',charge_unit:'pieza',roles:[rol('unidad',true,false)]}),{prices:{unico:'900.00'}});
 corona=await conceptoSonda(env,definicionSonda({display_name:'Corona CA-250 SINTÉTICA',charge_unit:'pieza',roles:[rol('unidad',true,false)]}),{prices:{unico:'1000.00'}});
});
after(async()=>{await app?.close();await owner.end();});
const ordenes=async()=>Number((await owner.query('SELECT count(*) AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n);

test('CA-250: la guía con 36 y 46 ausentes como sitios planeados se guarda con su papel y se cobra por unidad (R-88)',async()=>{
 const id=OK(await env.post(path,cuerpo(guia,dientes('sitio_planeado',36,46),ausentes(36,46))),201).order_id;
 const d=await env.dto(id);
 assert.deepEqual(d.works[0].lines[0].teeth.map(t=>[t.tooth,t.role]).sort(),[[36,'sitio_planeado'],[46,'sitio_planeado']]);
 assert.deepEqual(d.tooth_states.map(s=>[s.tooth,s.state]).sort(),[[36,'ausente'],[46,'ausente']]);
 const q=await cotizarSonda(env,id);assert.equal(q.total,'1600.00');
 const l=(await owner.query('SELECT quantity::text,unit_price::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,id,q.quote_revision])).rows;
 assert.deepEqual(l,[{quantity:'2',unit_price:'800.00',line_amount:'1600.00'}]);
});
test('CA-250 / V-356: el 11 Normal como sitio planeado se bloquea con el código y el texto literal, y no guarda',async()=>{
 const antes=await ordenes();
 const r=await env.post(path,cuerpo(guia,dientes('sitio_planeado',11),[]));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ESTADO_PAPEL_IMPOSIBLE');
 assert.equal(r.body.message,'El diente 11 está normal: un sitio planeado de «Guía quirúrgica (ejemplo)» va en un diente ausente. Cambie el estado del diente.');
 assert.equal(await ordenes(),antes);
 const i=await env.post(path,cuerpo(guia,dientes('sitio_planeado',11),[{tooth:11,state:'implante'}]));
 assert.equal(i.status,422,JSON.stringify(i.body));assert.equal(i.body.code,'ESTADO_PAPEL_IMPOSIBLE');
 assert.equal(i.body.message,'El diente 11 está implante: un sitio planeado de «Guía quirúrgica (ejemplo)» va en un diente ausente. Cambie el estado del diente.');
});
test('CA-250 / V-106: el modelo impreso que no declara el papel responde PAPEL_NO_ADMITIDO con el texto literal',async()=>{
 const r=await env.post(path,cuerpo(modelo,dientes('sitio_planeado',36),ausentes(36),{arch:'inferior'}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PAPEL_NO_ADMITIDO');
 assert.equal(r.body.message,'Modelo impreso (ejemplo) no se usa como un sitio planeado.');
});
test('CA-250 / V-106: en una línea de Fija el papel sitio planeado se rechaza como papel no admitido, y declararlo en Fija se rechaza',async()=>{
 const r=await env.post(path,cuerpo(corona,dientes('sitio_planeado',36),ausentes(36)));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PAPEL_NO_ADMITIDO');
 assert.equal(r.body.message,'Corona CA-250 SINTÉTICA no se usa como un sitio planeado.');
 const c=await env.post('/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Declaración inválida SINTÉTICA',concept:definicionSonda({display_name:'Corona con sitio SINTÉTICA',roles:[rol('sitio_planeado',false,true)]})});
 assert.equal(c.status,422,JSON.stringify(c.body));
});
test('CA-250 / R-46: el sitio planeado no fabrica pieza: dos conceptos definitivos con el mismo sitio no dan PIEZA_DUPLICADA y una corona sí convive en otro diente',async()=>{
 const body=cuerpoSonda(env,[trabajoSonda(guiaDos,lineaSonda(guiaDos,{teeth:dientes('sitio_planeado',36)})),
  trabajoSonda(guia,lineaSonda(guia,{teeth:dientes('sitio_planeado',36,46)})),trabajoSonda(corona,lineaSonda(corona,{teeth:dientes('unidad',11)}))],{states:ausentes(36,46)});
 const id=OK(await env.post(path,body),201).order_id;
 const q=await cotizarSonda(env,id);assert.equal(q.total,String(300+1600+1000)+'.00');
 // Control: la misma pieza definitiva sobre un diente sí se bloquea, de modo que la regla R-46 está activa.
 const dup=cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{teeth:dientes('unidad',12)})),trabajoSonda(coronaDos,lineaSonda(coronaDos,{teeth:dientes('unidad',12)}))]);
 const r=await env.post(path,dup);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PIEZA_DUPLICADA');
});
