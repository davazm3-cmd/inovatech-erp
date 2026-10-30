import {useCallback,useEffect,useMemo,useState} from 'react';
import {api} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {useSession} from '@/lib/session';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useAccionOrdenPendiente} from '../captura/useAccionOrdenPendiente.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {Aviso,Campo,NativeSelect} from './shared';
import {TIPOS,CLASES,UNIDADES,MATERIAL,RESTAURACION,PAPELES,CAMPOS,COBERTURAS,RETENCION,MODO_REMOVIBLE,
  conceptoNuevo,conceptoDesdeItem,celdasPara,rangoCelda,leerCortes,faltantes,estadoConcepto,cuerpoConcepto,mensajeError,
  altaRapidaConcepto,UNIDADES_ALTA_RAPIDA} from './conceptosCapturaUI.mjs';

// Configuración › Catálogos técnicos › Conceptos de captura (David, 2026-10-18): alta y edición completa de los conceptos
// que ofrece la Captura de orden. Cada guardado es una versión nueva; las órdenes ya capturadas conservan la suya.
const TONO={verde:'border-emerald-200 bg-emerald-50 text-emerald-800',ambar:'border-amber-200 bg-amber-50 text-amber-900',gris:'border-slate-200 bg-slate-50 text-slate-600'};
const siNo=v=>v===null||v===undefined?'':v?'si':'no',deSiNo=v=>v===''?null:v==='si';
const numero=v=>v===''?null:Number(v);

function Opciones({mapa,vacio}){return <>{vacio!==undefined&&<option value="">{vacio}</option>}{Object.entries(mapa).map(([k,l])=><option key={k} value={k}>{l}</option>)}</>;}
function Marcas({mapa,valor,onChange,disabled,etiqueta}){
 return <fieldset className="space-y-1"><legend className="text-[11px] font-medium">{etiqueta}</legend><div className="flex flex-wrap gap-x-4 gap-y-1">
  {Object.entries(mapa).map(([k,l])=><label key={k} className="flex items-center gap-1.5 text-xs"><input type="checkbox" disabled={disabled} checked={valor.includes(k)}
   onChange={e=>onChange(e.target.checked?[...valor,k]:valor.filter(v=>v!==k))}/>{l}</label>)}</div></fieldset>;
}

export default function ConceptosCapturaConfig(){
 const{can}=useSession(),editable=can('catalogo.gestionar'),conPrecio=can('configuracion.gestionar')&&can('finanzas.leer','ordenes.economia');
 const{enviarComando}=useCommand();
 const[items,setItems]=useState(null),[subgrupos,setSubgrupos]=useState([]),[pruebas,setPruebas]=useState([]),[filtro,setFiltro]=useState('');
 const[editando,setEditando]=useState(null),[c,setC]=useState(null),[cortes,setCortes]=useState(''),[motivo,setMotivo]=useState(''),[error,setError]=useState(''),[avisos,setAvisos]=useState([]);
 // Alta mínima en dos pasos (decisión de David, 2026-10-21, R-62): paso 1 con nombre, tipo, unidad de cobro y precio.
 const[alta,setAlta]=useState(null),[listas,setListas]=useState(null),[altaOcupada,setAltaOcupada]=useState(false);
 const reload=useCallback(async()=>{
  const[cat,sub,pru]=await Promise.all([api('/captura/catalogo'),api('/configuracion/catalogos/ortodoncia_subgrupos'),api('/configuracion/catalogos/pruebas')]);
  setItems(cat.items);setSubgrupos(sub.items??[]);setPruebas(pru.items??[]);setEditando(null);setC(null);setAlta(null);setMotivo('');setError('');
  return cat.items;
 },[]);
 const action=useAccionOrdenPendiente({reload,disabled:!editable,onCompleted:r=>setAvisos([...(r?.warnings??[]).map(w=>w.message),
  ...(r?.precios_por_revisar?.length?[`Revise en Listas de precios: ${r.precios_por_revisar.map(p=>`${p.list_name} (${p.price_key})`).join(', ')}.`]:[])])});
 useEffect(()=>{reload().catch(e=>setError(e.message||e.code));},[reload]);
 const lista=useMemo(()=>(items??[]).filter(i=>!filtro||i.category===filtro),[items,filtro]);
 const pendientes=useMemo(()=>c?faltantes(c):[],[c]);
 const abrir=item=>{const v=item?conceptoDesdeItem(item):conceptoNuevo(filtro||'fija');setEditando(item??'nuevo');setC(v);setCortes(v.cut_points.join(', '));setMotivo('');setError('');setAvisos([]);};
 const set=(k,v)=>setC(prev=>({...prev,[k]:v}));
 const cambiarCeldas=(cut,separa)=>setC(prev=>({...prev,cut_points:cut,separates_extension:separa,cells:separa===null?[]:celdasPara(cut,separa,prev.cells)}));
 const celda=(i,k,v)=>setC(prev=>({...prev,cells:prev.cells.map((x,j)=>j===i?{...x,[k]:v}:x)}));
 const papel=(rol,k,v)=>setC(prev=>{const otros=prev.roles.filter(r=>r.role!==rol),actual=prev.roles.find(r=>r.role===rol)??{role:rol,admits_normal:false,admits_ausente:false,admits_implante:false};
  const nuevo={...actual,[k]:v};return{...prev,roles:nuevo.admits_normal||nuevo.admits_ausente||nuevo.admits_implante?[...otros,nuevo]:otros};});
 const bloqueado=!editable||action.blocked;
 const item=editando&&editando!=='nuevo'?editando:null;
 const nuevo=()=>{setAlta({category:filtro||'fija',display_name:'',charge_unit:'',precios:{}});setMotivo('');setError('');setAvisos([]);
  if(conPrecio&&listas===null)api('/configuracion/precios').then(r=>setListas(r.listas.filter(l=>l.active))).catch(e=>setError(e.message||e.code));};
 const guardarAlta=async()=>{
  const p=altaRapidaConcepto(alta,motivo);if(p.error){setError(p.error);return;}
  setError('');setAltaOcupada(true);
  try{
   const r=await enviarComando(p.path,p.body);
   const notas=[...(r?.warnings??[]).map(w=>w.message)];
   if(p.cambios.length)try{await enviarComando('/configuracion/precios',{reason:p.body.reason,cambios:p.cambios.map(x=>({...x,catalog_item_id:r.item_id}))});}
   catch(e){notas.push(`El concepto se guardó, pero el precio no (${mensajeError(e.message||e.code)}). Escríbalo en Configuración › Listas de precios.`);}
   const actuales=await reload(),item=actuales.find(i=>i.id===r.item_id);
   if(item)abrir(item);
   setAvisos([`Paso 2 de 2: «${p.body.concept.display_name}» quedó dado de alta y deshabilitado. Complete el resto aquí; nada viene precargado.`,...notas]);
  }catch(e){setError(e.incierto?'No hubo respuesta definitiva del servidor. Vuelva a pulsar «Dar de alta y seguir» para comprobar el mismo alta.':mensajeError(e.message||e.code));}
  finally{setAltaOcupada(false);}
 };
 const guardar=()=>{const p=cuerpoConcepto(c,item,motivo);if(p.error){setError(p.error);return;}setError('');action.start(p);};

 if(items===null)return <p className="py-3 text-xs text-muted-foreground">{error||'Cargando conceptos…'}</p>;
 return <section aria-label="Conceptos de captura" className="space-y-3 py-3 text-xs" data-testid="conceptos-captura">
  {!editable&&<Aviso tono="ambar">Solo consulta: el permiso «Administrar los conceptos de captura» permite dar de alta y editar conceptos.</Aviso>}
  {(error||action.error)&&<Aviso tono="rojo" role="alert">{mensajeError(error||action.error)}</Aviso>}
  {avisos.map(a=><Aviso key={a} role="status">{a}</Aviso>)}
  {action.uncertain&&<Button size="sm" variant="outline" disabled={action.busy} onClick={action.retry}>Comprobar el mismo guardado</Button>}
  {action.confirmed&&<Button size="sm" variant="outline" disabled={action.busy} onClick={action.recover}>Recuperar el catálogo actualizado</Button>}

  {alta&&!c&&<fieldset disabled={altaOcupada} className="space-y-3" aria-label="Alta de concepto, paso 1">
   <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Nuevo concepto · paso 1 de 2</h3>
    <Button size="sm" variant="ghost" onClick={()=>{setAlta(null);setError('');}}>Volver a la lista</Button></div>
   <Aviso tono="ambar">Primero el nombre, el tipo, la unidad de cobro y el precio. El concepto queda deshabilitado; en el paso 2 se completan clase, material, días y papeles. Nada viene precargado.</Aviso>
   <div className="grid gap-3 sm:grid-cols-3">
    <Campo label="Tipo"><NativeSelect value={alta.category} onChange={e=>setAlta(a=>({...a,category:e.target.value}))}><Opciones mapa={TIPOS}/></NativeSelect></Campo>
    <Campo label="Nombre"><Input value={alta.display_name} maxLength={400} onChange={e=>setAlta(a=>({...a,display_name:e.target.value}))}/></Campo>
    <Campo label="Unidad de cobro"><NativeSelect value={alta.charge_unit} onChange={e=>setAlta(a=>({...a,charge_unit:e.target.value}))}><Opciones mapa={UNIDADES_ALTA_RAPIDA} vacio="Elija…"/></NativeSelect></Campo>
   </div>
   <p className="text-[11px] text-muted-foreground">El cobro por tamaño (tabla de celdas) se arma en el paso 2, porque cada celda lleva su precio.</p>
   {alta.charge_unit==='incluido'?<p className="text-muted-foreground">Un concepto «Incluido» no lleva precio propio.</p>:
    !conPrecio?<Aviso tono="ambar">Su usuario no puede escribir precios: el concepto se guarda sin precio y alguien con permiso lo escribe en Listas de precios.</Aviso>:
    listas===null?<p className="text-muted-foreground">Cargando listas de precios…</p>:
    !listas.length?<Aviso tono="ambar">No hay listas de precios activas: el concepto se guarda sin precio.</Aviso>:
    <div className="grid gap-3 sm:grid-cols-3">{listas.map(l=><Campo key={l.id} label={`Precio · ${l.name}`}>
     <Input inputMode="decimal" placeholder="Sin precio" value={alta.precios[l.id]??''} onChange={e=>setAlta(a=>({...a,precios:{...a.precios,[l.id]:e.target.value}}))}/></Campo>)}</div>}
   <Campo label="Motivo del alta" hint={`${longitudTexto(motivo)} / 500 caracteres`}><textarea className="min-h-16 w-full rounded-md border bg-card p-2 text-xs" value={motivo} onChange={e=>setMotivo(e.target.value)}/></Campo>
   <Button size="sm" onClick={guardarAlta}>Dar de alta y seguir</Button>
  </fieldset>}

  {!c&&!alta&&<>
   <div className="flex flex-wrap items-end gap-2">
    <Campo label="Tipo" className="w-48"><NativeSelect value={filtro} onChange={e=>setFiltro(e.target.value)}><Opciones mapa={TIPOS} vacio="Todos los tipos"/></NativeSelect></Campo>
    {editable&&<Button size="sm" onClick={nuevo}>Nuevo concepto</Button>}
   </div>
   {!lista.length?<p className="text-muted-foreground">No hay conceptos{filtro?` de ${TIPOS[filtro]}`:''}. El catálogo no trae conceptos de fábrica: los declara el laboratorio.</p>:
   <table className="w-full border-collapse"><thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1 pr-2">Concepto</th><th className="pr-2">Tipo</th><th className="pr-2">Estado</th><th/></tr></thead>
    <tbody>{lista.map(i=>{const e=estadoConcepto(i);return <tr key={i.id} className="border-b align-top">
     <td className="py-1.5 pr-2 font-medium">{i.definition.display_name}<div className="text-[10px] font-normal text-muted-foreground">versión {i.revision}</div></td>
     <td className="pr-2">{TIPOS[i.category]}</td>
     <td className="pr-2"><span className={`inline-block rounded border px-1.5 py-0.5 ${TONO[e.tono]}`}>{e.texto}</span></td>
     <td className="text-right"><Button size="sm" variant="outline" onClick={()=>abrir(i)}>{editable?'Editar':'Ver'}</Button></td></tr>;})}</tbody></table>}
  </>}

  {c&&<fieldset disabled={bloqueado} className="space-y-4">
   <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{item?`${item.definition.display_name} · versión ${item.revision}`:'Nuevo concepto'}</h3>
    <Button size="sm" variant="ghost" disabled={action.busy} onClick={()=>{setC(null);setEditando(null);setError('');}}>Volver a la lista</Button></div>

   <div className="grid gap-3 sm:grid-cols-2">
    <Campo label="Tipo"><NativeSelect value={c.category} disabled={Boolean(item)} onChange={e=>setC({...conceptoNuevo(e.target.value),display_name:c.display_name})}><Opciones mapa={TIPOS}/></NativeSelect></Campo>
    <Campo label="Nombre"><Input value={c.display_name} maxLength={200} onChange={e=>set('display_name',e.target.value)}/></Campo>
    <Campo label="Clase"><NativeSelect value={c.concept_class??''} onChange={e=>set('concept_class',e.target.value||null)}><Opciones mapa={CLASES} vacio="Sin declarar"/></NativeSelect></Campo>
    <Campo label="Unidad de cobro"><NativeSelect value={c.charge_unit??''} onChange={e=>{const v=e.target.value||null;setC(prev=>({...prev,charge_unit:v,...(v==='celda'?{size_axis:'piezas',business_days:null}:{})}));}}><Opciones mapa={UNIDADES} vacio="Sin declarar"/></NativeSelect></Campo>
    <Campo label="Material"><NativeSelect value={c.material_mode??''} onChange={e=>set('material_mode',e.target.value||null)}><Opciones mapa={MATERIAL} vacio="Sin declarar"/></NativeSelect></Campo>
    <Campo label="Restauración"><NativeSelect value={c.restoration_kind??''} onChange={e=>set('restoration_kind',e.target.value||null)}><Opciones mapa={RESTAURACION} vacio="Sin declarar"/></NativeSelect></Campo>
    {c.charge_unit!=='celda'&&<Campo label="Días hábiles de fabricación" hint="Opcional: si lo deja vacío, el concepto hereda los días de su tipo de trabajo (Configuración). No hay valor de fábrica."><Input type="number" min={0} value={c.business_days??''} onChange={e=>set('business_days',numero(e.target.value))}/></Campo>}
    <Campo label="Unidad de producción" hint="Cómo se cuenta en producción (conjunto, aparato…)."><Input value={c.unit} maxLength={100} onChange={e=>set('unit',e.target.value)}/></Campo>
    <Campo label="Símbolo en el odontograma"><Input value={c.odontogram_symbol??''} maxLength={20} onChange={e=>set('odontogram_symbol',e.target.value||null)}/></Campo>
    <Campo label="Color en el odontograma"><div className="flex items-center gap-2"><input type="color" value={c.odontogram_color??'#64748b'} onChange={e=>set('odontogram_color',e.target.value)}/>
     {c.odontogram_color?<Button size="sm" variant="ghost" onClick={()=>set('odontogram_color',null)}>Quitar color</Button>:<span className="text-muted-foreground">Sin color propio</span>}</div></Campo>
   </div>
   <label className="flex items-center gap-2"><input type="checkbox" checked={c.enabled} onChange={e=>set('enabled',e.target.checked)}/>Habilitado: la Captura lo ofrece (exige los datos marcados como pendientes)</label>

   {c.charge_unit==='gancho'&&<Campo label="¿El gancho puede ir incluido?"><NativeSelect value={siNo(c.clasp_includable)} onChange={e=>set('clasp_includable',deSiNo(e.target.value))}><option value="">Sin declarar</option><option value="si">Sí</option><option value="no">No</option></NativeSelect></Campo>}

   {c.category==='guardas'&&<div className="grid gap-3 sm:grid-cols-2">
    <Marcas etiqueta="Arcadas permitidas" mapa={{superior:'Superior',inferior:'Inferior'}} valor={c.allowed_arches} onChange={v=>set('allowed_arches',v)}/>
    <Campo label="¿Un trabajo cubre ambas arcadas?"><NativeSelect value={siNo(c.double_arch)} onChange={e=>set('double_arch',deSiNo(e.target.value))}><option value="">Sin declarar</option><option value="si">Sí</option><option value="no">No</option></NativeSelect></Campo>
   </div>}

   {c.category==='servicios'&&<Campo label="Grupo del servicio"><NativeSelect value={c.service_group??''} onChange={e=>set('service_group',e.target.value||null)}><option value="">Sin declarar</option><option value="digital">Servicio digital</option><option value="trabajo_existente">Servicio sobre trabajo existente</option></NativeSelect></Campo>}

   {c.category==='ortodoncia'&&<Campo label="Subgrupo de ortodoncia" hint={subgrupos.length?undefined:'Primero dé de alta los subgrupos en «Subgrupos de aparatos de ortodoncia».'}>
    <NativeSelect value={c.orthodontic_subgroup_code??''} onChange={e=>set('orthodontic_subgroup_code',e.target.value||null)}><option value="">Sin declarar</option>{subgrupos.filter(s=>s.active||s.code===c.orthodontic_subgroup_code).map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</NativeSelect></Campo>}

   {['removible','implante'].includes(c.category)&&<div className="grid gap-3 sm:grid-cols-2">
    <Campo label="Eje de tamaño"><NativeSelect value={c.size_axis??''} onChange={e=>set('size_axis',e.target.value||null)}><option value="">Sin declarar</option><option value="piezas">Por piezas</option><option value="sin_tamano">Sin tamaño</option></NativeSelect></Campo>
    <Campo label="Comportamiento clínico"><NativeSelect value={c.removable_clinical_mode??''} onChange={e=>set('removable_clinical_mode',e.target.value||null)}><Opciones mapa={MODO_REMOVIBLE} vacio="No aplica"/></NativeSelect></Campo>
   </div>}

   {c.charge_unit==='celda'&&<div className="space-y-2 rounded-md border p-3">
    <p className="font-medium">Tabla de tamaños (cobro por tamaño)</p>
    <div className="grid gap-3 sm:grid-cols-2">
     <Campo label="Cortes de piezas" hint="Pieza donde termina cada rango, separadas por coma. Ej.: «3, 7» da 1–3, 4–7 y 8 o más. Vacío: un solo rango."><Input value={cortes} onChange={e=>{setCortes(e.target.value);const r=leerCortes(e.target.value);if(!r.error)cambiarCeldas(r.cortes,c.separates_extension);}}/></Campo>
     <Campo label="¿Separa unilateral y bilateral?"><NativeSelect value={siNo(c.separates_extension)} onChange={e=>cambiarCeldas(c.cut_points,deSiNo(e.target.value))}><option value="">Sin declarar</option><option value="si">Sí</option><option value="no">No</option></NativeSelect></Campo>
    </div>
    {leerCortes(cortes).error&&<p role="alert" className="text-red-700">{leerCortes(cortes).error}</p>}
    {c.cells.length>0&&<table className="w-full border-collapse"><thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1">Rango</th><th>Activa</th><th>Cobro</th><th>Días hábiles</th><th>Piezas incluidas</th><th>Ganchos incluidos</th></tr></thead>
     <tbody>{c.cells.map((x,i)=><tr key={`${x.extension}-${x.from_pieces}`} className="border-b">
      <td className="py-1">{rangoCelda(x)}</td>
      <td><input type="checkbox" aria-label={`Activa ${rangoCelda(x)}`} checked={x.active} onChange={e=>celda(i,'active',e.target.checked)}/></td>
      <td><NativeSelect aria-label={`Cobro ${rangoCelda(x)}`} value={x.charge_unit??''} onChange={e=>celda(i,'charge_unit',e.target.value||null)}><option value="protesis">Por prótesis</option><option value="pieza">Por pieza</option></NativeSelect></td>
      <td><Input aria-label={`Días ${rangoCelda(x)}`} type="number" min={0} className="h-8 w-20" value={x.business_days??''} onChange={e=>celda(i,'business_days',numero(e.target.value))}/></td>
      <td><label className="flex items-center gap-1"><input type="checkbox" checked={x.all_pieces_included} onChange={e=>celda(i,'all_pieces_included',e.target.checked)}/>todas</label>
       {!x.all_pieces_included&&<Input aria-label={`Piezas ${rangoCelda(x)}`} type="number" min={0} className="h-8 w-20" value={x.included_pieces??''} onChange={e=>celda(i,'included_pieces',numero(e.target.value))}/>}</td>
      <td><label className="flex items-center gap-1"><input type="checkbox" checked={x.all_clasps_included} onChange={e=>celda(i,'all_clasps_included',e.target.checked)}/>todos</label>
       {!x.all_clasps_included&&<Input aria-label={`Ganchos ${rangoCelda(x)}`} type="number" min={0} className="h-8 w-20" value={x.included_clasps??''} onChange={e=>celda(i,'included_clasps',numero(e.target.value))}/>}</td>
     </tr>)}</tbody></table>}
    <p className="text-muted-foreground">Cada celda activa necesita su precio en Configuración › Listas de precios.</p>
   </div>}

   <div className="space-y-1"><p className="text-[11px] font-medium">Dónde se marca en el odontograma</p>
    <table className="border-collapse"><thead><tr className="text-left text-[11px] text-muted-foreground"><th className="pr-4">Papel</th><th className="pr-3">Diente presente</th><th className="pr-3">Diente ausente</th><th>Implante</th></tr></thead>
     <tbody>{Object.entries(PAPELES).filter(([k])=>k!=='sitio_planeado'||c.category==='servicios').map(([k,l])=>{const r=c.roles.find(x=>x.role===k);return <tr key={k}><td className="pr-4">{l}</td>
      {['admits_normal','admits_ausente','admits_implante'].map(a=><td key={a}><input type="checkbox" aria-label={`${l}: ${a}`} checked={Boolean(r?.[a])} onChange={e=>papel(k,a,e.target.checked)}/></td>)}</tr>;})}</tbody></table>
   </div>
   {c.roles.some(r=>r.admits_implante)&&<div className="grid gap-3 sm:grid-cols-2">
    <Campo label="Datos del implante"><NativeSelect value={c.implant_data_policy??''} onChange={e=>set('implant_data_policy',e.target.value||null)}><option value="">Sin declarar</option><option value="obligatorio">Obligatorios para enviar</option><option value="aviso">Solo aviso si faltan</option></NativeSelect></Campo>
    <Campo label="Retención"><NativeSelect value={c.retention??''} onChange={e=>set('retention',e.target.value||null)}><Opciones mapa={RETENCION} vacio="Sin declarar"/></NativeSelect></Campo>
   </div>}
   <div className="grid gap-3 sm:grid-cols-2">
    <Marcas etiqueta="Coberturas" mapa={COBERTURAS} valor={c.coverages} onChange={v=>set('coverages',v)}/>
    <Marcas etiqueta="Datos clínicos que pide" mapa={CAMPOS} valor={c.clinical_fields} onChange={v=>set('clinical_fields',v)}/>
   </div>
   {/* 216 · Pruebas por material (David, 2026-10-30): el principal declara sus pruebas o que no lleva; un extra por cantidad puede cobrar una prueba. */}
   {c.concept_class==='principal'&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(c.no_proofs)} onChange={e=>setC(prev=>({...prev,no_proofs:e.target.checked,suggested_proof_codes:e.target.checked?[]:prev.suggested_proof_codes}))}/>No lleva pruebas</label>}
   {pruebas.length>0&&!c.no_proofs&&<Marcas etiqueta="Pruebas sugeridas" mapa={Object.fromEntries(pruebas.filter(p=>p.active!==false&&p.attributes?.tipos_trabajo?.includes(c.category)||c.suggested_proof_codes.includes(p.code)).map(p=>[p.code,p.label]))} valor={c.suggested_proof_codes} onChange={v=>set('suggested_proof_codes',v)}/>}
   {c.concept_class==='extra'&&c.charge_unit==='cantidad'&&<Campo label="Cobra la prueba"><NativeSelect aria-label="Cobra la prueba" value={c.charged_proof_code??''} onChange={e=>set('charged_proof_code',e.target.value||null)}><option value="">No cobra pruebas</option>{pruebas.filter(p=>p.active!==false&&p.attributes?.tipos_trabajo?.includes(c.category)||p.code===c.charged_proof_code).map(p=><option key={p.code} value={p.code}>{p.label}</option>)}</NativeSelect><small className="text-muted-foreground">Cada prueba de este tipo que el doctor pide suma este concepto a la cotización; su precio se edita en Precios.</small></Campo>}

   {pendientes.length>0?<Aviso tono="ambar" role="status"><p className="font-medium">Falta para guardar{c.enabled?' y dejarlo listo para capturar':''}:</p><ul className="list-disc pl-4">{pendientes.map(p=><li key={p}>{p}</li>)}</ul></Aviso>
    :<Aviso tono="verde" role="status">{c.enabled?'Listo para capturar.':'Completo; queda deshabilitado en la Captura.'}</Aviso>}
   <Campo label="Motivo del cambio" hint={`${longitudTexto(motivo)} / 500 caracteres`}><textarea className="min-h-16 w-full rounded-md border bg-card p-2 text-xs" value={motivo} onChange={e=>setMotivo(e.target.value)}/></Campo>
   {editable&&<Button size="sm" disabled={pendientes.length>0||!motivo.trim()||longitudTexto(motivo)>500} onClick={guardar}>{item?'Guardar nueva versión':'Dar de alta el concepto'}</Button>}
  </fieldset>}
 </section>;
}
