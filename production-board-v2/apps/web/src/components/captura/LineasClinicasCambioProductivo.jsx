import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {cambiarLineaClinica,cambiarDienteClinico,paresConectoresClinicos} from './cambioProductivoClinico.mjs';

const campos={grosor:'Grosor objetivo en mm',esquema_oclusal:'Esquema oclusal',borde:'Borde',ganchos:'Ganchos clínicos',color:'Color del trabajo',nivel_proteccion:'Nivel de protección',espacio_interoclusal:'Espacio interoclusal'};
const catalogos={esquema_oclusal:'guarda_esquemas',borde:'guarda_bordes',ganchos:'guarda_ganchos',color:'colores',nivel_proteccion:'guarda_niveles'};
const papeles={unidad:'Unidad',pilar_puente:'Pilar de puente',pontico:'Póntico',diente_repuesto:'Diente repuesto',pilar_removible:'Pilar de removible',anclaje_componente:'Anclaje o componente',sitio_planeado:'Sitio planeado'};
const retenciones={atornillada_directa:'Atornillada directa',sobre_pilar_personalizado:'Sobre pilar personalizado',sobre_pilar_prefabricado:'Sobre pilar prefabricado',cementada:'Cementada'};

export default function LineasClinicasCambioProductivo({lines,catalog,technicalCatalog,onChange,disabled=false}){
 const metaMap=new Map((catalog??[]).map(item=>{const d=item.definition??item;return [`${item.id??d.item_id}/${item.revision??item.current_version??d.version}`,{...d,category:item.category??d.category}];}));
 const tech=(key,current)=>{const options=(technicalCatalog??[]).filter(x=>x.catalog_key===key&&x.active!==false);
  return current&&!options.some(x=>x.code===current)?[{code:current,label:`${current} (valor guardado)`},...options]:options;};
 const editLine=(key,fn)=>onChange(cambiarLineaClinica(lines,key,fn));
 const editTooth=(key,tooth,fn)=>onChange(cambiarDienteClinico(lines,key,tooth,fn));
 const clinicalSet=(line,key,value)=>editLine(line.line_key,l=>{l.clinical_data={...(l.clinical_data??{})};if(value===undefined)delete l.clinical_data[key];else l.clinical_data[key]=value;});
 return <fieldset disabled={disabled} aria-label="Datos clínicos del trabajo"><p>Concepto, material, cantidad, dientes, papel y arcada siguen congelados por la cotización.</p>
  {lines.map(line=>{const meta=metaMap.get(`${line.catalog_item_id}/${line.catalog_item_version}`),pairs=paresConectoresClinicos(line);
   return <fieldset key={line.line_key}><legend>Línea {line.line_no} · {meta?.display_name??'Concepto guardado'}</legend>
    <p>Concepto y material guardados · {line.teeth.length} dientes · arcada {line.arch??'sin especificar'}.</p>
    {meta?.category==='implante'&&!meta.retention&&<label>Retención de la línea<select value={line.retention??''} onChange={e=>editLine(line.line_key,l=>{l.retention=e.target.value||null;})}><option value="">Sin especificar</option>{Object.entries(retenciones).map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label>}
    {meta?.coverages?.length>0&&<label>Cobertura clínica<select value={line.coverage??''} onChange={e=>editLine(line.line_key,l=>{l.coverage=e.target.value||null;})}><option value="">Sin especificar</option>{meta.coverages.map(code=><option key={code} value={code}>{code.replaceAll('_',' ')}</option>)}</select></label>}
    {(meta?.clinical_fields??[]).map(field=>{const value=line.clinical_data?.[field],label=campos[field]??field;
     if(field==='grosor')return <label key={field}>{label}<input inputMode="decimal" value={value??''} onChange={e=>clinicalSet(line,field,e.target.value||undefined)}/></label>;
     if(field==='espacio_interoclusal')return <label key={field}>{label}<textarea value={value??''} onChange={e=>clinicalSet(line,field,e.target.value)}/><small>{longitudTexto(value)} / 10,000</small></label>;
     const key=catalogos[field];return <div key={field}><label>{label}<select value={value?.code??''} onChange={e=>clinicalSet(line,field,e.target.value?{catalog_key:key,code:e.target.value,...(e.target.value==='otro'?{other:''}:{})}:undefined)}><option value="">Sin especificar</option>{tech(key,value?.code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}<option value="otro">Otro</option></select></label>{value?.code==='otro'&&<label>Otro {label.toLowerCase()}<input value={value.other??''} onChange={e=>clinicalSet(line,field,{...value,other:e.target.value})}/><small>{longitudTexto(value.other)} / 100</small></label>}</div>;
    })}
    {pairs.length>0&&<div role="group" aria-label={`Conectores de línea ${line.line_no}`}><p>Conectores entre dientes vecinos</p>{pairs.map(pair=>{const checked=line.connectors.some(c=>c.tooth_a===pair.tooth_a&&c.tooth_b===pair.tooth_b);return <label key={`${pair.tooth_a}/${pair.tooth_b}`}><input type="checkbox" checked={checked} onChange={e=>editLine(line.line_key,l=>{l.connectors=l.connectors.filter(c=>c.tooth_a!==pair.tooth_a||c.tooth_b!==pair.tooth_b);if(e.target.checked)l.connectors.push(pair);})}/>Conector {pair.tooth_a}–{pair.tooth_b}</label>;})}</div>}
    {line.teeth.map(tooth=><fieldset key={tooth.tooth}><legend>Diente {tooth.tooth} · {papeles[tooth.role]??'Papel guardado'}</legend>
     {(tooth.role==='pontico'||tooth.pontic_type!=null)&&<label>Tipo de póntico<select value={tooth.pontic_type??''} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{t.pontic_type=e.target.value||null;})}><option value="">Sin especificar</option><option value="anatomico">Anatómico</option><option value="reducido">Reducido</option><option value="prensado">Prensado</option></select></label>}
     {(tooth.role==='pilar_puente'||tooth.abutment_type!=null)&&<label>Tipo de pilar<select value={tooth.abutment_type??''} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{t.abutment_type=e.target.value||null;})}><option value="">Sin especificar</option><option value="corona_completa">Corona completa</option><option value="cofia">Cofia</option></select></label>}
     <label>Marca clínica<select value={tooth.tooth_mark??''} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{t.tooth_mark=e.target.value||null;})}><option value="">Sin marca</option><option value="se_extraera">Se extraerá</option><option value="erupcion_o_brackets">Erupción o brackets</option><option value="reservorio">Reservorio</option><option value="otro">Otro</option></select></label>
     <label>Motivo o indicación<textarea value={tooth.mark_text??''} aria-invalid={longitudTexto(tooth.mark_text)>500} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{t.mark_text=e.target.value||null;})}/><small>{longitudTexto(tooth.mark_text)} / 500 caracteres</small></label>
     <label>Color del diente<select value={tooth.shade_other!=null?'otro':tooth.shade_code??''} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{delete t.shade_catalog;delete t.shade_code;delete t.shade_other;if(e.target.value==='otro')t.shade_other='';else if(e.target.value){t.shade_catalog='colores';t.shade_code=e.target.value;}})}><option value="">Sin especificar</option>{tech('colores',tooth.shade_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}<option value="otro">Otro</option></select></label>
     {tooth.shade_other!=null&&<label>Otro color del diente<input value={tooth.shade_other} aria-invalid={longitudTexto(tooth.shade_other)>100} onChange={e=>editTooth(line.line_key,tooth.tooth,t=>{t.shade_other=e.target.value;})}/><small>{longitudTexto(tooth.shade_other)} / 100 caracteres</small></label>}
    </fieldset>)}
   </fieldset>;})}
 </fieldset>;
}
