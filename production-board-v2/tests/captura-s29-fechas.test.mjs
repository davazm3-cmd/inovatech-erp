import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {z} from 'zod';
import {ETIQUETAS_FECHAS_CAPTURA,textoFechaCaptura,mensajeFechaDeseadaPasada,mensajeFechaConHora,MENSAJE_FECHA_TRABAJO_UNICO,traeHoraFechaCaptura,resolverFechasDeseadasCaptura} from '../shared/captura-fechas.mjs';
import {problemasCaptura} from '../apps/api/src/captura-errors.js';
import {htmlHojaProduccion} from '../apps/web/src/components/captura/hojaProduccion.mjs';
let vite,ui;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});
after(async()=>vite?.close());

test('CA-121: tres nombres fijos y «Sin fecha» para la que falta',()=>{
 assert.deepEqual({...ETIQUETAS_FECHAS_CAPTURA},{deseada:'Fecha deseada',recepcion:'Fecha de recepción',compromiso:'Fecha compromiso'});
 for(const v of [null,undefined,''])assert.equal(textoFechaCaptura(v),'Sin fecha');
 assert.equal(textoFechaCaptura('2026-08-14'),'14 de agosto de 2026');
});
test('CA-121: la hoja de producción nombra las tres fechas y dice «Sin fecha», nunca URGENTE',()=>{
 const d={folio:'O-1',patient:'P',identity:{},sent_items:[],scan_links:[],received_at:null,works:[{work_id:'w',name:'Guarda',urgent:false,quantity:'1',requested_due_date:null,committed_due_date:null,lines:[],proofs:[]}]};
 const s=htmlHojaProduccion(d,{printedAt:'hoy'});
 for(const n of ['Fecha de recepción','Fecha deseada','Fecha compromiso'])assert.match(s,new RegExp(`<strong>${n}:</strong> Sin fecha`));
 assert.doesNotMatch(s,/URGENTE/);
 d.works[0].requested_due_date='2026-08-20';d.works[0].committed_due_date='2026-08-14';
 const t=htmlHojaProduccion(d,{printedAt:'hoy'});
 assert.match(t,/Fecha deseada:<\/strong> 20 de agosto de 2026/);assert.match(t,/Fecha compromiso:<\/strong> 14 de agosto de 2026/);
 // La recepción es un instante: la hoja imprime received_date (su día en la zona del laboratorio, calculado en el servidor),
 // nunca la fecha UTC del instante. 19:30 del 20-oct en UTC-6 es 01:30Z del 21-oct.
 d.received_at='2026-10-21T01:30:00.000Z';d.received_date='2026-10-20';
 const u=htmlHojaProduccion(d,{printedAt:'hoy'});
 assert.match(u,/Fecha de recepción:<\/strong> 20 de octubre de 2026/);assert.doesNotMatch(u,/21 de octubre/);
 assert.equal(textoFechaCaptura('2026-10-21T01:30:00.000Z'),'2026-10-21T01:30:00.000Z');
});
test('CA-122: textos V-050 y V-328 literales; la fecha con hora es FORMATO_INVALIDO',()=>{
 assert.equal(mensajeFechaDeseadaPasada('2026-08-09'),'La fecha deseada (2026-08-09) ya pasó. Elige hoy o una fecha posterior.');
 assert.equal(mensajeFechaConHora('fecha deseada'),'La fecha deseada lleva solo el día, sin hora.');
 assert.ok(traeHoraFechaCaptura('2026-08-20T10:00:00Z'));assert.ok(!traeHoraFechaCaptura('2026-08-20'));
 const schema=z.object({header:z.object({requested_due_date:z.iso.date().nullable()}),works:z.array(z.object({requested_due_date:z.iso.date().nullable()}))});
 const value={header:{requested_due_date:'2026-08-20T10:00:00Z'},works:[{requested_due_date:'2026-08-20 08:00'}]};
 const r=schema.safeParse(value);assert.equal(r.success,false);
 const p=problemasCaptura(r.error.issues,value);
 assert.deepEqual(p.field_errors.map(x=>[x.campo,x.codigo,x.mensaje]),[['header.requested_due_date','FORMATO_INVALIDO','La fecha deseada lleva solo el día, sin hora.']]);
 assert.deepEqual(p.work_errors.map(x=>[x.codigo,x.mensaje]),[['FORMATO_INVALIDO','La fecha deseada lleva solo el día, sin hora.']]);
 const c=z.object({committed_due_date:z.iso.date()});const vc={committed_due_date:'2026-08-14T00:00:00Z'};
 assert.equal(problemasCaptura(c.safeParse(vc).error.issues,vc).field_errors[0].mensaje,'La fecha compromiso lleva solo el día, sin hora.');
 const mal={header:{requested_due_date:'mañana'},works:[]};
 assert.match(problemasCaptura(schema.safeParse({...mal,works:[]}).error.issues,mal).field_errors[0].mensaje,/no tiene un formato válido/);
});
test('CA-237: un trabajo sin fecha propia hereda la de la orden; uno solo no admite la suya (V-329)',()=>{
 assert.deepEqual(resolverFechasDeseadasCaptura({fecha_orden:'2026-08-20',trabajos:[{id:'a',requested_due_date:'2026-08-25'},{id:'b'}]}),[{work_id:'a',requested_due_date:'2026-08-25'},{work_id:'b',requested_due_date:'2026-08-20'}]);
 const e=(()=>{try{resolverFechasDeseadasCaptura({fecha_orden:null,trabajos:[{id:'a',requested_due_date:'2026-08-25'}]});}catch(x){return x;}})();
 assert.equal(e.code,'CAMPO_NO_PERMITIDO');assert.equal(e.status,400);
 assert.equal(MENSAJE_FECHA_TRABAJO_UNICO,'La orden tiene un solo trabajo: su fecha deseada es la de la orden.');
});
test('CA-237: el editor manda null a los trabajos que valen la de la orden y vacía la del trabajo único',()=>{
 const dos={header:{requested_due_date:'2026-08-20'},works:[{id:'a',requested_due_date:'2026-08-25'},{id:'b',requested_due_date:''},{id:'c',requested_due_date:'2026-08-20'}]};
 const n=ui.normalizarFechasDeseadasCaptura(dos);
 assert.equal(n.header,'2026-08-20');assert.deepEqual(n.works.map(w=>w.requested_due_date),['2026-08-25','','']);
 const uno=ui.normalizarFechasDeseadasCaptura({header:{requested_due_date:''},works:[{id:'a',requested_due_date:'2026-08-25'}]});
 assert.equal(uno.header,'2026-08-25');assert.deepEqual(uno.works.map(w=>w.requested_due_date),['']);
 const conOrden=ui.normalizarFechasDeseadasCaptura({header:{requested_due_date:'2026-08-20'},works:[{id:'a',requested_due_date:'2026-08-25'}]});
 assert.equal(conOrden.header,'2026-08-20');
});
