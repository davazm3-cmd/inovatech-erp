import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {origenLineaCaptura,unidadCobroCaptura,cantidadPrecioCaptura,importeLineaCaptura,netoLineaCaptura,dineroCaptura,trabajoDeLineaCaptura,textoFaltanPreciosCaptura,avisosDescuentoRetiradoCaptura,nombreLineaCaptura,dientesLineaCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';
import {importeEnPesos,textoAjusteSinMotivo,textoRotuloVersionConcepto,textoCotizacionInicial,textoCotizacionActual,textoDescuentoLineaRetirado,textoPreciosFaltantes} from '../shared/captura-textos-cotizacion.mjs';

let vite,CotizacionCaptura,AvisosDescuentoRetirado;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:CotizacionCaptura,AvisosDescuentoRetirado}=await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx'));
});
after(async()=>vite?.close());

const linea=extra=>({line_no:1,work_id:'w1',work_line_key:'k1',line_kind:'concepto',display_name:'Provisional PMMA fresado',material_mode:'incluye_material',teeth:[45,37],charge_unit:'pieza',quantity:'2.0000',unit_price:'450.00',price_status:'con_precio',price_origin:'lista',gross_amount:'900.00',line_amount:'900.00',...extra});
const plano=h=>h.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const acceso={canRead:true,canEdit:false};
const html=(current,props={})=>renderToStaticMarkup(React.createElement(CotizacionCaptura,{commercialAccess:acceso,current,...props}));

test('CA-090 (rediseño, David 2026-12-08): concepto con sus dientes, unidad dentro de la cantidad, importe; sin columna de origen cuando es lista; pie con subtotal y total',()=>{
 const current={quote:{total:'900.00'},lines:[linea()],works:[{work_id:'w1',work_type:'fija',subtotal:'900.00'}]};
 const out=html(current);
 assert.match(out,/Provisional PMMA fresado \(incluye material\)/);
 assert.match(plano(out),/Dientes 45, 37/);
 assert.match(plano(out),/2 piezas × \$450\.00/);
 assert.doesNotMatch(out,/<td[^>]*>lista<|<th[^>]*>Origen|Cantidad y precio|Unidad<\/th>/);
 assert.match(out,/>\$900\.00<\/td>/);
 assert.match(out,/Subtotal: \$900\.00/);
 assert.doesNotMatch(out,/Urgencia/);
 assert.match(plano(out),/Total: \$900\.00/);
 assert.doesNotMatch(out,/Descuento del dentista/);
});

test('CA-090 y B5 (David, 2026-12-05): la cotización no lleva el panel «¿Cómo se calcula?» ni notas con fórmulas',()=>{
 const current={quote:{total:'900.00'},lines:[linea()],works:[{work_id:'w1',work_type:'fija',subtotal:'900.00'}]};
 const out=html(current);
 assert.doesNotMatch(out,/¿Cómo se calcula\?/);
 assert.doesNotMatch(out,/<details/);
 assert.doesNotMatch(out,/mano de obra más su material|mitad hacia arriba/);
});

test('CA-099: cada línea dice su origen literal',()=>{
 assert.equal(origenLineaCaptura(linea()),'lista');
 assert.equal(origenLineaCaptura(linea({price_origin:'especial'})),'especial');
 // David 2026-11-27: los segmentos se retiraron; un origen histórico de segmento ya no se describe.
 assert.equal(origenLineaCaptura(linea({price_origin:'segmento',origin_segment_name:'Convenio'})),'origen anterior (retirado)');
 assert.equal(origenLineaCaptura(linea({price_origin:'segmento_excepcion'})),'origen anterior (retirado)');
 // Con precio y sin origen no se rotula «sin precio».
 assert.equal(origenLineaCaptura(linea({price_origin:null})),'');
 assert.equal(origenLineaCaptura(linea({price_status:'sin_precio',price_origin:null,unit_price:null})),'sin precio');
});

test('CA-102 y CA-103: sin precio, sin cargo, incluido y sin cotizar; nunca $0.00 para lo que no tiene precio',()=>{
 const sinPrecio=linea({display_name:'Metal-porcelana',price_status:'sin_precio',price_origin:null,unit_price:null,gross_amount:null,line_amount:null,material_mode:null});
 const sinCargo=linea({line_no:2,display_name:'Corona de cortesía',price_status:'sin_cargo',unit_price:'0.00',gross_amount:'0.00',line_amount:'0.00',material_mode:null});
 assert.equal(importeLineaCaptura(sinPrecio),'Sin precio');
 assert.equal(importeLineaCaptura(sinCargo),'Sin cargo');// punto 20: sin importe
 assert.equal(netoLineaCaptura(sinCargo),'Sin cargo');
 assert.equal(cantidadPrecioCaptura(sinCargo),'2');
 assert.equal(importeLineaCaptura({price_status:'incluido'},'Corona zirconia'),'Incluido en Corona zirconia');
 assert.equal(unidadCobroCaptura('incluido'),'incluido');
 assert.equal(cantidadPrecioCaptura({price_status:'incluido',charge_unit:'incluido',quantity:'1'}),'');
 const current={quote:{total:null},lines:[sinPrecio,sinCargo],works:[{work_id:'w1',work_type:'fija',subtotal:null,included_annotations:[{nombre:'Material zirconia',work_line_key:'k1'}]}]};
 const out=html(current);
 assert.match(plano(out),/Total: Sin cotizar/);
 assert.match(out,/Subtotal: Sin cotizar/);
 assert.match(out,/>Sin precio<\/td>/);
 assert.match(out,/>Sin cargo<\/td>/);
 assert.doesNotMatch(out,/\$0\.00 · sin cargo|sin cargo[^<]*\$0\.00/);
 assert.match(out,/Material zirconia: incluido en Metal-porcelana/);
 assert.doesNotMatch(out,/Sin precio[^<]*\$0\.00/);
});

test('CA-102: quien no ve importes lee «faltan precios: …» y ninguna cifra',()=>{
 const current={quote:{total:null},lines:[linea({display_name:'Metal-porcelana',price_status:'sin_precio',price_origin:null,unit_price:null,gross_amount:null,line_amount:null,material_mode:null}),linea({line_no:2})],works:[]};
 assert.equal(textoFaltanPreciosCaptura(current),'faltan precios: Metal-porcelana');
 const out=html(current,{verImportes:false});
 assert.match(out,/faltan precios: Metal-porcelana/);
 assert.doesNotMatch(out,/\$\d/);
 assert.doesNotMatch(out,/<table/);
 assert.equal(textoFaltanPreciosCaptura({lines:[linea()]}),null);
});

test('CA-235 (C5): la pantalla muestra el aviso de que el descuento de la línea se quitó',()=>{
 const mensaje=textoDescuentoLineaRetirado({linea:'Hyrax'});
 assert.equal(mensaje,'Se quitó el descuento de Hyrax: el descuento por línea ya no existe. La única rebaja es el 10 % por pago anticipado.');
 const preview={total:'700.00',avisos:[{codigo:'DESCUENTO_RETIRADO',linea_id:'l1',mensaje},{codigo:'OTRO',mensaje:'Otro aviso'}]};
 assert.deepEqual(avisosDescuentoRetiradoCaptura(preview),[{linea_id:'l1',mensaje}]);
 assert.match(renderToStaticMarkup(React.createElement(AvisosDescuentoRetirado,{preview})),/Se quitó el descuento de Hyrax/);
 assert.match(html(null,{preview}),/Se quitó el descuento de Hyrax/);
 assert.match(html(null,{preview}),/Otro aviso/);
});

test('funciones puras del desglose',()=>{
 assert.equal(nombreLineaCaptura({display_name:'Puente provisional (incluye material)',material_mode:'incluye_material'}),'Puente provisional (incluye material)');
 assert.equal(dientesLineaCaptura({teeth:[21,11,12]}),'12, 11, 21');
 assert.equal(textoPreciosFaltantes({conceptos:['A'],economia:false}),'No se puede aceptar: falta el precio de A. Avisa a quien administra los precios.');
});

// Decisiones de cierre de David (2026-10-21), puntos 17, 20, 21 y 23: textos y columnas de la cotización.
test('punto 17: los importes siempre llevan dos decimales y signo de pesos',()=>{
 for(const [v,t] of [['1900','$1,900.00'],['1900.5','$1,900.50'],['1900.00','$1,900.00'],['0','$0.00']]){assert.equal(dineroCaptura(v),t);assert.equal(importeEnPesos(v),t);}
 assert.equal(importeLineaCaptura(linea({gross_amount:'1900.00'})),'$1,900.00');
});
test('punto 20: el ajuste sin motivo tiene su texto literal',()=>{assert.equal(textoAjusteSinMotivo(),'Escribe el motivo del ajuste.');});
test('punto 21: rótulos «{concepto} · versión N», cotización inicial/actual y columna Trabajo',()=>{
 assert.equal(textoRotuloVersionConcepto({concepto:'Corona',version:3}),'Corona · versión 3');// el rótulo existe, pero la cotización ya no lo muestra (David, 2026-12-08)
 assert.equal(textoCotizacionInicial(),'Cotización inicial');assert.equal(textoCotizacionActual(),'Cotización actual');
 const works=[{work_id:'w0',display_name:'Puente'},{work_id:'w1',display_name:'Corona'}];
 assert.equal(trabajoDeLineaCaptura({work_id:'w1'},works),'Trabajo 2: Corona');
 const out=html({quote:{total:'900.00'},lines:[linea({catalog_item_version:'3'})],works:[{work_id:'w1',work_type:'fija',subtotal:'900.00'}]},{works});
 assert.match(out,/<th[^>]*>Concepto<\/th>/);assert.match(out,/Trabajo 2: Corona/);assert.doesNotMatch(out,/versión 3/);
});

test('rediseño (David, 2026-12-08): un trabajo sin líneas también sale, con su subtotal; las etiquetas de origen dicen «Precio especial» y «Precio de la orden»',()=>{
 const out=html({quote:{total:null},lines:[],works:[{work_id:'w9',work_type:'fija',subtotal:null},{work_id:'w1',work_type:'fija',subtotal:'900.00'}]},{works:[{work_id:'w9',display_name:'Puente'},{work_id:'w1',display_name:'Corona'}]});
 assert.match(plano(out),/Trabajo 1: Puente Subtotal: Sin cotizar/);assert.match(plano(out),/Trabajo 2: Corona Subtotal: \$900\.00/);
 const con=html({quote:{total:'900.00'},lines:[linea({price_origin:'especial'}),linea({line_no:2,work_line_key:'k2',price_origin:'orden'})],works:[{work_id:'w1',subtotal:'900.00'}]});
 assert.match(con,/Precio especial/);assert.match(con,/Precio de la orden/);assert.doesNotMatch(con,/origen anterior/i);
 assert.doesNotMatch(html({quote:{total:'900.00'},lines:[linea()],works:[{work_id:'w1',subtotal:'900.00'}]}),/Precio especial|Precio de la orden/);
});
