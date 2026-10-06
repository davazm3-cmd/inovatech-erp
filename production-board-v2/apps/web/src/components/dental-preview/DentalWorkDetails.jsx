import {dentalSheet} from '@/lib/dentalPreview';
import {variants} from '@/data/dentalPreview';
// O-2 (D4): mismas etiquetas que el resumen de captura (M-1). Los valores sin indicar se muestran como tales; no se
// deducen del soporte ni se completan.
const presenceLabel=absent=>absent===false?'Presente':absent===true?'Ausente':'Presencia sin indicar';
const materialLabel=material=>material||'Material sin indicar';
export default function DentalWorkDetails({details,workRevision}) {
 const w=dentalSheet({works:[{...details,id:'read',quantity:1}]}).works[0];
 const raw=Object.fromEntries(details.positions.map(p=>[p.tooth,p]));
 return <section aria-label="Datos dentales guardados" className="space-y-3 border-t pt-3">
  <h5 className="font-semibold">Datos dentales guardados · {variants[details.variant].name}</h5>
  <p className="text-sm">Arcada {details.arch==='upper'?'superior':'inferior'} · {details.positions.length} posiciones. Catálogo de prueba, no aprobado.</p>
  {workRevision&&<p className="text-sm" data-work-revision={workRevision}>Revisión vigente del trabajo: {workRevision}</p>}
  <p className="text-sm">Trabajo: {w.baseWork}<br/>Sustrato: {w.baseSubstrate}<br/>Encía: {w.gum}</p>
  <div className="grid gap-3 md:grid-cols-2">{w.positions.map(p=><div key={p.tooth} className="rounded border p-3 text-sm" aria-label={`Detalle posición ${p.tooth}`}><strong>Posición {p.tooth}</strong><p data-field="presence">{presenceLabel(raw[p.tooth].absent)}</p><p>{p.support} · {p.role}</p><p>Tratamientos: {p.treatments}</p><p data-field="material">Material de restauración: {materialLabel(raw[p.tooth].material)}</p><p>Trabajo: {p.workColor}</p><p>Sustrato: {p.substrate}</p><p>Encía: {p.gum}</p><p>Componente implantario: {p.component}</p><p>Material del soporte: {p.supportMaterial}</p></div>)}</div>
 </section>;
}
