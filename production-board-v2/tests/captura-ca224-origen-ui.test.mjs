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
 assert.match(html,/Propuesta de fecha para Puente SINTÉTICO: 2026-10-25/);
 assert.match(html,/Origen: recepción 2026-10-17; concepto de mayor plazo Concepto más lento SINTÉTICO \(6 días hábiles\)/);
 assert.equal((html.match(/type="date"/g)??[]).length,1,'solo el compromiso es editable');
});

test('CA-224: recargo expone importe calculado y porcentaje y base fijados',()=>{
 const current={quote:{total:'120.00'},works:[{work_id:'synthetic-work',subtotal:'100.00',dentist_discount_amount:'0.00',urgency_amount:'20.00',urgency_pct:'20',urgency_base:'100.00'}],lines:[]};
 const html=renderToStaticMarkup(React.createElement(CotizacionCaptura,{commercialAccess:{canRead:true,canEdit:false},current}));
 assert.match(html,/Urgencia calculada: \$20\.00/);
 assert.match(html,/porcentaje fijado por el laboratorio: 20% sobre \$100\.00/);
 assert.doesNotMatch(html,/name="urgency_amount"|name="urgency_base"/);
});
