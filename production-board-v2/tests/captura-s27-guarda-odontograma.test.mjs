import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {sugerenciaArcadaGuarda,bloqueosArcadaGuarda,arcadasVisiblesGuarda,arcadasMarcadas,AVISO_DOS_ARCADAS} from '../apps/web/src/components/captura/guardaArcadaCaptura.mjs';

let vite,ui;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');});
after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const value=(arch,teeth=[])=>({dentition:'adulta',tooth_states:[],works:[{id:id(1),lines:[{line_no:1,line_key:id(2),catalog_item_id:id(3),catalog_item_version:'1',arch,teeth:teeth.map(tooth=>({tooth})),connectors:[]}]}]});
const catalog=[{id:id(3),category:'guardas',revision:'1',definition:{display_name:'Guarda SINTÉTICA',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva'},roles:[]}];
const render=v=>renderToStaticMarkup(React.createElement(ui.default,{value:v,catalog,onChange(){}}));
const botones=html=>[...html.matchAll(/aria-label="Diente (\d+),/g)].map(m=>Number(m[1]));

test('V-174: antes de elegir la arcada, la función pura propone la arcada o dos guardas, sin bloquear',()=>{
 assert.equal(sugerenciaArcadaGuarda({arch:null,teeth:[{tooth:16}]}).mensaje,'Por los dientes marcados, esta guarda es superior.');
 assert.equal(sugerenciaArcadaGuarda({arch:null,teeth:[16,36]}).mensaje,'Marcó dientes de las dos arcadas: se proponen dos guardas, una superior y una inferior.');
 assert.equal(AVISO_DOS_ARCADAS,sugerenciaArcadaGuarda({arch:null,teeth:[16,36]}).mensaje);
 assert.equal(sugerenciaArcadaGuarda({arch:'superior',teeth:[36]}),null);
 assert.equal(sugerenciaArcadaGuarda({arch:'superior',teeth:[16]}),null);
 assert.equal(sugerenciaArcadaGuarda({arch:'ambas',teeth:[16,36]}),null);
 assert.equal(sugerenciaArcadaGuarda({arch:null,teeth:[]}),null);
 assert.deepEqual(arcadasMarcadas([51,85]),['superior','inferior']);
});

test('V-173: con la arcada elegida, cada diente de la otra arcada bloquea con su texto (decisión de David, 2026-10-21)',()=>{
 assert.deepEqual(bloqueosArcadaGuarda({arch:'superior',teeth:[36]}),[{diente:36,mensaje:'El diente 36 es inferior y esta guarda es superior. Quítelo o páselo a una guarda de esa arcada.'}]);
 assert.deepEqual(bloqueosArcadaGuarda({arch:'inferior',teeth:[{tooth:16},{tooth:46}]}).map(b=>b.diente),[16]);
 assert.deepEqual(bloqueosArcadaGuarda({arch:'superior',teeth:[16]}),[]);
 assert.deepEqual(bloqueosArcadaGuarda({arch:null,teeth:[36]}),[]);
 assert.deepEqual(bloqueosArcadaGuarda({arch:'ambas',teeth:[16,36]}),[]);
 const html=render(value('superior',[36]));
 assert.match(html,/role="alert" aria-label="Dientes de la otra arcada"/);
 assert.match(html,/El diente 36 es inferior y esta guarda es superior\. Quítelo o páselo a una guarda de esa arcada\./);
 assert.doesNotMatch(html,/Por los dientes marcados/);
});

test('R-83: arcadas visibles de la guarda',()=>{
 assert.deepEqual(arcadasVisiblesGuarda('superior'),['superior']);
 assert.deepEqual(arcadasVisiblesGuarda('inferior'),['inferior']);
 assert.deepEqual(arcadasVisiblesGuarda('ambas'),['superior','inferior']);
 assert.deepEqual(arcadasVisiblesGuarda('superior',[{tooth:36}]),['superior','inferior']);
});

test('CA-083/CA-082: guarda superior muestra 11-18 y 21-28, no 31-48',()=>{
 const html=render(value('superior'));
 assert.deepEqual(botones(html).sort((a,b)=>a-b),[11,12,13,14,15,16,17,18,21,22,23,24,25,26,27,28]);
 assert.doesNotMatch(html,/Arcada inferior/);
 assert.doesNotMatch(html,/Por los dientes marcados/);
});

test('R-83: guarda inferior solo inferior; ambas muestra las dos',()=>{
 assert.deepEqual(botones(render(value('inferior'))).sort((a,b)=>a-b),[31,32,33,34,35,36,37,38,41,42,43,44,45,46,47,48]);
 assert.equal(botones(render(value('ambas'))).length,32);
});

test('CA-082/V-174/V-173: con el 16 sin arcada propone superior; con 16 y 36 propone dos guardas; el 36 en superior bloquea',()=>{
 const uno=render(value(null,[16]));
 assert.match(uno,/role="status"[^>]*aria-label="Sugerencia de arcada"[^>]*><p[^>]*>Por los dientes marcados, esta guarda es superior\./);
 assert.match(render(value(null,[16,36])),/Marcó dientes de las dos arcadas: se proponen dos guardas, una superior y una inferior\./);
 const otra=render(value('superior',[36]));
 assert.match(otra,/El diente 36 es inferior y esta guarda es superior\./);
 assert.ok(botones(otra).includes(36));
});

test('V-174: fuera de guardas no aparece la sugerencia y se muestran las dos arcadas',()=>{
 const fija=[{...catalog[0],category:'fija'}];
 const html=renderToStaticMarkup(React.createElement(ui.default,{value:value(null,[16]),catalog:fija,onChange(){}}));
 assert.doesNotMatch(html,/Por los dientes marcados/);
 assert.equal(botones(html).length,32);
});
