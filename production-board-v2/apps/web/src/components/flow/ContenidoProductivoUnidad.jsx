import {esCampoFormatoImplante,textoFormatoImplante,ETIQUETAS_FORMATO_IMPLANTE} from '../../../../../shared/captura-formato-implante.mjs';
import { fecha, fechaHora } from '@/lib/fechas';
const COLOR_LABEL={work:'Trabajo',substrate:'Sustrato',gum:'Encía'};
const MARCA_LABEL={se_extraera:'Se extraerá',erupcion_o_brackets:'Erupción o brackets',reservorio:'Reservorio',otro:'Otra marca'};

// Lectura clínica vigente en el nodo actual. El servidor elige las revisiones;
// esta vista no infiere contenido a partir de la última revisión de la orden.
export default function ContenidoProductivoUnidad({contenido}) {
 if(!contenido)return null;
 const work=contenido.work,lines=work?.lines??[];
 return <section className="border-b px-5 py-4" aria-label="Contenido para esta estación">
  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-foreground">Contenido para esta estación</h3>
  <p className="mt-1 text-xs text-muted-foreground">{contenido.station_label} · paso {contenido.node_ordinal} · revisión clínica {contenido.effective_work_revision}</p>
  {contenido.pending_change&&<p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Hay un cambio aprobado para un paso posterior{contenido.pending_header_change?' en los datos comunes de la orden':''}. Continúa este paso con el contenido mostrado aquí.</p>}
  {work?<>
   <p className="mt-2 text-sm font-medium">{work.description}</p>
   {work.instructions&&<p className="mt-1 text-xs"><strong>Instrucciones del trabajo:</strong> {work.instructions}</p>}
   {contenido.order_instructions&&<p className="mt-1 text-xs"><strong>Instrucciones generales:</strong> {contenido.order_instructions}</p>}
   {(contenido.received_at||contenido.order_requested_due_date||work.requested_due_date)&&<p className="mt-1 text-xs text-muted-foreground">{contenido.received_at&&`Fecha de recepción: ${fechaHora(contenido.received_at)}`}{contenido.order_requested_due_date&&` · Fecha deseada de la orden: ${fecha(contenido.order_requested_due_date)}`}{work.requested_due_date&&` · Fecha deseada del trabajo: ${fecha(work.requested_due_date)}`}</p>}
   {work.color_labels?.length>0&&<ul className="mt-2 text-xs">{work.color_labels.map(color=><li key={color.use}><strong>{COLOR_LABEL[color.use]??color.use}:</strong> {color.value}</li>)}</ul>}
   {lines.length>0&&<div className="mt-3 space-y-2">{lines.map(line=><div key={line.line_key} className="rounded border p-2 text-xs"><strong>Línea {line.line_no}</strong>{line.arch&&` · ${line.arch}`}{line.restoration_kind&&` · ${line.restoration_kind}`}
    {line.teeth?.length>0&&<ul className="mt-1">{line.teeth.map(tooth=><li key={tooth.tooth}>Diente {tooth.tooth}{tooth.role&&` · ${tooth.role}`}{tooth.tooth_mark&&` · ${MARCA_LABEL[tooth.tooth_mark]??tooth.tooth_mark}`}{tooth.mark_text&&` · ${tooth.mark_text}`}{tooth.shade_code&&` · tono ${tooth.shade_code}`}</li>)}</ul>}
    {Object.keys(line.clinical_data??{}).length>0&&<p className="mt-1">Datos clínicos: {Object.entries(line.clinical_data).map(([key,value])=>`${esCampoFormatoImplante(key)?ETIQUETAS_FORMATO_IMPLANTE[key]:key}: ${esCampoFormatoImplante(key)?textoFormatoImplante(key,value)??'—':typeof value==='object'?(value?.other??value?.code??'—'):value}`).join(' · ')}</p>}
   </div>)}</div>}
  </>:<p className="mt-2 text-xs" role="alert">No se pudo leer el contenido clínico de esta unidad.</p>}
  {contenido.changes?.length>0&&<p className="mt-3 text-xs text-muted-foreground">Último cambio aprobado: {contenido.changes[0].reason} · desde paso {contenido.changes[0].effective_node}.</p>}
  {contenido.header_changes?.length>0&&<p className="mt-1 text-xs text-muted-foreground">Último cambio común aprobado: {contenido.header_changes[0].reason} · desde paso {contenido.header_changes[0].effective_node}.</p>}
 </section>;
}
