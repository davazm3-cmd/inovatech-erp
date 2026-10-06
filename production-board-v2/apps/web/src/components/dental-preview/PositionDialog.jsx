import {useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {supports,functions,variants,components} from '@/data/dentalPreview';
import {compatiblePosition,hasSubstrate,colorLabel} from '@/lib/dentalPreview';
import {fieldClass} from './ColorSelection';

export default function PositionDialog({work,position,onClose,onApply,persistent=false}) {
 const [draft,setDraft]=useState(()=>structuredClone(position));
 const variant=variants[work.variant];
 const valid=compatiblePosition(draft,work.variant);
 const treatments=variant.treatments.filter(t=>t.functions.includes(draft.role)&&compatiblePosition({...draft,absent:null},work.variant));
 const selectedValid=draft.treatments.every(id=>treatments.some(t=>t.id===id));
 const component=components.find(c=>c.id===draft.component);
 const update=(field,value)=>setDraft(p=>({...p,[field]:value}));
 return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="max-w-2xl w-[calc(100%-2rem)] max-h-[90dvh] overflow-y-auto rounded-xl">
  <DialogHeader><DialogTitle>Posición {position.tooth}</DialogTitle><DialogDescription>{work.title} · {variant.name}. {persistent?'Los cambios se guardarán al enviar la orden.':'Cambios solo en esta vista previa.'}</DialogDescription></DialogHeader>
  <label className="text-sm font-medium">Diente ausente<select aria-label="Diente ausente" className={fieldClass} value={draft.absent===true?'yes':draft.absent===false?'no':''} onChange={e=>update('absent',e.target.value===''?null:e.target.value==='yes')}><option value="">Sin indicar</option><option value="yes">Sí</option><option value="no">No</option></select><span className="block mt-2 text-xs text-muted-foreground">Ausencia del diente natural. No asigna soporte, función ni tratamientos; puede coexistir con un implante.</span></label>
  <div className="grid gap-4 sm:grid-cols-2">
   <label className="text-sm font-medium">Soporte<select aria-label="Soporte" className={fieldClass} value={draft.support} onChange={e=>update('support',e.target.value)}>{!variant.supports.includes(draft.support)&&<option value={draft.support} disabled>{supports[draft.support]||draft.support} · selección previa no admitida</option>}{variant.supports.map(key=><option key={key} value={key}>{supports[key]}</option>)}</select></label>
   <label className="text-sm font-medium">Función<select aria-label="Función" className={fieldClass} value={draft.role} onChange={e=>update('role',e.target.value)}>{variant.functions.map(key=><option key={key} value={key}>{functions[key]}</option>)}</select></label>
  </div>
  {!valid&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{draft.absent===true&&draft.support==='natural'?'Diente ausente y muñón natural en conflicto.':'Soporte y función incompatibles con esta variante de ensayo.'} Corrija la selección; no se sustituye ningún dato automáticamente.</p>}
  <fieldset className="space-y-2"><legend className="text-sm font-semibold mb-2">Tratamientos compatibles · catálogo sintético</legend>
   {treatments.map(t=><label key={t.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm"><input type="checkbox" checked={draft.treatments.includes(t.id)} onChange={e=>update('treatments',e.target.checked?[...draft.treatments,t.id]:draft.treatments.filter(id=>id!==t.id))}/>{t.name}</label>)}
   {!selectedValid&&<p className="text-sm text-amber-900">Los tratamientos anteriores no son compatibles. <button type="button" className="underline" onClick={()=>update('treatments',[])}>Retirar tratamientos incompatibles</button></p>}
  </fieldset>
  <label className="text-sm font-medium">Material de restauración<select aria-label="Material de restauración" className={fieldClass} value={draft.material} onChange={e=>update('material',e.target.value)}><option value="">Sin indicar</option>{variant.materials.map(m=><option key={m}>{m}</option>)}</select></label>
  {draft.support==='implant'&&<fieldset className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3"><legend className="px-1 font-semibold text-sm">Soporte implantario</legend>
   <label className="block text-sm">Componente<select aria-label="Componente implantario" className={fieldClass} value={draft.component} onChange={e=>update('component',e.target.value)}><option value="">Sin seleccionar</option>{components.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
   <p className="text-sm"><span className="font-medium">Material del soporte: </span>{component?.material||'Sin seleccionar'}<span className="block text-xs text-muted-foreground mt-1">Derivado de la referencia sintética. Independiente del material de restauración.</span></p>
  </fieldset>}
  <section aria-label="Colores heredados" className="rounded-xl bg-muted p-4 space-y-3 text-sm">
   <h3 className="font-semibold">Colores heredados · solo consulta</h3>
   <p><span className="block text-xs text-muted-foreground">Trabajo · base de este trabajo</span>{colorLabel(work.colors.work)}</p>
   {hasSubstrate(draft)&&<p data-testid="substrate-reference"><span className="block text-xs text-muted-foreground">Sustrato · base de este trabajo</span>{colorLabel(work.colors.substrate)}</p>}
   {work.variant==='total'&&<p data-testid="gum-reference"><span className="block text-xs text-muted-foreground">Encía · trabajo / arcada superior</span>{colorLabel(work.colors.gum)}</p>}
   <p className="text-xs text-muted-foreground">Edite guía y tono desde el trabajo. Sin excepciones por diente en este prototipo.</p>
  </section>
  <p className="text-xs text-muted-foreground">Las compatibilidades de esta demostración no son reglas clínicas aprobadas. {draft.support!==position.support?'El cambio de soporte modifica los usos de color aplicables; no cambia la base del trabajo.':''}</p>
  <div className="flex flex-col-reverse sm:flex-row justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="button" disabled={!valid||!selectedValid} onClick={()=>onApply({...draft,confirmed:true})}>{persistent?'Aplicar al trabajo':'Aplicar a la vista previa'}</Button></div>
 </DialogContent></Dialog>;
}
