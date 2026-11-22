import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

let vite,Aviso;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});Aviso=(await vite.ssrLoadModule('/src/components/captura/AvisoCeldaInactiva.jsx')).default;});
after(async()=>vite?.close());
const props={tipo:'Parcial acrílica SINTÉTICA',variante:null,extension:'unilateral',desde:4,hasta:7,dientes:[14,15,16,17],ganchos:[]};
const html=extra=>renderToStaticMarkup(React.createElement(Aviso,{...props,...extra}));
const LITERAL='No hay precio para Parcial acrílica SINTÉTICA, unilateral, 4 a 7 piezas, deducido de los dientes 14, 15, 16, 17 y los ganchos ninguno.';

test('CA-075/V-155: con permiso muestra el texto literal y el botón para activar la celda',()=>{
 const out=html({puedeActivar:true});
 assert.ok(out.includes(LITERAL));
 assert.ok(out.includes('Puedes activar esa celda (solo quien administra el catálogo), marcar «diseño bilateral» si esa celda existe, o cambiar el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.'));
 assert.match(out,/Activar esa celda<\/button>/);
 assert.doesNotMatch(out,/Avisa a quien administra el catálogo\./);
});

test('CA-075/V-156: sin permiso no aparece el botón y dice a quién avisar',()=>{
 const out=html({puedeActivar:false});
 assert.ok(out.includes(LITERAL));
 assert.doesNotMatch(out,/Activar esa celda/);
 assert.doesNotMatch(out,/Puedes activar esa celda/);
 assert.match(out,/Avisa a quien administra el catálogo\./);
 assert.match(out,/Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar\./);
});

test('V-155: con variante y rango abierto',()=>{
 const out=html({variante:'Flexible',extension:'bilateral',desde:8,hasta:null,ganchos:[14],puedeActivar:true});
 assert.ok(out.includes('No hay precio para Parcial acrílica SINTÉTICA · Flexible, bilateral, 8 o más piezas'));
 assert.ok(out.includes('los ganchos 14.'));
});

import {mensajesClinicos} from '../shared/captura-reporte-clinico.mjs';
test('CA-075 S25: el reporte clínico reenvía solo los datos de la celda deducida',()=>{
 const [m]=mensajesClinicos([{codigo:'V-155',mensaje:'Celda inactiva.',deduccion:{concepto:'Parcial acrílica',desde:4,hasta:7,arcada:'superior',extension:'unilateral',piezas:4,dientes:[14,15,16,17],ganchos:[],paciente:'x'}}],'aviso');
 assert.deepEqual(m.deduccion,{concepto:'Parcial acrílica',desde:4,hasta:7,arcada:'superior',extension:'unilateral',piezas:4,dientes:[14,15,16,17],ganchos:[]});
});
