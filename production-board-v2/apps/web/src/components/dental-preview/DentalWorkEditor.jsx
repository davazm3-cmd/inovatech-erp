import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {variants,upper,lower,supports,functions} from '@/data/dentalPreview';
import {hasSubstrate,bridgeSuggestion,compatiblePosition} from '@/lib/dentalPreview';
import {newPosition,dentalErrors} from '../../../../../shared/dental-model.mjs';
import ColorSelection from './ColorSelection';
import PositionDialog from './PositionDialog';

// Resumen por posición: solo valores guardados en la posición; la presencia no se deduce del soporte ni el material se completa.
const presenceLabel=absent=>absent===false?'Presente':absent===true?'Ausente':'Presencia sin indicar';
const materialLabel=material=>material||'Material sin indicar';

export default function DentalWorkEditor({value,onChange,title}) {
 const [tooth,setTooth]=useState(null);const [suggestion,setSuggestion]=useState(null);
 const work={...value,title};const variant=variants[value.variant];const arc=value.arch==='upper'?upper:lower;
 const selected=value.positions.find(p=>p.tooth===tooth);const errors=dentalErrors(value);
 function edit(next){setSuggestion(null);onChange(next);}
 function positionClick(n){if(value.positions.some(p=>p.tooth===n))setTooth(n);else edit({...value,positions:[...value.positions,newPosition(n,value.variant)]});}
 return <section aria-label={`Datos dentales ${title}`} className="space-y-4 rounded-lg border bg-slate-50 p-4">
  <h3 className="font-semibold">Datos dentales · {variant.name}</h3>
  <p className="text-sm">Catálogo de prueba, no aprobado. Estos datos se guardan con la orden al enviar. La cantidad de conjuntos es independiente de las posiciones.</p>
  <label className="block text-sm">Arcada<select aria-label="Arcada" className="ml-2 rounded border p-2" value={value.arch} disabled={value.positions.length>0||value.variant==='total'} onChange={e=>edit({...value,arch:e.target.value})}><option value="upper">Superior</option>{value.variant!=='total'&&<option value="lower">Inferior</option>}</select></label>
  <p className="text-xs">Pulse una posición para añadirla y vuelva a pulsarla para editar. Para cambiar de arcada, retire primero sus posiciones.</p>
  <div className="flex flex-wrap gap-2">{arc.map(n=><Button type="button" key={n} variant={value.positions.some(p=>p.tooth===n)?'default':'outline'} onClick={()=>positionClick(n)} aria-label={`Posición dental ${n}`}>{n}</Button>)}</div>
  {value.variant==='total'&&value.positions.length===0&&<Button type="button" variant="outline" onClick={()=>edit({...value,positions:variant.examplePositions.map(n=>newPosition(n,value.variant))})}>Añadir las 16 posiciones del ejemplo sintético</Button>}
  <div className="flex flex-wrap gap-2">{value.positions.map(p=><span key={p.tooth} data-position-summary={p.tooth} className="rounded border p-2 text-xs">{p.tooth} · {supports[p.support]} · {functions[p.role]} · {presenceLabel(p.absent)} · {materialLabel(p.material)} <button type="button" className="underline" aria-label={`Retirar posición ${p.tooth}`} onClick={()=>edit({...value,positions:value.positions.filter(x=>x.tooth!==p.tooth)})}>Retirar</button></span>)}</div>
  {value.variant==='bridge'&&<><Button type="button" variant="outline" disabled={value.positions.length<2} onClick={()=>setSuggestion(bridgeSuggestion(work))}>Probar sugerencias de puente</Button><p className="text-xs">Propuesta en evaluación. No sustituye posiciones confirmadas; revise y confirme antes de aplicar.</p>{suggestion&&<section className="rounded border p-3 space-y-2">{suggestion.map(p=><div key={p.tooth} className="flex flex-wrap gap-2"><span>{p.tooth}{p.locked?' · conservado':''}</span><select aria-label={`Soporte sugerido ${p.tooth}`} value={p.support} disabled={p.locked} onChange={e=>setSuggestion(s=>s.map(x=>x.tooth===p.tooth?{...x,support:e.target.value}:x))}>{variant.supports.map(x=><option key={x} value={x}>{supports[x]}</option>)}</select><select aria-label={`Función sugerida ${p.tooth}`} value={p.role} disabled={p.locked} onChange={e=>setSuggestion(s=>s.map(x=>x.tooth===p.tooth?{...x,role:e.target.value}:x))}>{variant.functions.map(x=><option key={x} value={x}>{functions[x]}</option>)}</select></div>)}<Button type="button" disabled={suggestion.some(p=>!compatiblePosition(p,value.variant)||p.treatments.some(id=>!variant.treatments.some(t=>t.id===id&&t.functions.includes(p.role))))} onClick={()=>edit({...value,positions:suggestion.map(({locked,...p})=>({...p,confirmed:true}))})}>Confirmar distribución</Button><Button type="button" variant="ghost" onClick={()=>setSuggestion(null)}>Cancelar sugerencia</Button></section>}</>}
  <div className="grid gap-3 md:grid-cols-2"><ColorSelection use="work" label="Trabajo" work={work} onChange={c=>edit({...value,colors:{...value.colors,work:c}})}/>{value.positions.some(hasSubstrate)&&<ColorSelection use="substrate" label="Sustrato" work={work} onChange={c=>edit({...value,colors:{...value.colors,substrate:c}})}/>} {value.variant==='total'&&<ColorSelection use="gum" label="Encía" work={work} onChange={c=>edit({...value,colors:{...value.colors,gum:c}})}/>}</div>
  {errors.length>0&&<p role="alert" className="text-sm text-red-700">{errors.join(' ')}</p>}
  {selected&&<PositionDialog key={selected.tooth} work={work} position={selected} persistent onClose={()=>setTooth(null)} onApply={p=>{edit({...value,positions:value.positions.map(x=>x.tooth===p.tooth?p:x)});setTooth(null);}}/>}
 </section>;
}
