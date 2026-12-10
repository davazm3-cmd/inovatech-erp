import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
import{textoConfirmacionCancelacion}from'../apps/web/src/components/captura/estadoOrdenFormulario.mjs';
const base='Cancelar la orden OT-1. Dejará de contar para finanzas y su desglose quedará en la historia. Un administrador puede descancelarla mientras no esté terminada.';
// David, 2026-12-09: en producción no se ofrece descancelar después.
const baseProduccion='Cancelar la orden OT-1. Dejará de contar para finanzas y su desglose quedará en la historia.';const produccion=' Sus unidades de producción se cerrarán sin marcarse entregadas y la orden ya no se podrá descancelar.';
test('R-191 §10.22: texto exacto base',()=>assert.equal(textoConfirmacionCancelacion({folio:'OT-1'}),base));
test('caso y producción agregan su frase literal',()=>{
 assert.equal(textoConfirmacionCancelacion({folio:'OT-1',case_other_orders:2}),base+' Esta orden es parte de un caso con 2 órdenes más. Cancelarla no toca las demás.');
 assert.equal(textoConfirmacionCancelacion({folio:'OT-1',in_production:true}),baseProduccion+produccion);
 assert.equal(textoConfirmacionCancelacion({folio:'OT-1',case_other_orders:1,in_production:true}),baseProduccion+' Esta orden es parte de un caso con 1 orden más. Cancelarla no toca las demás.'+produccion);
});
test('nunca dice «no se puede deshacer»',()=>assert.ok(!/deshacer|no se deshace/i.test(textoConfirmacionCancelacion({folio:'X',case_other_orders:1,in_production:true}))));
test('el panel pide la confirmación antes de enviar la cancelación',()=>{
 const s=readFileSync(new URL('../apps/web/src/components/captura/EstadoOrdenPanel.jsx',import.meta.url),'utf8');
 assert.match(s,/action==='cancelar'&&!confirmingCancel/);assert.match(s,/textoConfirmacionCancelacion\(data\)/);
});
