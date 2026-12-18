import {arcadaFDI,ordenBoca} from '../../../../../shared/captura-odontograma.mjs';

// Captura simplificada (maqueta aprobada por David, 2026-10-30): cuatro tipos (Barras desde 2026-11-11), odontograma adulto y solo se tocan dientes.
// El estado en boca (ausente o implante) ya no se elige: lo deduce el tipo del trabajo (David, 2026-10-30, «lo deduce el tipo»).
export const TIPOS_SIMPLES={fija:'Fija',removible:'Removible',implante:'Implante',barras:'Barras',modelos:'Modelos'};
export const ARCADAS_SIMPLES=[['superior','Superior'],['inferior','Inferior']];
const def=i=>i?.definition??i;
const rolesDe=i=>i?.roles??def(i)?.roles??[];
const admite=(item,role,state)=>rolesDe(item).some(r=>r.role===role&&r[`admits_${state}`]);

// unidad: toque = corona · implante: toque = implante · barra: arcada + toque = implante
// removible: arcada + 1 toque = diente que falta, 2 = gancho o apoyo, 3 = quitar · arcada: solo arcada, sin dientes.
export function modoToqueCaptura(item){
 if(!item)return null;const d=def(item),category=item.category??d.category;
 if(category==='barras')return 'barra';
 if(category==='implante')return ['arcada','protesis'].includes(d.charge_unit)?'barra':'implante';
 if(category==='removible')return admite(item,'pilar_removible','normal')?'removible':'arcada';
 return 'unidad';
}
// La corona sobre implante necesita la retención (regla existente del odontograma) salvo que el concepto ya la fije.
export const RETENCIONES_CAPTURA=[['atornillada_directa','Atornillada directa'],['sobre_pilar_personalizado','Sobre pilar personalizado'],['sobre_pilar_prefabricado','Sobre pilar prefabricado'],['cementada','Cementada'],['cemento_atornillada','Cemento-atornillada']];
export const pideRetencionCaptura=item=>modoToqueCaptura(item)==='implante'&&def(item)?.retention==null;
export function fijarRetencionCaptura(form,workId,retention){
 const next=structuredClone(form),line=principal(next.works.find(w=>w.id===workId)??{lines:[]});if(line)line.retention=retention||null;return next;
}
// Cantidad del material que se cobra por cantidad (David, 2026-10-30: «campo cantidad solo en esos 4 modelos», los modelos
// impresos): solo esos conceptos la piden; se guarda tal cual y el odontograma compartido exige un entero mayor que cero.
export const pideCantidadCaptura=item=>(item?.definition??item)?.concept_class==='principal'&&(item?.definition??item)?.charge_unit==='cantidad';
export function fijarCantidadCaptura(form,workId,quantity){
 const next=structuredClone(form),line=principal(next.works.find(w=>w.id===workId)??{lines:[]});if(line)line.quantity=String(quantity??'').trim();return next;
}
// Sistema y conexión de cada implante (R9, David 2026-10-22): son datos de la boca, compartidos por los trabajos que tocan
// ese implante; cambiar el sistema quita la conexión porque cada conexión pertenece a un sistema.
export function fijarImplanteCaptura(form,tooth,{sistema,conexion}={}){
 const next=structuredClone(form),s=next.tooth_states.find(x=>x.tooth===tooth&&x.state==='implante');if(!s)return form;
 if(sistema!==undefined){s.implant_system_catalog=sistema?'implante_sistemas':null;s.implant_system_code=sistema||null;s.implant_connection_catalog=null;s.implant_connection_code=null;}
 if(conexion!==undefined){s.implant_connection_catalog=conexion?'implante_conexiones':null;s.implant_connection_code=conexion||null;}
 return next;
}
// Pilar de cada implante (256, BAR-11): altura y diámetro en mm y código de referencia opcional. Como el sistema y la
// conexión, es dato de la boca. Un campo vacío se guarda como null.
export function fijarPilarCaptura(form,tooth,{altura,diametro,referencia}={}){
 const next=structuredClone(form),s=next.tooth_states.find(x=>x.tooth===tooth&&x.state==='implante');if(!s)return form;
 const v=x=>x===''||x==null?null:x;
 if(altura!==undefined)s.abutment_height=v(altura);if(diametro!==undefined)s.abutment_diameter=v(diametro);if(referencia!==undefined)s.abutment_reference=v(referencia);
 return next;
}
// «Copiar el primer renglón a los demás»: los implantes del trabajo toman sistema, conexión y pilar del primero.
export function copiarPrimerImplanteCaptura(form,dientes){
 const next=structuredClone(form),estados=dientes.map(t=>next.tooth_states.find(x=>x.tooth===t&&x.state==='implante')).filter(Boolean);
 const [primero,...resto]=estados;if(!primero)return form;
 for(const s of resto)for(const k of ['implant_system_catalog','implant_system_code','implant_connection_catalog','implant_connection_code','abutment_height','abutment_diameter','abutment_reference'])s[k]=primero[k]??null;
 return next;
}
// Dudas del dentista sobre la barra (256, BAR-11): texto libre opcional; `null` quita el cuadro.
export function fijarDudasCaptura(form,workId,texto){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(w)w.dentist_questions=texto;return next;
}
// Formato de prótesis sobre implante (David, 2026-10-30: «vuelven dentro del trabajo de implante»): los campos que el concepto
// pide en Configuración se guardan en la línea principal; `undefined` quita el dato.
export function fijarDatoClinicoCaptura(form,workId,campo,valor){
 const next=structuredClone(form),line=principal(next.works.find(w=>w.id===workId)??{lines:[]});if(!line)return form;
 line.clinical_data={...line.clinical_data};if(valor===undefined)delete line.clinical_data[campo];else line.clinical_data[campo]=valor;return next;
}
export const pideArcadaCaptura=modo=>['barra','removible','arcada'].includes(modo);
// Maqueta del odontograma en arcada (David, 2026-11-12): «Ambas» solo donde el concepto se cobra por arcada y no es removible
// (la removible lleva una sola arcada; shared/captura-odontograma.mjs, ARCADA_INVALIDA).
export const arcadasCaptura=item=>{const d=item?.definition??item;return d?.charge_unit==='arcada'&&(item?.category??d?.category)!=='removible'?[...ARCADAS_SIMPLES,['ambas','Ambas']]:ARCADAS_SIMPLES;};
export const TEXTO_SIN_ARCADA='Primero elige la arcada; después toca las posiciones.';
// V-175 (R-81, David 2026-12-05): «Ambas» en Barras se cobra una vez por arcada y la pantalla lo avisa. No habla de guardas: el laboratorio no las maneja (PRO-33).
export const AVISO_AMBAS_ARCADAS='Ambas arcadas son dos barras, una superior y una inferior. Cada una se cobra.';
export const avisoAmbasCaptura=(item,line)=>line?.arch==='ambas'&&(item?.category??item?.definition?.category)==='barras'?AVISO_AMBAS_ARCADAS:null;
export const enArcadaCaptura=(arch,tooth)=>arch==='ambas'||arcadaFDI(tooth)===arch;
export const TEXTO_TOQUE_CAPTURA={
 unidad:'Toca los dientes de este trabajo.',
 implante:'Toca cada posición con implante.',
 barra:'Elige la arcada y toca cada posición con implante.',
 removible:'Elige la arcada. Un toque: diente que falta. Dos toques: gancho o apoyo. Tres: quitar.',
 arcada:'Solo elija la arcada.',
};
const papelBase=(item,modo)=>modo==='implante'?(rolesDe(item).find(r=>r.admits_implante)?.role??'unidad'):modo==='barra'?'anclaje_componente':(rolesDe(item).find(r=>r.admits_normal)?.role??'unidad');
const principal=w=>w.lines.find(l=>l.line_no===1)??w.lines[0];

// Devuelve {form, aviso}. Solo cambia la línea principal del trabajo; la página recalcula los estados en boca.
export function tocarDienteCaptura(form,workId,tooth,item){
 const next=structuredClone(form),work=next.works.find(w=>w.id===workId),line=work&&principal(work),modo=modoToqueCaptura(item);
 if(!line||!modo)return {form,aviso:'Elige primero el material del trabajo.'};
 if(modo==='arcada')return {form,aviso:'Este trabajo no lleva dientes: solo elija la arcada.'};
 if(pideArcadaCaptura(modo)){
  if(!line.arch)return {form,aviso:'Elige primero la arcada.'};
  if(!enArcadaCaptura(line.arch,tooth))return {form,aviso:`El diente ${tooth} no es de la arcada ${line.arch}.`};
 }
 const actual=line.teeth.find(t=>t.tooth===tooth);
 if(modo==='removible'){
  if(!actual)line.teeth.push({tooth,role:'diente_repuesto'});
  else if(actual.role==='diente_repuesto')line.teeth=line.teeth.map(t=>t.tooth===tooth?{tooth,role:'pilar_removible'}:t);
  else line.teeth=line.teeth.filter(t=>t.tooth!==tooth);
 }else if(actual)line.teeth=line.teeth.filter(t=>t.tooth!==tooth);
 else line.teeth.push({tooth,role:papelBase(item,modo)});
 const orden=ordenBoca(line.teeth.map(t=>t.tooth));line.teeth=line.teeth.map(t=>({...t,mouth_order:orden.indexOf(t.tooth)+1}));
 if(!pideArcadaCaptura(modo)){const arcos=[...new Set(line.teeth.map(t=>arcadaFDI(t.tooth)))];line.arch=arcos.length===1?arcos[0]:null;}
 return {form:next,aviso:null};
}
// Cambiar de arcada quita los dientes de la otra.
export function fijarArcadaCaptura(form,workId,arch){
 const next=structuredClone(form),line=principal(next.works.find(w=>w.id===workId)??{lines:[]});if(!line)return form;
 line.arch=arch||null;line.teeth=line.teeth.filter(t=>enArcadaCaptura(arch,t.tooth));return next;
}

// Estados en boca deducidos de los trabajos: implante en corona o barra sobre implantes; ausente donde se repone un diente.
// Conserva los datos del implante (sistema, conexión) que ya tenía la entrada del mismo diente y estado.
export function estadosBocaCaptura(works,catalog,previos=[]){
 const prev=new Map((previos??[]).map(s=>[`${s.tooth}:${s.state}`,s])),out=new Map();
 for(const w of works){const modo=modoToqueCaptura(catalog.find(c=>c.id===w.catalog_item_id));
  for(const l of w.lines)for(const t of l.teeth){
   const state=t.role==='diente_repuesto'?'ausente':['implante','barra'].includes(modo)?'implante':null;
   if(state&&!out.has(t.tooth))out.set(t.tooth,prev.get(`${t.tooth}:${state}`)??{tooth:t.tooth,state});
  }}
 return ordenBoca([...out.keys()]).map(n=>out.get(n));
}
// Dos trabajos que piden estados distintos para el mismo diente (p. ej. corona normal y diente repuesto).
export function choquesBocaCaptura(works,catalog){
 const vistos=new Map(),choques=[];
 for(const [i,w]of works.entries()){const modo=modoToqueCaptura(catalog.find(c=>c.id===w.catalog_item_id));
  for(const l of w.lines)for(const t of l.teeth){const state=t.role==='diente_repuesto'?'ausente':['implante','barra'].includes(modo)?'implante':'normal',previo=vistos.get(t.tooth);
   if(previo&&previo.state!==state)choques.push(`El diente ${t.tooth} está en el trabajo ${previo.n} y en el trabajo ${i+1} con estados distintos en boca.`);
   else if(!previo)vistos.set(t.tooth,{state,n:i+1});}}
 return choques;
}

// Pruebas: «requiere pruebas» y, en la captura, qué pruebas en texto libre (abajo).
const activa=p=>!p.cancel_reason&&!['cancelada','cerrada_por_cancelacion'].includes(p.state);
export function numeroPruebasCaptura(plan){return (plan??[]).filter(activa).length;}
// Pruebas en texto libre (David, 2026-12-06): «Este trabajo requiere pruebas» abre un campo donde el dentista escribe qué
// pruebas requiere; viaja como una prueba «Otro» con ese texto. Al desmarcar se quitan las que aún no se guardan.
export function fijarRequierePruebasCaptura(plan,requiere,workId){
 const items=[...(plan??[])];
 if(!requiere)return items.filter(p=>p.id||!activa(p));
 if(!items.some(activa))items.push({client_key:`${workId}:${crypto.randomUUID()}`,kind:'otro',name:'Otro',other_text:'',state:'creada'});
 return items;
}
export function textoPruebasCaptura(plan,clave,texto){return (plan??[]).map(p=>(p.id??p.client_key)===clave?{...p,other_text:texto}:p);}
// Lista de pruebas del trabajo: las del catálogo `pruebas` para su tipo; si el material declara «Pruebas sugeridas» en
// Configuración, solo esas (respuestas del laboratorio del 2026-10-30, por material).
// «No lleva pruebas» (216) deja la lista vacía.
export function pruebasDelTrabajoCaptura(technical,category,item){
 if(def(item)?.no_proofs)return [];
 const delTipo=(technical??[]).filter(t=>t.catalog_key==='pruebas'&&t.active!==false&&t.attributes?.tipos_trabajo?.includes(category));
 const sugeridas=def(item)?.suggested_proof_codes??[];
 return sugeridas.length?delTipo.filter(t=>sugeridas.includes(t.code)):delTipo;
}
// Al cambiar el material, una prueba aún sin guardar que ya no está en la lista queda sin elegir.
// Si el material no lleva pruebas, las aún sin guardar se quitan.
export function ajustarPruebasAlMaterialCaptura(plan,disponibles,item){
 if(def(item)?.no_proofs)return (plan??[]).filter(p=>p.id);
 return (plan??[]).map(p=>p.id||p.kind!=='catalogo'||!p.proof_code||disponibles.some(d=>d.code===p.proof_code)?p:{...p,proof_code:'',name:''});
}
// Cobro de pruebas (216; David, 2026-10-30: «programa el cargo… editable»): cada extra por cantidad del tipo que declara
// «Cobra la prueba» lleva tantas unidades como pruebas activas de ese código tiene el trabajo; sin pruebas, la línea se quita.
// El precio sale de la lista de precios del extra.
export function cobrarPruebasCaptura(form,workId,catalog){
 const next=structuredClone(form),work=next.works.find(w=>w.id===workId);if(!work)return form;
 const cuenta=new Map();for(const p of (work.planned_proofs??[]).filter(activa))if(p.kind==='catalogo'&&p.proof_code)cuenta.set(p.proof_code,(cuenta.get(p.proof_code)??0)+1);
 const cargos=(catalog??[]).filter(c=>c.category===work.category&&def(c)?.concept_class==='extra'&&def(c)?.charge_unit==='cantidad'&&def(c)?.enabled!==false&&def(c)?.charged_proof_code);
 for(const c of cargos){
  const n=cuenta.get(def(c).charged_proof_code)??0,linea=work.lines.find(l=>l.line_no>1&&l.catalog_item_id===c.id);
  if(!n){if(linea)work.lines=work.lines.filter(l=>l!==linea);continue;}
  if(linea)linea.quantity=String(n);
  else work.lines.push({line_key:crypto.randomUUID(),line_no:Math.max(1,...work.lines.map(l=>l.line_no))+1,catalog_item_id:c.id,catalog_item_version:String(c.revision??c.current_version??c.version??def(c)?.version),quantity:String(n),teeth:[],connectors:[]});
 }
 return next;
}
export function erroresPruebasSimplesCaptura(works){
 return [...works.flatMap((w,i)=>(w.planned_proofs??[]).filter(p=>activa(p)&&!p.id).flatMap((p,k)=>p.kind==='otro'?((p.other_text??'').trim()?[]:[`Trabajo ${i+1}: escribe qué pruebas requiere.`]):p.proof_code?[]:[`Trabajo ${i+1}: elige la prueba ${k+1}.`])),...erroresTerminacionCaptura(works)];
}
// «Otra» terminación (David, 2026-12-06): su descripción es obligatoria y de hasta 100 caracteres.
export function erroresTerminacionCaptura(works){
 return works.flatMap((w,i)=>{if(w.cervical_finish_other==null)return [];const n=[...w.cervical_finish_other.trim()].length;
  return !n?[`Trabajo ${i+1}: describe la terminación cervical.`]:n>100?[`Trabajo ${i+1}: la terminación admite hasta 100 caracteres; lleva ${n}.`]:[];});
}

// Lo que envía el dentista/clínica se marca por trabajo. Hasta la migración 216 el servidor lo guarda por orden: se manda la unión.
export const claveEnviado=e=>e.kind==='otro'?`otro:${(e.other_text??'').trim().toLowerCase()}`:`cat:${e.item_code}`;
export function unionEnviadosCaptura(works){const m=new Map();for(const w of works)for(const e of w.sent_items??[])if(!m.has(claveEnviado(e)))m.set(claveEnviado(e),e);return [...m.values()];}
export function marcarEnviadoCaptura(form,workId,elemento,marcado){
 const works=form.works.map(w=>{if(w.id!==workId)return w;const resto=(w.sent_items??[]).filter(e=>claveEnviado(e)!==claveEnviado(elemento)&&!(elemento.kind==='otro'&&e.kind==='otro'));return {...w,sent_items:marcado?[...resto,elemento]:resto};});
 return {...form,works,sent_items:unionEnviadosCaptura(works)};
}
// Al abrir una orden guardada, cada elemento se marca en los trabajos donde se marcó (work_ids, 217). Las órdenes anteriores
// no los traen: el elemento va en los trabajos de un tipo que lo admite y «Otro» en el primero.
export function repartirEnviadosCaptura(form,disponibles){
 const items=form.sent_items??[];
 return {...form,works:form.works.map((w,i)=>({...w,sent_items:items.filter(e=>e.work_ids?.length?e.work_ids.includes(w.work_id??w.id):e.kind==='otro'?i===0:disponibles.some(d=>d.code===e.item_code&&d.attributes?.tipos_trabajo?.includes(w.category)))}))};
}
// Pasos 4 a 6 del trabajo (David, 2026-10-30; 219): colorímetro con las guías de Configuración, terminación cervical del
// catálogo del laboratorio y si el doctor pide diseño antes de hacer el trabajo. Cambiar la guía vacía el tono; quitar el
// diseño quita la nota. Ningún valor se elige por fábrica.
export function fijarColorimetroCaptura(form,workId,{guide,tone,other}={}){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(!w)return form;
 if(other!==undefined)w.shade={other};
 else if(guide!==undefined)w.shade=guide?{guide,tone:''}:null;
 else if(tone!==undefined&&w.shade?.guide)w.shade={guide:w.shade.guide,tone,...(w.shade.guide_revision?{guide_revision:w.shade.guide_revision}:{})};
 return next;
}
// TERMINACION_OTRA es el valor del menú para «Otra»: vacía el código y abre «Describe la terminación».
export const TERMINACION_OTRA='__otra';
export function fijarTerminacionCaptura(form,workId,code){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(!w)return form;
 if(code===TERMINACION_OTRA){w.cervical_finish_code=null;w.cervical_finish_other=w.cervical_finish_other??'';}
 else{w.cervical_finish_code=code||null;w.cervical_finish_other=null;}
 return next;
}
export function fijarTerminacionOtraCaptura(form,workId,texto){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(w&&w.cervical_finish_other!=null){w.cervical_finish_other=texto;w.cervical_finish_code=null;}return next;
}
export function fijarDisenoCaptura(form,workId,{requiere,nota}={}){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(!w)return form;
 if(requiere!==undefined){w.requires_design=requiere;if(requiere!==true)w.design_note=null;}
 if(nota!==undefined&&w.requires_design===true)w.design_note=nota;
 return next;
}
// Metal del trabajo (220, PRO-57): solo en conceptos que lo piden; elige la ruta. El dentista indica la aleación y si es
// corona o incrustación, nunca el proceso: la hoja 3 del laboratorio imprime la corona de metal cerámico y cuela la
// incrustación de metal cerámico y todo el NPG (David, 2026-11-03).
export const METALES_SIMPLES=[['impreso','Metal cerámico · corona'],['colado_ceramico','Metal cerámico · incrustación'],['colado_npg','NPG · corona o incrustación']];
export function fijarMetalCaptura(form,workId,metal){
 const next=structuredClone(form),w=next.works.find(x=>x.id===workId);if(w)w.metal_process=metal||null;return next;
}
// Lo que viaja al guardar: un color a medias (guía sin tono, Otro vacío) no se manda y el servidor conserva lo guardado.
export function dtoPasosTrabajoCaptura(w){
 const s=w.shade,shade=s==null?null:s.other!==undefined?(s.other.trim()?{other:s.other.trim()}:undefined):(s.guide&&s.tone?{guide:s.guide,tone:s.tone,...(s.guide_revision?{guide_revision:s.guide_revision}:{})}:undefined);
 return {...(shade!==undefined?{shade}:{}),cervical_finish_code:w.cervical_finish_other!=null?null:w.cervical_finish_code??null,cervical_finish_other:w.cervical_finish_other!=null?(w.cervical_finish_other.trim()||null):null,requires_design:w.requires_design??null,design_note:w.requires_design===true?(w.design_note?.trim()||null):null,metal_process:w.metal_process??null,dentist_questions:w.category==='barras'?(w.dentist_questions?.trim()||null):null};// BAR-11: las dudas solo viajan en Barras.
}
