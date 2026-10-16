import {avisosQuitarUrgenciaCaptura} from './urgencia-ui.mjs';
// V-320: se monta junto a la casilla «Urgente» del formulario de edición, antes de guardar.
export default function AvisosQuitarUrgencia({trabajos,cotizacion}){
 return <>{avisosQuitarUrgenciaCaptura({trabajos,cotizacion}).map(a=><p key={a.work_id??a.trabajo} data-capture-id="captura.cotizacion-captura.estado-03" data-capture-kind="estado" data-capture-instance={String(a.trabajo)} data-help-id="captura.cotizacion" role="status">{a.mensaje}</p>)}</>;
}
