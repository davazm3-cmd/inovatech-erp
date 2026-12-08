import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {comparacionCotizacionCaptura,textoVersionConceptoCaptura,textoEstadoComparacionCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';

// S41-T1: CA-113 (inicial junto a la nueva), CA-114 (versión del concepto en la línea), CA-115 (vista lado a lado). Datos SINTÉTICOS.
let vite,CotizacionCaptura;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:CotizacionCaptura}=await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx'));
});
after(async()=>vite?.close());
const linea=extra=>({line_no:1,work_id:'w1',work_line_key:'k1',line_kind:'concepto',price_key:'unico',display_name:'Incrustación',catalog_item_version:'3',teeth:[36],charge_unit:'pieza',quantity:'1.0000',unit_price:'900.00',price_status:'con_precio',price_origin:'lista',gross_amount:'900.00',line_amount:'900.00',...extra});
const registro=(rev,total,lines)=>({quote:{quote_revision:rev,total},works:[],lines});
const inicial=registro(1,'900.00',[linea()]);
const actual=registro(2,'1150.00',[linea(),linea({line_no:2,work_line_key:'k2',display_name:'Corona',catalog_item_version:'2',unit_price:'250.00',gross_amount:'250.00',line_amount:'250.00'})]);
const html=(props)=>renderToStaticMarkup(React.createElement(CotizacionCaptura,{commercialAccess:{canRead:true,canEdit:false},...props}));

test('CA-114: la línea de la cotización muestra la versión del concepto; sin versión no inventa texto',()=>{
 assert.equal(textoVersionConceptoCaptura(linea()),'versión 3');
 assert.equal(textoVersionConceptoCaptura(linea({catalog_item_version:null})),'');
 // David, 2026-12-08: la cotización ya no muestra «· versión N» junto al concepto.
 assert.doesNotMatch(html({current:inicial}),/versión/);
 assert.match(html({current:inicial}),/Incrustación/);
});
test('CA-115: comparación lado a lado con línea nueva, totales inicial y actual',()=>{
 const c=comparacionCotizacionCaptura(inicial,actual);
 assert.deepEqual(c.filas.map(f=>[f.nombre,f.inicial,f.actual,f.estado]),[['Incrustación','$900.00','$900.00','igual'],['Corona',null,'$250.00','nueva']]);
 assert.equal(c.totalInicial,'$900.00');assert.equal(c.totalActual,'$1,150.00');
 assert.equal(textoEstadoComparacionCaptura('nueva'),'línea nueva');
});
test('CA-115: línea con precio distinto, línea quitada y precio nuevo a partir de la inicial',()=>{
 const cambio=registro(2,'1000.00',[linea({line_amount:'1000.00',gross_amount:'1000.00',unit_price:'1000.00'})]);
 assert.equal(comparacionCotizacionCaptura(inicial,cambio).filas[0].estado,'cambio');
 const quitada=comparacionCotizacionCaptura(actual,inicial).filas.find(f=>f.estado==='quitada');assert.equal(quitada.nombre,'Corona');assert.equal(quitada.actual,null);
});
test('CA-113: sin recotización (misma revisión o sin inicial) no hay comparación; con ella aparece junto a las dos cotizaciones',()=>{
 assert.equal(comparacionCotizacionCaptura(inicial,inicial),null);
 assert.equal(comparacionCotizacionCaptura(null,actual),null);
 assert.equal(comparacionCotizacionCaptura(inicial,null),null);
 const solo=html({initial:inicial,current:inicial});assert.doesNotMatch(solo,/Cotización inicial y actual/);
 const con=html({initial:inicial,current:actual});
 assert.match(con,/Ver cotización inicial/);assert.match(con,/Desglose de cotización inicial/);assert.match(con,/Desglose de cotización actual/);
 assert.doesNotMatch(solo,/Ver cotización inicial|Desglose de cotización inicial/,'la inicial no se repite si es la vigente');
 assert.match(con,/Comparación de la cotización inicial con la actual/);assert.match(con,/Total inicial: \$900\.00/);assert.match(con,/Total actual: \$1,150\.00/);assert.match(con,/línea nueva/);
});
test('CA-113 (DEC-CAP-76): quien no ve importes no recibe la comparación ni ningún importe',()=>{
 const sin=html({verImportes:false,initial:inicial,current:actual});
 assert.doesNotMatch(sin,/Comparación|\$\d|Total/);
});
