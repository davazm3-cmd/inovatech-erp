import{leerSnapshotClinicoCaptura}from'./captura-motivos.js';
import {leerOrdenCaptura}from'./captura-ordenes.js';
import {cargarCatalogoOdontograma,validarCapturaOdontograma}from'./captura-odontograma.js';
import {normalizarDeduccionesCaptura,leerAvisoUnilateral} from './captura-deducciones.js';
import {reporteClinicoCaptura}from'../../../../shared/captura-reporte-clinico.mjs';
// Read-only, current actor/object scope first. Versioned technical catalog, no quotation or write side effects.
export async function leerReporteClinicoCaptura(c,config,auth,{orderId,contextId}){
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId);
 const snapshot=await leerSnapshotClinicoCaptura(c,config,dto);
 const graph={dentition:dto.header.dentition,tooth_states:dto.tooth_states,works:dto.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
 const catalog=await cargarCatalogoOdontograma(c,config,graph),deductions=await normalizarDeduccionesCaptura(c,config,graph,catalog,{avisoUnilateral:await leerAvisoUnilateral(c,config)}),validation=validarCapturaOdontograma(deductions.captura,catalog);
 const vivo=reporteClinicoCaptura(validation,deductions);
 // El snapshot guardado no persiste la deduccion (datos para activar la celda, V-155): se reinyecta desde el calculo vivo.
 if(snapshot)snapshot.warnings=snapshot.warnings.map(w=>{const v=w.deduccion?null:vivo.warnings.find(x=>x.deduccion&&x.code===w.code&&x.trabajo===w.trabajo&&x.linea===w.linea);return v?{...w,deduccion:v.deduccion}:w;});
 return{order_revision:dto.revision,header_revision:dto.header_revision,work_revisions:dto.works.map(w=>({work_id:w.work_id,revision:w.work_revision})),...vivo,...(snapshot??{})};
}
