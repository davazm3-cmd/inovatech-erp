// Observaciones de Captura del 2026-11-12: en pantalla las fechas van en formato largo («20 de noviembre de 2026»), también
// la propuesta del laboratorio y la base de recepción; los campos editables siguen siendo type="date" (AAAA-MM-DD).
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

let vite,AltaDirectaAceptacion,RevisionOrdenFormulario,CompromisoRestauracion;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({default:AltaDirectaAceptacion}=await vite.ssrLoadModule('/src/components/captura/AltaDirectaAceptacion.jsx'));
 ({RevisionOrdenFormulario}=await vite.ssrLoadModule('/src/components/captura/RevisionOrdenPanel.jsx'));
 ({default:CompromisoRestauracion}=await vite.ssrLoadModule('/src/components/captura/CompromisoRestauracion.jsx'));
});
after(async()=>vite?.close());
const sinIso=html=>assert.doesNotMatch(html.replace(/value="[^"]*"|min="[^"]*"/g,''),/\d{4}-\d{2}-\d{2}/,'ninguna fecha AAAA-MM-DD fuera de los campos');

test('alta y aceptación directa: fecha deseada y propuesta del laboratorio en formato largo',()=>{
 const form={header:{requested_due_date:'2026-11-20'},works:[{id:'w-a',requested_due_date:''}]};
 const preview={laboratory_today:'2026-11-13',sites:[],date_reasons:[],date_proposals:[{client_work_key:'w-a',proposed_due_date:'2026-11-24'}]};
 const html=renderToStaticMarkup(React.createElement(AltaDirectaAceptacion,{form,preview,onSubmit(){}}));
 assert.match(html,/Fecha deseada: 20 de noviembre de 2026/);
 assert.match(html,/24 de noviembre de 2026/);
 sinIso(html);
});

test('revisión: fecha deseada, propuesta y recepción en formato largo; «sin fecha» sin recepción',()=>{
 const order={order_id:'o',cycle:{review_status:'en_revision'},header:{requested_due_date:'2026-11-20'},works:[{work_id:'w',description:'Corona SINTÉTICA'}]};
 const props=p=>({order,contextId:'c',dateProposals:[p],permissions:{lab:['ordenes.revisar','ordenes.leer']}});
 const html=renderToStaticMarkup(React.createElement(RevisionOrdenFormulario,props({work_id:'w',proposed_due_date:'2026-11-24',proposal_base_date:'2026-11-13',proposal_business_days:5,proposal_item_name:'Concepto SINTÉTICO'})));
 assert.match(html,/Fecha deseada: 20 de noviembre de 2026/);
 assert.match(html,/Propuesta de fecha para Corona SINTÉTICA: 24 de noviembre de 2026/);
 assert.match(html,/recepción 13 de noviembre de 2026/);
 sinIso(html);
 const sin=renderToStaticMarkup(React.createElement(RevisionOrdenFormulario,props({work_id:'w',proposed_due_date:'2026-11-24',proposal_base_date:null,proposal_business_days:5,proposal_item_name:'Concepto SINTÉTICO'})));
 assert.match(sin,/recepción sin fecha/);
});

test('compromiso al restaurar o editar: fecha deseada en formato largo',()=>{
 const html=renderToStaticMarkup(React.createElement(CompromisoRestauracion,{metadata:{laboratory_today:'2026-11-13',header_requested_due_date:'2026-11-20',date_reasons:[]},work:{work_id:'w',requested_due_date:null},value:{},onChange(){}}));
 assert.match(html,/Fecha deseada: 20 de noviembre de 2026/);
 sinIso(html);
});
