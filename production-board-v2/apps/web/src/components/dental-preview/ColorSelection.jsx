import {guides,variants} from '@/data/dentalPreview';
import {colorLabel} from '@/lib/dentalPreview';

export const fieldClass='mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
export default function ColorSelection({use,label,work,onChange}) {
 const selection=work.colors[use];
 const options=guides.filter(g=>g.use===use&&(!g.family||g.family===variants[work.variant].family));
 const guide=options.find(g=>g.id===selection.guide);
 return <fieldset className="rounded-xl border bg-card p-4 space-y-3">
  <legend className="px-1 text-sm font-semibold">{label}</legend>
  <label className="block text-xs font-medium text-muted-foreground">Guía de {label.toLowerCase()}
   <select className={fieldClass} aria-label={`Guía de ${label.toLowerCase()}`} value={selection.guide} onChange={e=>onChange({guide:e.target.value,tone:''})}>
    <option value="">{use==='substrate'?'Seleccione guía de muñón':'Seleccione guía'}</option>{selection.guide&&!guide&&<option value={selection.guide} disabled>Catálogo anterior · vuelva a seleccionar</option>}{options.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
   </select>
  </label>
  <label className="block text-xs font-medium text-muted-foreground">Tono de {label.toLowerCase()}
   <select className={fieldClass} aria-label={`Tono de ${label.toLowerCase()}`} value={selection.tone} disabled={!guide} onChange={e=>onChange({...selection,tone:e.target.value})}>
    <option value="">Seleccione tono de esa guía</option>{selection.tone&&!guide?.tones.includes(selection.tone)&&<option disabled value={selection.tone}>Tono anterior no convertido · reseleccione</option>}{guide?.tones.map(t=><option key={t} value={t}>{t}</option>)}
   </select>
  </label>
  <p className="text-xs text-muted-foreground" aria-live="polite">{colorLabel(selection)}</p>
  <p className="text-xs text-muted-foreground">Catálogo de prueba, no aprobado. {guide?.verified?'Referencia del fabricante verificada según el anexo del 25-09-2026. No aprueba materiales ni uso clínico.':guide?'Pendiente de confirmar con el laboratorio.': 'Seleccione de nuevo: no se convierten tonos por semejanza.'}</p>
 </fieldset>;
}
