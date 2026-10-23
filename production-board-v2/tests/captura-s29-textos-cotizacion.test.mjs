import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {textoUrgenciaCaptura,lineaUrgenciaCaptura,textoDescuentoDentistaCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';

let vite,CotizacionCaptura;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:CotizacionCaptura}=await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx'));
});
after(async()=>vite?.close());

const linea=extra=>({line_no:1,work_id:'w1',work_line_key:'k1',line_kind:'concepto',display_name:'Incrustación',catalog_item_version:'3',teeth:[36],charge_unit:'pieza',quantity:'1.0000',unit_price:'900.00',price_status:'con_precio',price_origin:'lista',gross_amount:'900.00',line_amount:'900.00',...extra});
const html=current=>renderToStaticMarkup(React.createElement(CotizacionCaptura,{commercialAccess:{canRead:true,canEdit:false},current}));

test('CA-109 (R-109): «Urgencia {p} % sobre ${base} = ${recargo}», una sola línea por trabajo, y el % nuevo reemplaza al anterior',()=>{
 const w={urgency_pct:'30.00',urgency_base:'1900.00',urgency_amount:'570.00'};
 assert.equal(textoUrgenciaCaptura(w),'Urgencia 30 % sobre $1,900.00');
 assert.equal(lineaUrgenciaCaptura(w),'Urgencia 30 % sobre $1,900.00 = $570.00');
 assert.equal(lineaUrgenciaCaptura({urgency_pct:null}),null);
 const out=html({quote:{total:'2470.00'},lines:[linea()],works:[{work_id:'w1',subtotal:'1900.00',dentist_discount_amount:'0.00',...w}]});
 assert.match(out,/Urgencia 30 % sobre \$1,900\.00 = \$570\.00/);
 assert.match(out,/Total: \$2,470\.00/);
 const nueva=html({quote:{total:'2375.00'},lines:[linea()],works:[{work_id:'w1',subtotal:'1900.00',dentist_discount_amount:'0.00',urgency_pct:'25.00',urgency_base:'1900.00',urgency_amount:'475.00'}]});
 assert.equal((nueva.match(/Urgencia /g)??[]).length,1);
 assert.match(nueva,/Urgencia 25 % sobre \$1,900\.00 = \$475\.00/);
 assert.doesNotMatch(nueva,/570/);
 assert.match(nueva,/Total: \$2,375\.00/);
});

test('CA-107 (R-107): «Descuento del dentista {x} % sobre ${s}» solo con descuento; sin él no hay línea',()=>{
 const w={dentist_discount_pct:'10.00',dentist_discount_base:'900.00',dentist_discount_amount:'90.00'};
 assert.equal(textoDescuentoDentistaCaptura(w),'Descuento del dentista 10 % sobre $900.00');
 assert.equal(textoDescuentoDentistaCaptura({...w,dentist_discount_amount:'0.00'}),null);
 assert.equal(textoDescuentoDentistaCaptura({dentist_discount_amount:null}),null);
 const out=html({quote:{total:'1053.00'},lines:[linea()],works:[{work_id:'w1',subtotal:'900.00',...w,urgency_pct:'30.00',urgency_base:'810.00',urgency_amount:'243.00'}]});
 assert.match(out,/Descuento del dentista 10 % sobre \$900\.00: \$90\.00/);
 assert.match(out,/Urgencia 30 % sobre \$810\.00 = \$243\.00/);
 assert.ok(out.indexOf('Descuento del dentista')<out.indexOf('Urgencia'),'el recargo va al final');
 assert.match(out,/Total: \$1,053\.00/);
 assert.doesNotMatch(html({quote:{total:'1170.00'},lines:[linea()],works:[{work_id:'w1',subtotal:'900.00',dentist_discount_amount:'0.00'}]}),/Descuento del dentista/);
});

test('CA-114 (R-114): el detalle lee la línea guardada, con su material ligado, unidad, cantidad, precio, origen, descuento y neto',()=>{
 const out=html({quote:{total:'1000.00'},works:[{work_id:'w1',subtotal:'1000.00',dentist_discount_amount:'0.00'}],lines:[
  linea({display_name:'Incrustación (nombre congelado)'}),
  linea({line_no:2,line_kind:'material',material_for_line_no:1,display_name:'Zirconia',unit_price:'100.00',gross_amount:'100.00',line_discount_amount:'10.00',line_amount:'90.00',price_origin:'especial'})]});
 assert.match(out,/Incrustación \(nombre congelado\)/);
 assert.match(out,/Zirconia · Material/);
 assert.equal((out.match(/<td>por pieza<\/td>/g)??[]).length,2);
 assert.match(out,/1 × \$900\.00/);
 assert.match(out,/<td>especial<\/td>/);
 assert.match(out,/<td>\$10\.00/);
 assert.match(out,/<td>\$90\.00<\/td>/);
});
