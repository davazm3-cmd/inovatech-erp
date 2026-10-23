import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {origenLineaCaptura,unidadCobroCaptura,cantidadPrecioCaptura,importeLineaCaptura,netoLineaCaptura,dineroCaptura,trabajoDeLineaCaptura,textoUrgenciaCaptura,textoFaltanPreciosCaptura,avisosDescuentoRetiradoCaptura,nombreLineaCaptura,dientesLineaCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';
import {PARRAFO_COMUN_COMO_SE_CALCULA,TEXTO_COMO_SE_CALCULA_POR_TIPO} from '../apps/web/src/components/captura/textos-como-se-calcula.mjs';
import {importeEnPesos,textoAjusteSinMotivo,textoRotuloVersionConcepto,textoCotizacionInicial,textoCotizacionActual,textoAvisoUrgenciaFijadaTitulo,textoAvisoUrgenciaFijadaCuerpo,textoDescuentoSeQuitara,textoPreciosFaltantes} from '../shared/captura-textos-cotizacion.mjs';

let vite,CotizacionCaptura,PanelComoSeCalcula,AvisosDescuentoRetirado;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:CotizacionCaptura,AvisosDescuentoRetirado}=await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx'));
 ({default:PanelComoSeCalcula}=await vite.ssrLoadModule('/src/components/captura/PanelComoSeCalcula.jsx'));
});
after(async()=>vite?.close());

const linea=extra=>({line_no:1,work_id:'w1',work_line_key:'k1',line_kind:'concepto',display_name:'Provisional PMMA fresado',material_mode:'incluye_material',teeth:[45,37],charge_unit:'pieza',quantity:'2.0000',unit_price:'450.00',price_status:'con_precio',price_origin:'lista',gross_amount:'900.00',line_amount:'900.00',...extra});
const acceso={canRead:true,canEdit:false};
const html=(current,props={})=>renderToStaticMarkup(React.createElement(CotizacionCaptura,{commercialAccess:acceso,current,...props}));

test('CA-090: la línea dice concepto (incluye material), dientes, unidad, cantidad × precio, origen e importe; el pie, subtotal, urgencia y total',()=>{
 const current={quote:{total:'1170.00'},lines:[linea()],works:[{work_id:'w1',work_type:'fija',subtotal:'900.00',dentist_discount_amount:'0.00',urgency_pct:'30.00',urgency_base:'900.00',urgency_amount:'270.00'}]};
 const out=html(current);
 assert.match(out,/Provisional PMMA fresado \(incluye material\)/);
 assert.match(out,/<td>45, 37<\/td>/);
 assert.match(out,/<td>por pieza<\/td>/);
 assert.match(out,/2 × \$450\.00/);
 assert.match(out,/<td>lista<\/td>/);
 assert.match(out,/<td>\$900\.00<\/td>/);
 assert.match(out,/Subtotal: \$900\.00/);
 assert.match(out,/Urgencia 30 % sobre \$900\.00 = \$270\.00/);
 assert.match(out,/Total: \$1,170\.00/);
 assert.doesNotMatch(out,/Descuento del dentista/);
});

test('CA-090: el panel «¿Cómo se calcula?» lleva el texto fijo del tipo y el párrafo común de la SPEC',()=>{
 const out=renderToStaticMarkup(React.createElement(PanelComoSeCalcula,{works:[{work_type:'fija'},{work_type:'fija'}]}));
 assert.match(out,/¿Cómo se calcula\?/);
 assert.ok(out.includes('Cada pieza se cobra con su mano de obra más su material.'));
 assert.ok(out.includes('Un diente ausente solo se cobra como póntico.'));
 assert.ok(out.includes(PARRAFO_COMUN_COMO_SE_CALCULA.replaceAll('"','&quot;')));
 assert.equal((out.match(/Cada pieza se cobra/g)??[]).length,1,'el texto del tipo no se repite');
 assert.equal(Object.keys(TEXTO_COMO_SE_CALCULA_POR_TIPO).length,6);
 assert.equal(TEXTO_COMO_SE_CALCULA_POR_TIPO.ortodoncia.texto,'Cada aparato se cobra por unidad.');
 assert.match(html({quote:{total:'1.00'},lines:[],works:[{work_id:'w',work_type:'servicios'}]}),/Cada servicio se cobra según su unidad/);
});

test('CA-099: cada línea dice su origen literal',()=>{
 assert.equal(origenLineaCaptura(linea()),'lista');
 assert.equal(origenLineaCaptura(linea({price_origin:'especial'})),'especial');
 assert.equal(origenLineaCaptura(linea({price_origin:'segmento',origin_segment_name:'Convenio',origin_segment_pct:'10.0000',origin_segment_step:'decena',origin_list_price:'450.00',unit_price:'410.00'})),'segmento (regla): Convenio, −10 % a la decena sobre lista $450.00');
 assert.equal(origenLineaCaptura(linea({price_origin:'segmento_excepcion',origin_segment_name:'Convenio'})),'segmento (excepción): Convenio');
 assert.equal(origenLineaCaptura(linea({price_status:'sin_precio',price_origin:null,unit_price:null})),'sin precio');
 const out=html({quote:{total:null},lines:[linea({price_origin:'segmento',origin_segment_name:'Convenio',origin_segment_pct:'10.0000',origin_segment_step:'decena',origin_list_price:'450.00'})],works:[]});
 assert.match(out,/segmento \(regla\): Convenio, −10 % a la decena sobre lista \$450\.00/);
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
 assert.match(out,/Total: Sin cotizar/);
 assert.match(out,/Subtotal: Sin cotizar/);
 assert.match(out,/<td>Sin precio<\/td>/);
 assert.match(out,/<td>Sin cargo<\/td>/);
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

test('CA-235: antes de guardar, la pantalla avisa que el descuento se quitará (V-319)',()=>{
 const mensaje=textoDescuentoSeQuitara({linea:'Hyrax',que:'el concepto'});
 assert.equal(mensaje,'El descuento de Hyrax se quitará porque cambió el concepto.');
 const preview={total:'700.00',avisos:[{codigo:'DESCUENTO_RETIRADO',linea_id:'l1',mensaje},{codigo:'OTRO',mensaje:'Otro aviso'}]};
 assert.deepEqual(avisosDescuentoRetiradoCaptura(preview),[{linea_id:'l1',mensaje}]);
 assert.match(renderToStaticMarkup(React.createElement(AvisosDescuentoRetirado,{preview})),/El descuento de Hyrax se quitará porque cambió el concepto\./);
 assert.match(html(null,{preview}),/El descuento de Hyrax se quitará porque cambió el concepto\./);
 assert.match(html(null,{preview}),/Otro aviso/);
});

test('funciones puras del desglose',()=>{
 assert.equal(textoUrgenciaCaptura({urgency_pct:'30.00',urgency_base:'900.00'}),'Urgencia 30 % sobre $900.00');
 assert.equal(textoUrgenciaCaptura({urgency_pct:null}),null);
 assert.equal(nombreLineaCaptura({display_name:'Puente provisional (incluye material)',material_mode:'incluye_material'}),'Puente provisional (incluye material)');
 assert.equal(dientesLineaCaptura({teeth:[21,11,12]}),'12, 11, 21');
 assert.equal(textoPreciosFaltantes({conceptos:['A'],economia:false}),'No se puede aceptar: falta el precio de A. Avise a quien administra los precios.');
});

// Decisiones de cierre de David (2026-10-21), puntos 17, 20, 21 y 23: textos y columnas de la cotización.
test('punto 17: los importes siempre llevan dos decimales y signo de pesos',()=>{
 for(const [v,t] of [['1900','$1,900.00'],['1900.5','$1,900.50'],['1900.00','$1,900.00'],['0','$0.00']]){assert.equal(dineroCaptura(v),t);assert.equal(importeEnPesos(v),t);}
 assert.equal(importeLineaCaptura(linea({gross_amount:'1900.00'})),'$1,900.00');
});
test('punto 20: el ajuste sin motivo tiene su texto literal',()=>{assert.equal(textoAjusteSinMotivo(),'Escriba el motivo del ajuste.');});
test('punto 21: rótulos «{concepto} · versión N», cotización inicial/actual y columna Trabajo',()=>{
 assert.equal(textoRotuloVersionConcepto({concepto:'Corona',version:3}),'Corona · versión 3');
 assert.equal(textoCotizacionInicial(),'Cotización inicial');assert.equal(textoCotizacionActual(),'Cotización actual');
 const works=[{work_id:'w0',display_name:'Puente'},{work_id:'w1',display_name:'Corona'}];
 assert.equal(trabajoDeLineaCaptura({work_id:'w1'},works),'Trabajo 2: Corona');
 const out=html({quote:{total:'900.00'},lines:[linea({catalog_item_version:'3'})],works:[{work_id:'w1',work_type:'fija',subtotal:'900.00'}]},{works});
 assert.match(out,/<th>Trabajo<\/th><th>Concepto<\/th>/);assert.match(out,/<td>Trabajo 2: Corona<\/td>/);assert.match(out,/ · versión 3/);
});
test('punto 23: aviso de urgencia «Urgencia fijada · {folio}» / «{n} % en {trabajo}»',()=>{
 assert.equal(textoAvisoUrgenciaFijadaTitulo({folio:'ORD-0042'}),'Urgencia fijada · ORD-0042');
 assert.equal(textoAvisoUrgenciaFijadaCuerpo({pct:'30.5',trabajo:'Trabajo 1'}),'30.5 % en Trabajo 1');
});
