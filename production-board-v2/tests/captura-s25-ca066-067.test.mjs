import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma,ordenBoca} from '../shared/captura-odontograma.mjs';
import {cantidadesCobro,mensajePrecioPapelPendiente,preciosPapelPendientes} from '../shared/captura-cobro.mjs';
// S25-T3: CA-066 (R-66; V-140, V-147) y CA-067 (R-67; V-092; T-CLI-12 a T-CLI-14).
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rol=(role,{normal=true,ausente=false,implante=true}={})=>({role,admits_normal:normal,admits_ausente:ausente,admits_implante:implante});
const puente=(extra={})=>({category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'papel_puente',display_name:'Puente SINTÉTICO',
 roles:[rol('pilar_puente'),rol('pontico',{normal:true,ausente:true})],...extra});
const validar=(captura,meta)=>validarCapturaOdontograma(captura,new Map([[`${uid(1)}/1`,meta]]));
const armar=({dientes,pilares,pónticos=[],conectores=true,meta=puente(),arch=null})=>{
 const orden=ordenBoca(dientes),teeth=orden.map(t=>({tooth:t,role:pónticos.includes(t)?'pontico':'pilar_puente',mouth_order:orden.indexOf(t)+1}));
 const connectors=conectores?orden.slice(1).map((t,i)=>({tooth_a:orden[i],tooth_b:t})):[];
 return validar({dentition:'adulta',tooth_states:pónticos.map(t=>({tooth:t,state:'ausente'})),
  works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[{line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',arch,teeth,connectors}]}]},meta);
};
const cod=r=>r.errors.map(e=>e.codigo),avisos=r=>r.warnings.map(w=>w.codigo);

test('T-CLI-12 / CASO-018: 43-42-41-31-32-33, pilares 43 y 31, pónticos 42, 41, 32 y 33, aviso de extensión',()=>{
 assert.deepEqual(ordenBoca([31,43,32,41,42,33]),[43,42,41,31,32,33],'orden de boca cruzando la línea media');
 const r=armar({dientes:[43,42,41,31,32,33],pónticos:[42,41,32,33]});
 assert.deepEqual(r.errors,[]);
 const ext=r.warnings.find(w=>w.codigo==='PONTICO_EN_EXTREMO');
 assert.equal(ext.mensaje,'El puente 43-42-41-31-32-33 tiene un póntico en el extremo (33): es un puente en extensión. Revise que sea el diseño que quiere.');
 assert.equal(avisos(r).includes('PUENTE_SIN_PONTICO'),false);
 assert.equal(avisos(r).includes('DIENTES_NO_SEGUIDOS'),false);
});
test('CASO-018: papeles contados por cantidadesCobro (2 pilares, 4 pónticos)',()=>{
 const teeth=[43,31].map(tooth=>({tooth,role:'pilar_puente'})).concat([42,41,32,33].map(tooth=>({tooth,role:'pontico'})));
 assert.deepEqual(cantidadesCobro({teeth},{charge_unit:'papel_puente'}),[{price_key:'pilar_puente',quantity:'2'},{price_key:'pontico',quantity:'4'}]);
});
test('T-CLI-13 / CASO-003, 041, 042 y 066: sin pónticos avisa «¿son coronas ferulizadas…?» con el texto de V-125',()=>{
 for(const dientes of [[13,12,11],[14,15,16],[24,25,26],[34,35,36]]){
  const r=armar({dientes});
  assert.deepEqual(r.errors,[],JSON.stringify(r.errors));
  const w=r.warnings.find(x=>x.codigo==='PUENTE_SIN_PONTICO');
  assert.equal(w.mensaje,`El puente ${ordenBoca(dientes).join('-')} no tiene póntico. ¿Son coronas ferulizadas o falta marcar un diente ausente?`);
 }
});
test('T-CLI-14: 16-15-36 bloquea con PUENTE_DOS_ARCADAS (V-122) y el puente de un diente con PUENTE_CORTO (V-120)',()=>{
 const dos=armar({dientes:[16,15,36]});
 const e=dos.errors.find(x=>x.codigo==='PUENTE_DOS_ARCADAS');
 assert.equal(e.mensaje,'El puente une dientes de las dos arcadas (16-15-36). Un puente va en una sola arcada.');
 const uno=armar({dientes:[16],conectores:false});
 assert.equal(uno.errors.find(x=>x.codigo==='PUENTE_CORTO').mensaje,'Un puente necesita al menos 2 dientes.');
 assert.equal(cod(uno).includes('PUENTE_SIN_PILAR'),false);
});
test('V-121: puente sin pilar bloquea con el texto literal (la palabra «pilar» sigue CA-010)',()=>{
 const meta=puente({roles:[rol('pilar_puente'),rol('pontico',{normal:true,ausente:true})]});
 const orden=[12,11,21],captura={dentition:'adulta',tooth_states:[],works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[{line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',arch:null,
  teeth:orden.map((t,i)=>({tooth:t,role:'pontico',mouth_order:i+1,mark_text:'Se extraerá'})),connectors:[{tooth_a:12,tooth_b:11},{tooth_a:11,tooth_b:21}]}]}]};
 const r=validar(captura,meta);
 assert.equal(r.errors.find(x=>x.codigo==='PUENTE_SIN_PILAR').mensaje,'El puente 12-11-21 no tiene pilar de puente. Marque al menos un diente o un implante como pilar de puente.');
});
test('V-123: dientes no seguidos avisa qué diente salta',()=>{
 const r=armar({dientes:[13,11]});
 assert.equal(r.warnings.find(x=>x.codigo==='DIENTES_NO_SEGUIDOS').mensaje,'El puente 13-11 salta el diente 12. Si es un espacio cerrado, puede continuar.');
});
test('V-092: concepto por papel sin precio de póntico → PRECIOS_PENDIENTES con el texto literal',()=>{
 assert.equal(mensajePrecioPapelPendiente('Puente SINTÉTICO','pontico'),'Puente SINTÉTICO cobra un precio por papel y no tiene precio de póntico.');
 assert.equal(mensajePrecioPapelPendiente('Puente SINTÉTICO','pilar_puente'),'Puente SINTÉTICO cobra un precio por papel y no tiene precio de pilar de puente.');
 const cant=cantidadesCobro({teeth:[{tooth:46,role:'pilar_puente'},{tooth:47,role:'pontico'},{tooth:48,role:'pilar_puente'}]},{charge_unit:'papel_puente'});
 const p=preciosPapelPendientes('Puente SINTÉTICO',cant,['pilar_puente']);
 assert.deepEqual(p.map(x=>[x.codigo,x.clave_precio,x.mensaje]),[['PRECIOS_PENDIENTES','pontico','Puente SINTÉTICO cobra un precio por papel y no tiene precio de póntico.']]);
 assert.deepEqual(preciosPapelPendientes('Puente SINTÉTICO',cant,['pilar_puente','pontico']),[]);
});

const fija=(extra={})=>({category:'fija',concept_class:'principal',material_mode:'no_aplica',restoration_kind:'definitiva',charge_unit:'pieza',display_name:'Guía quirúrgica',roles:[rol('unidad')],...extra});
const sinDientes=(meta,trabajo={})=>validar({dentition:'adulta',tooth_states:[],works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[{line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',arch:null,teeth:[],connectors:[],...trabajo}]}]},meta);
test('CA-066 / V-140 / A-10: CASO-024 sin dientes en Fija o Implantes es TRABAJO_SIN_DIENTES con el texto literal',()=>{
 for(const category of ['fija','implante']){
  const r=sinDientes(fija({category}));
  assert.equal(r.errors.find(x=>x.codigo==='TRABAJO_SIN_DIENTES').mensaje,'Marque al menos un diente en el trabajo 1. Si el pedido es solo un servicio (guía, modelo, diseño o escaneo), use el apartado de Servicios.');
  assert.equal(cod(r).includes('CANTIDAD_CLINICA_REQUERIDA'),false);
 }
});
test('CA-066: CASO-024 en Servicios se guarda; los conceptos por arcada quedan fuera de V-140',()=>{
 const serv=fija({category:'servicios',service_group:'digital',charge_unit:'cantidad',roles:[]});
 assert.deepEqual(sinDientes(serv,{quantity:'1'}).errors,[]);
 const barra=fija({category:'implante',charge_unit:'arcada',display_name:'Barra',roles:[]});
 assert.equal(cod(sinDientes(barra,{arch:'superior'})).includes('TRABAJO_SIN_DIENTES'),false);
});
test('CA-066 / V-147: concepto de Implantes por arcada sin arcada pide la arcada con el texto literal',()=>{
 const hibrida=fija({category:'implante',charge_unit:'arcada',display_name:'Prótesis híbrida',roles:[]});
 const r=sinDientes(hibrida);
 assert.equal(r.errors.find(x=>x.codigo==='ARCADA_REQUERIDA').mensaje,'Elija la arcada de «Prótesis híbrida»: superior o inferior.');
 assert.equal(cod(sinDientes(hibrida,{arch:'inferior'})).includes('ARCADA_REQUERIDA'),false);
});
