import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

let vite,RevisionOrdenFormulario,CotizacionCaptura;
before(async()=>{
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({RevisionOrdenFormulario}=await vite.ssrLoadModule('/src/components/captura/RevisionOrdenPanel.jsx'));
 ({default:CotizacionCaptura}=await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx'));
});
after(async()=>vite?.close());

test('CA-224: revisión muestra fecha propuesta y concepto de origen fuera del campo editable',()=>{
 const order={order_id:'synthetic-order',cycle:{review_status:'en_revision'},header:{requested_due_date:'2026-10-22'},works:[{work_id:'synthetic-work',description:'Puente SINTÉTICO'}]};
 const proposal={work_id:'synthetic-work',proposed_due_date:'2026-10-25',proposal_base_date:'2026-10-17',proposal_business_days:6,proposal_item_name:'Concepto más lento SINTÉTICO'};
 const html=renderToStaticMarkup(React.createElement(RevisionOrdenFormulario,{order,contextId:'synthetic-context',dateProposals:[proposal],permissions:{lab:['ordenes.revisar','ordenes.leer']}}));
 assert.match(html,/Propuesta de fecha para Puente SINTÉTICO: 25 oct 2026/);
 assert.match(html,/Origen: recepción 17 oct 2026; concepto de mayor plazo Concepto más lento SINTÉTICO \(6 días hábiles\)/);
 assert.equal((html.match(/type="date"/g)??[]).length,1,'solo el compromiso es editable');
});
