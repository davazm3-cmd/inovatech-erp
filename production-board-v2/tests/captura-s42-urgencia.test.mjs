import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {avisosQuitarUrgenciaCaptura} from '../apps/web/src/components/captura/urgencia-ui.mjs';
import {textoQuitarUrgencia} from '../shared/captura-textos-cotizacion.mjs';

let vite,Avisos;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:Avisos}=await vite.ssrLoadModule('/src/components/captura/AvisosQuitarUrgencia.jsx'));
});
after(async()=>vite?.close());

const cotizacion={works:[{work_id:'w1',urgency_pct:'30.0000'},{work_id:'w2',urgency_pct:'12.5000'},{work_id:'w3',urgency_pct:null}]};
test('V-320: el texto literal de la SPEC',()=>{
 assert.equal(textoQuitarUrgencia({n:2,pct:'30'}),'Al quitar la urgencia del trabajo 2 se quita su recargo de 30 %.');
});
test('CA-130: avisa solo del trabajo desmarcado que tenía % guardado, con número de trabajo y % sin ceros sobrantes',()=>{
 const r=avisosQuitarUrgenciaCaptura({cotizacion,trabajos:[{id:'w1',urgent:false},{id:'w2',urgent:true},{work_id:'w3',urgent:false}]});
 assert.deepEqual(r.map(a=>a.mensaje),['Al quitar la urgencia del trabajo 1 se quita su recargo de 30 %.']);
 const dos=avisosQuitarUrgenciaCaptura({cotizacion,trabajos:[{id:'w1',urgent:true},{id:'w2',urgent:false}]});
 assert.equal(dos[0].mensaje,'Al quitar la urgencia del trabajo 2 se quita su recargo de 12.5 %.');
});
test('CA-130: sin cotización, sin % guardado, trabajo nuevo o entrada vacía no avisan',()=>{
 assert.deepEqual(avisosQuitarUrgenciaCaptura(),[]);
 assert.deepEqual(avisosQuitarUrgenciaCaptura({trabajos:[{id:'w1',urgent:false}],cotizacion:null}),[]);
 assert.deepEqual(avisosQuitarUrgenciaCaptura({trabajos:[{id:'nuevo',urgent:false}],cotizacion}),[]);
 assert.deepEqual(avisosQuitarUrgenciaCaptura({trabajos:[{id:'w1'}],cotizacion}),[]);
});
test('V-320: el componente pinta el aviso con role status',()=>{
 const out=renderToStaticMarkup(React.createElement(Avisos,{cotizacion,trabajos:[{id:'w1',urgent:false}]}));
 assert.match(out,/role="status"/);assert.match(out,/Al quitar la urgencia del trabajo 1 se quita su recargo de 30 %\./);
 assert.equal(renderToStaticMarkup(React.createElement(Avisos,{cotizacion,trabajos:[{id:'w1',urgent:true}]})),'');
});
