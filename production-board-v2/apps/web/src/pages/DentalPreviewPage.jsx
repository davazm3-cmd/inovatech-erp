import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowLeft,ArrowRight,Check,FlaskConical,Layers,Palette,Sparkles} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {initialDentalWorks,previewIdentity,variants,supports,functions,upper,lower} from '@/data/dentalPreview';
import {hasSubstrate,bridgeSuggestion,compatiblePosition} from '@/lib/dentalPreview';
import ColorSelection,{fieldClass} from '@/components/dental-preview/ColorSelection';
import PositionDialog from '@/components/dental-preview/PositionDialog';

function Tooth({support}) {
 return <svg aria-hidden="true" viewBox="0 0 40 52" className="h-11 w-9"><path d="M8 5C2 9 5 23 9 29L12 45C14 50 17 42 20 32C23 42 26 50 28 45L31 29C35 23 38 9 32 5C28 2 23 6 20 6C17 6 12 2 8 5Z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="1.6"/>{support==='implant'?<path d="M16 21H24M16 26H24M17 31H23M18 36H22M20 18V40" stroke="currentColor" strokeWidth="2"/>:<path d="M12 12L17 16L20 12L24 16L28 12" fill="none" stroke="currentColor"/>}</svg>;
}

export default function DentalPreviewPage() {
 const [works,setWorks]=useState(initialDentalWorks);
 const [selected,setSelected]=useState('bridge');
 const [tooth,setTooth]=useState(null);
 const [suggestion,setSuggestion]=useState(null);
 const [notice,setNotice]=useState('');
 const work=works.find(w=>w.id===selected),variant=variants[work.variant];
 const edit=fn=>setWorks(all=>all.map(w=>w.id===selected?fn(w):w));
 const position=work.positions.find(p=>p.tooth===tooth);
 const arch=work.arch==='upper'?upper:lower;
 const natural=work.positions.filter(hasSubstrate);
 const select=id=>{setSelected(id);setTooth(null);setSuggestion(null);setNotice('');};
 const changeSuggestion=(n,field,value)=>setSuggestion(all=>all.map(p=>p.tooth===n?{...p,[field]:value}:p));
 return <main data-preview-order={JSON.stringify({...previewIdentity,works})} className="min-h-screen bg-background text-foreground">
  <header className="border-b bg-card"><div className="mx-auto max-w-7xl px-4 py-4 md:px-8 flex flex-wrap items-center justify-between gap-3"><Link to="/" className="flex items-center gap-2 text-sm font-medium"><ArrowLeft className="h-4 w-4"/>Volver a la maqueta</Link><span className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900"><FlaskConical className="h-4 w-4"/>Prototipo V2 · solo memoria</span></div></header>
  <div className="mx-auto max-w-7xl p-4 md:p-8 space-y-6">
   <div className="flex flex-wrap justify-between gap-4"><div><p className="text-xs font-semibold tracking-widest text-primary uppercase">Innovatech / Diseño de captura</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Una orden, varios trabajos</h1><p className="mt-2 text-muted-foreground text-sm">Explore soporte, materiales y color sin salir del contexto de cada trabajo.</p></div><div className="rounded-xl border bg-card px-5 py-3 text-sm"><p className="font-semibold">Orden de ejemplo · {previewIdentity.id}</p><p className="text-muted-foreground">{previewIdentity.patient} · {previewIdentity.requester} · {works.length} trabajos</p></div></div>
   <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"><strong>Vista previa: los cambios no se guardan.</strong> Se pierden al recargar o salir. No se envía al laboratorio ni se inicia fabricación.</div>
   <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
    <aside className="space-y-4"><div className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4"/>Trabajos de esta orden</div><div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
     {works.map((w,i)=><button key={w.id} onClick={()=>select(w.id)} aria-pressed={selected===w.id} className={`rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected===w.id?'border-primary bg-accent shadow-sm':'bg-card hover:border-primary/40'}`}><span className="text-xs text-muted-foreground">Trabajo {i+1} · {w.category}</span><span className="mt-2 block text-sm font-semibold">{w.title}</span><span className="mt-2 block text-xs text-muted-foreground">{w.quantity} conjunto · {w.positions.length} posiciones · colores propios</span><span className="mt-3 flex items-center gap-1 text-xs text-primary">{selected===w.id?'En edición local':'Explorar ejemplo'}<ArrowRight className="h-3 w-3"/></span></button>)}
    </div><div className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground leading-relaxed"><strong className="block text-foreground mb-1">Catálogos de demostración</strong>Catálogo de prueba, no aprobado. Fija y sustrato usan los códigos del anexo verificado; removible y encía siguen pendientes de confirmar con el laboratorio.<p className="mt-3">Fija · Removible · Implantología · Ortodoncia · Guardas · Servicios</p><p className="mt-2">Este prototipo explora Fija y Removible. No completa las otras categorías.</p></div></aside>
    <div className="min-w-0 space-y-5">
     <section className="rounded-2xl border bg-card p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{work.title}</h2><p className="mt-1 text-sm text-muted-foreground">Variante rectora: <span className="text-foreground">{variant.name}</span></p></div><span className="rounded-full bg-muted px-3 py-1 text-xs">{work.quantity} conjunto · avance unido</span></div>
      <div><div className="flex justify-between text-xs text-muted-foreground mb-3"><span>Odontograma · {work.arch==='upper'?'arcada superior':'arcada inferior'}</span><span>FDI · vista frontal</span></div><div className="grid grid-cols-8 gap-1.5 sm:grid-cols-[repeat(16,minmax(0,1fr))]">
       {[arch.slice(0,8),arch.slice(8)].map((quadrant,q)=><div key={q} className="col-span-8 grid grid-cols-8 gap-1.5">{quadrant.map(n=>{const p=work.positions.find(v=>v.tooth===n);return <button key={n} disabled={!p} aria-label={`Posición ${n}${p?' · '+supports[p.support]+' · '+functions[p.role]: ' · fuera de este trabajo'}`} onClick={()=>setTooth(n)} className={`flex min-h-24 min-w-0 flex-col items-center justify-center rounded-lg border text-xs focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${!p?'border-transparent text-slate-300':p.support==='implant'?'border-violet-200 bg-violet-50 text-violet-800':p.role==='pontic'?'border-dashed border-blue-300 bg-blue-50 text-blue-800':'border-blue-200 bg-accent/50 text-primary'}`}><span className="font-semibold">{n}</span><Tooth support={p?.support}/>{p&&<span className="text-[10px]">{p.support==='implant'?'Impl.':p.role==='pontic'?'Póntico':p.role==='removable'?'Prótesis':'Natural'}</span>}</button>;})}</div>)}
      </div><p className="mt-3 text-xs text-muted-foreground">Posiciones del ejemplo definidas en la configuración local de la variante; su número no determina la cantidad de conjuntos. Pulse una posición activa para revisar soporte, función y materiales. Las posiciones grises no pertenecen a este trabajo.</p></div>
      <div className="flex flex-wrap gap-2">{work.positions.filter(p=>work.variant!=='total'||p.tooth===11).map(p=><button key={p.tooth} onClick={()=>setTooth(p.tooth)} className="rounded-lg border px-3 py-2 text-xs hover:bg-muted">{p.tooth} · {functions[p.role]} · {supports[p.support]} <span className="text-muted-foreground">{p.confirmed?'· confirmado en ejemplo':'· ejemplo sin confirmar'}</span></button>)}</div>
      {work.variant==='bridge'&&<div className="border-t pt-4"><Button variant="outline" onClick={()=>{setSuggestion(bridgeSuggestion(work));setNotice('');}}><Sparkles className="mr-2 h-4 w-4"/>Probar sugerencias de puente</Button><p className="mt-2 text-xs text-muted-foreground">Propuesta en evaluación: extremos como pilares y posición intermedia como póntico. Requiere corrección y confirmación explícita.</p></div>}
     </section>
     {suggestion&&<section className="rounded-2xl border border-amber-300 bg-amber-50/50 p-4 sm:p-6 space-y-4" aria-label="Distribución propuesta"><div><h3 className="font-semibold">Distribución propuesta · puente 34–36</h3><p className="text-xs text-muted-foreground mt-1">Sugerido, sin confirmar. No se añaden posiciones ni se sustituyen valores confirmados o implantes explícitos.</p></div>
      {suggestion.map(p=><div key={p.tooth} className="grid gap-2 rounded-lg bg-card border p-3 sm:grid-cols-[40px_1fr_1fr]"><strong>{p.tooth}</strong><label className="text-xs">Soporte {p.tooth}<select className={fieldClass} aria-label={`Soporte sugerido ${p.tooth}`} disabled={p.locked} value={p.support} onChange={e=>changeSuggestion(p.tooth,'support',e.target.value)}>{!variant.supports.includes(p.support)&&<option value={p.support} disabled>Selección previa no admitida</option>}{variant.supports.map(id=><option key={id} value={id}>{supports[id]}</option>)}</select></label><label className="text-xs">Función {p.tooth}<select className={fieldClass} aria-label={`Función sugerida ${p.tooth}`} disabled={p.locked} value={p.role} onChange={e=>changeSuggestion(p.tooth,'role',e.target.value)}>{variant.functions.map(id=><option key={id} value={id}>{functions[id]}</option>)}</select></label>{p.locked&&<p className="text-xs text-muted-foreground sm:col-span-3">Selección previa protegida. Puede editarla explícitamente desde su modal.</p>}</div>)}
      {suggestion.some(p=>!compatiblePosition(p,work.variant))&&<p role="alert" className="text-sm text-amber-900">Corrija las combinaciones incompatibles antes de confirmar.</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={suggestion.some(p=>!compatiblePosition(p,work.variant))} onClick={()=>{edit(w=>({...w,positions:w.positions.map(p=>{const candidate=suggestion.find(v=>v.tooth===p.tooth);return p.confirmed||p.support==='implant'?p:{...p,support:candidate.support,role:candidate.role,confirmed:true};})}));setSuggestion(null);setNotice('Distribución confirmada solo en esta vista previa. No se ha guardado ni revisado por el laboratorio.');}}><Check className="h-4 w-4 mr-2"/>Confirmar distribución</Button><Button variant="outline" onClick={()=>setSuggestion(null)}>Descartar sugerencia</Button></div>
     </section>}
     {notice&&<p role="status" className="rounded-lg border bg-card p-3 text-sm">{notice}</p>}
     <section className="rounded-2xl border bg-card p-4 sm:p-6 space-y-4"><div className="flex gap-2 items-center"><Palette className="h-5 w-5 text-primary"/><h3 className="font-semibold">Colores de este trabajo</h3></div><p className="text-sm text-muted-foreground">Se heredan donde aplican. Cambiar guía deja el tono pendiente de selección.</p>
      <div className="grid gap-4 sm:grid-cols-2"><ColorSelection use="work" label="Trabajo" work={work} onChange={value=>edit(w=>({...w,colors:{...w.colors,work:value}}))}/>
       {natural.length>0&&<ColorSelection use="substrate" label="Sustrato" work={work} onChange={value=>edit(w=>({...w,colors:{...w.colors,substrate:value}}))}/>}
       {work.variant==='total'&&<ColorSelection use="gum" label="Encía" work={work} onChange={value=>edit(w=>({...w,colors:{...w.colors,gum:value}}))}/>}
      </div>
      {natural.length>0&&<p className="text-xs text-muted-foreground">Sustrato heredado únicamente por muñones naturales: {natural.map(p=>p.tooth).join(', ')}.</p>}
      {work.variant==='total'&&<p className="text-xs text-muted-foreground">Encía de este trabajo de arcada superior; solo consulta en cada posición. El alcance configurable trabajo/arcada sigue como propuesta.</p>}
      <p className="text-xs text-muted-foreground">No se exige completar tonos para explorar. La obligatoriedad por variante queda pendiente de validación técnica. Sin excepciones por diente ni flujo de impresión.</p>
     </section>
     <p className="text-xs text-muted-foreground">Innovatech: ERP a la medida en su repositorio propio. LABDEN Legacy y LABDEN 2.0 son antecedentes/proyectos distintos. Confirmado: colores propios, soporte separado y sustrato solo natural. En evaluación: sugerencias, compatibilidades de catálogo y alcance de encía. Recargar restaura los tres ejemplos.</p>
    </div>
   </div>
  </div>
  {position&&<PositionDialog key={`${work.id}-${position.tooth}`} work={work} position={position} onClose={()=>setTooth(null)} onApply={p=>{edit(w=>({...w,positions:w.positions.map(old=>old.tooth===p.tooth?p:old)}));setTooth(null);setSuggestion(null);setNotice(`Posición ${p.tooth} actualizada solo en la vista previa. Los cambios no se guardan.`);}}/>}
 </main>;
}
