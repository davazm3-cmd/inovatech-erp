import CampoFormatoImplante from './CampoFormatoImplante.jsx';
import AltaImplanteCaptura from './AltaImplanteCaptura.jsx';
import {esCampoFormatoImplante} from '../../../../../shared/captura-formato-implante.mjs';
import {useState} from 'react';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {LIMITE_DUDAS_BARRA,LIMITE_REFERENCIA_PILAR} from '../../../../../shared/captura-barras.mjs';
import useEscalaAncho from './useEscalaAncho.js';
import {arcadaFDI,dientesDenticion,ordenBoca} from '../../../../../shared/captura-odontograma.mjs';
import {posicionArcada} from './arcadaGeometria.mjs';
import {fijarMetalCaptura,METALES_SIMPLES,fijarDatoClinicoCaptura,TIPOS_SIMPLES,RETENCIONES_CAPTURA,TEXTO_TOQUE_CAPTURA,TEXTO_SIN_ARCADA,avisoAmbasCaptura,arcadasCaptura,enArcadaCaptura,modoToqueCaptura,pideArcadaCaptura,pideRetencionCaptura,tocarDienteCaptura,fijarArcadaCaptura,fijarRetencionCaptura,pideCantidadCaptura,fijarCantidadCaptura,fijarImplanteCaptura,fijarPilarCaptura,copiarPrimerImplanteCaptura,fijarDudasCaptura,numeroPruebasCaptura,pruebasDelTrabajoCaptura,ajustarPruebasAlMaterialCaptura,cobrarPruebasCaptura,fijarNumeroPruebasCaptura,elegirPruebaCaptura,marcarEnviadoCaptura,fijarColorimetroCaptura,fijarTerminacionCaptura,fijarDisenoCaptura} from './capturaSimple.mjs';

// Tarjeta de un trabajo en la captura simplificada (maqueta aprobada por David, 2026-10-30):
// tipo, instrucciones con el material y el odontograma adulto (paso 3), colorímetro (4), terminación cervical (5), diseño (6),
// pruebas (7), lo que envía el dentista/clínica (8) y archivos (9); orden de David del 2026-10-30.
// Barras (David, 2026-11-13): el material se llama «Tipo de estructura (barra)» y no lleva terminación cervical; los pasos
// siguientes se recorren uno. En todos: «Requiere diseño digital» y el odontograma sin «adulto».
const ADULTOS=dientesDenticion('adulta');
// El bloque «Sistema y conexión de cada implante» va debajo del odontograma: si estuviera arriba, al aparecer movería
// los dientes y el siguiente toque caería en otro (hallazgo 7 de la revisión de admin-lab, 2026-11-12).
// Odontograma en arcada (maqueta aprobada por David, 2026-11-12): los 32 dientes sobre dos medias elipses de 660×560 px,
// vistos de frente al paciente (su derecha a la izquierda). Mismas medidas que la maqueta.
const DIENTES=['superior','inferior'].flatMap(a=>ordenBoca(ADULTOS.filter(n=>arcadaFDI(n)===a)).map((n,i,fila)=>({n,a,...posicionArcada(i,fila.length,a)})));
const MARCA={unidad:'Corona',anclaje_componente:'Implante',diente_repuesto:'Falta',pilar_removible:'Gancho'};
const def=i=>i?.definition??i;
const activa=p=>!p.cancel_reason&&!['cancelada','cerrada_por_cancelacion'].includes(p.state);

export default function TrabajoCapturaSimple({work,index,color,catalog,technical,policy,form,setForm,estado,urgencia,instrucciones,onType,onPrincipal,onRemove,puedeQuitar,disabled,ranuraArchivos,onArchivosAqui,puedeAgregarImplante=false,onImplanteAgregado,guias=[]}){
 const [aviso,setAviso]=useState(null),[otro,setOtro]=useState(''),[cajaRef,escalaBoca]=useEscalaAncho(660);
 const guardado=Boolean(work.work_id),n=index+1,item=catalog.find(c=>c.id===work.catalog_item_id),modo=modoToqueCaptura(item),line=work.lines.find(l=>l.line_no===1)??work.lines[0];
 const materiales=catalog.filter(c=>c.category===work.category&&def(c).concept_class==='principal'&&def(c).enabled!==false).sort((a,b)=>def(a).display_name.localeCompare(def(b).display_name,'es'));
 const pruebasDisponibles=pruebasDelTrabajoCaptura(technical,work.category,item);
 const enviables=technical.filter(t=>t.catalog_key==='elementos_enviados'&&t.active!==false&&t.attributes?.tipos_trabajo?.includes(work.category));
 const maximo=policy?.maximo_por_trabajo??null,plan=work.planned_proofs??[],cuantas=numeroPruebasCaptura(plan),guardadas=plan.filter(p=>p.id&&activa(p)).length;
 const cambiarPlan=next=>setForm(f=>cobrarPruebasCaptura({...f,works:f.works.map(w=>w.id===work.id?{...w,planned_proofs:next,plan_edited:true}:w)},work.id,catalog));
 const tocar=tooth=>{const r=tocarDienteCaptura(form,work.id,tooth,item);setAviso(r.aviso);if(!r.aviso)setForm(()=>r.form);};
 const marcado=code=>(work.sent_items??[]).some(e=>e.kind==='catalogo'&&e.item_code===code),otroMarcado=(work.sent_items??[]).find(e=>e.kind==='otro');
 const tecnico=key=>(technical??[]).filter(i=>i.catalog_key===key&&i.active!==false),dientesTrabajo=new Set(work.lines.flatMap(l=>l.teeth.map(t=>t.tooth))),implantes=(form.tooth_states??[]).filter(st=>st.state==='implante'&&dientesTrabajo.has(st.tooth)).sort((a,b)=>a.tooth-b.tooth);// BAR-11: en orden de diente, como los avisos; el primer renglón es el que se copia.
 const implantado=['implante','barra'].includes(modo),fuera=a=>!item||modo==='arcada'||pideArcadaCaptura(modo)&&(!line?.arch||!['ambas',a].includes(line.arch));
 const piezas=line?.teeth??[],formato=(item?def(item).clinical_fields??[]:[]).filter(esCampoFormatoImplante)
  // Barras (256, BAR-11): la altura y el diámetro del pilar van por implante, no por trabajo.
  .filter(k=>!(work.category==='barras'&&['altura_pilar','diametro_pilar'].includes(k)));
 const Paso=({num,children})=><h4 className="captura-paso-titulo"><span className="captura-paso-num" aria-hidden="true">{num}</span>{children}</h4>;
 const shade=work.shade,otroColor=shade?.other!==undefined,guia=guias.find(g=>g.id===shade?.guide),terminaciones=tecnico('terminaciones_cervicales');
 const terminacionGuardada=work.cervical_finish_code&&!terminaciones.some(t=>t.code===work.cervical_finish_code);
 const tipo=TIPOS_SIMPLES[work.category]??'',bloqueado=disabled||!work.category,sinPruebas=Boolean(def(item)?.no_proofs);
 const esBarra=work.category==='barras',paso=k=>esBarra&&k>5?k-1:k,nombreMaterial=esBarra?'Tipo de estructura (barra)':'Material del trabajo';
 return <article className="captura-trabajo-tarjeta abierto captura-simple-trabajo" style={{'--color-trabajo':color}} data-capture-instance={work.id} data-help-id="captura.trabajos" aria-label={`Trabajo ${n}`}>
  <header className="captura-simple-cabecera"><h3 className="captura-trabajo-titulo"><span className="captura-trabajo-color" aria-hidden="true"/>Trabajo {n}</h3>
   <div role="radiogroup" aria-label={`Tipo del trabajo ${n}`} className="captura-tipos-lista" data-help-id="captura.trabajo.tipo">{Object.entries(TIPOS_SIMPLES).map(([key,label])=><label key={key} className="captura-tipo-pastilla"><input type="radio" data-capture-id="captura.trabajo-simple.tipo" data-capture-instance={key} name={`tipo-${work.id}`} value={key} checked={work.category===key} disabled={disabled||Boolean(work.work_id)} onChange={()=>onType(work,key)}/>{label}</label>)}</div>
   {puedeQuitar&&<button type="button" className="captura-trabajo-quitar" disabled={disabled||Boolean(work.work_id)} onClick={()=>onRemove(work)}>Quitar trabajo</button>}
  </header>
  {estado}
  {!work.category&&<p className="captura-extras-vacio" data-capture-id="captura.trabajo-simple.sin-tipo" data-capture-kind="mensaje" data-help-id="captura.trabajo.tipo">Elige Fija, Removible, Implante o Barras para habilitar los pasos siguientes.</p>}
  {urgencia}
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.paso-instrucciones" data-help-id="captura.trabajo.instrucciones"><Paso num={3}>Instrucciones de trabajo</Paso>{instrucciones}</section>
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.material-piezas" data-help-id="captura.trabajo.material" aria-label={`${esBarra?'Tipo de estructura':'Material'} y piezas del trabajo ${n}`}><h5 className="captura-simple-etiqueta">{nombreMaterial}</h5>
   <div className="captura-simple-material">
    <div className="captura-simple-material-campos">
     <label className="captura-simple-campo"><select data-capture-id="captura.trabajo-simple.material" data-help-id="captura.trabajo.concepto" aria-label={`${nombreMaterial} ${n}`} value={work.catalog_item_id??''} disabled={bloqueado} onChange={e=>{const nuevo=catalog.find(c=>c.id===e.target.value);onPrincipal(work,nuevo);setForm(f=>cobrarPruebasCaptura({...f,works:f.works.map(w=>w.id===work.id?{...w,planned_proofs:ajustarPruebasAlMaterialCaptura(w.planned_proofs,pruebasDelTrabajoCaptura(technical,work.category,nuevo),nuevo)}:w)},work.id,catalog));}}><option value="">{esBarra?'Elige el tipo de estructura':'Elige el material'}</option>{materiales.map(c=><option key={c.id} value={c.id}>{def(c).display_name}</option>)}</select></label>
     {item?.asks_metal&&<label className="captura-simple-campo" data-help-id="captura.trabajo.metal"><span>Metal</span><select data-capture-id="captura.trabajo-simple.metal" aria-label={`Metal del trabajo ${n}`} value={work.metal_process??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarMetalCaptura(f,work.id,e.target.value))}><option value="">Elige el metal</option>{METALES_SIMPLES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
     {item&&pideArcadaCaptura(modo)&&<div role="radiogroup" aria-label={`Arcada del trabajo ${n}`} className="captura-tipos-lista" data-help-id="captura.trabajo.arcada">{arcadasCaptura(item).map(([a,label])=><label key={a} className="captura-tipo-pastilla"><input type="radio" data-capture-id="captura.trabajo-simple.arcada" data-capture-instance={a} name={`arcada-${work.id}`} checked={line?.arch===a} disabled={bloqueado} onChange={()=>{setAviso(null);setForm(f=>fijarArcadaCaptura(f,work.id,a));}}/>{label}</label>)}</div>}
     {item&&pideArcadaCaptura(modo)&&avisoAmbasCaptura(item,line)&&<p className="captura-simple-ayuda" role="note" data-capture-id="captura.trabajo-simple.aviso-ambas">{avisoAmbasCaptura(item,line)}</p>}
     {item&&pideRetencionCaptura(item)&&<label className="captura-simple-campo" data-help-id="captura.trabajo.retencion"><span>Retención</span><select data-capture-id="captura.trabajo-simple.retencion" value={line?.retention??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarRetencionCaptura(f,work.id,e.target.value))}><option value="">Elige la retención</option>{RETENCIONES_CAPTURA.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
     {item&&pideCantidadCaptura(item)&&<label className="captura-simple-campo" data-help-id="captura.trabajo.cantidad"><span>Cantidad</span><input type="number" min="1" step="1" inputMode="numeric" data-capture-id="captura.trabajo-simple.cantidad" aria-label={`Cantidad del trabajo ${n}`} value={line?.quantity??'1'} disabled={bloqueado} onChange={e=>setForm(f=>fijarCantidadCaptura(f,work.id,e.target.value))}/></label>}
     <p className="captura-simple-ayuda">{!item?`${esBarra?'Elige el tipo de estructura':'Elige el material'} y toca los dientes de este trabajo en el odontograma.`:pideArcadaCaptura(modo)&&modo!=='arcada'&&!line?.arch?TEXTO_SIN_ARCADA:TEXTO_TOQUE_CAPTURA[modo]}</p>
     <p className="captura-simple-piezas" role="status" data-capture-id="captura.trabajo-simple.piezas" data-help-id="captura.trabajo.piezas">Piezas: {piezas.length?piezas.map(t=>`${t.tooth}${t.role==='pilar_removible'?' (gancho)':''}`).join(', '):modo==='arcada'&&line?.arch?`arcada ${line.arch}`:'ninguna'}</p>
     {aviso&&<p role="alert" data-capture-id="captura.trabajo-simple.aviso-toque">{aviso}</p>}
    </div>
    <div className="captura-simple-odontograma" data-help-id="captura.odontograma" aria-label={`Odontograma del trabajo ${n}`}>
     <div className="captura-simple-odontograma-cabecera"><span className="captura-simple-etiqueta">Odontograma</span><span>Vista de frente al paciente</span></div>
     <div className="captura-simple-boca-caja" ref={cajaRef} style={{height:560*escalaBoca}}><div className="captura-simple-boca" style={{transform:`scale(${escalaBoca})`,transformOrigin:'top left',marginLeft:`calc(50% - ${330*escalaBoca}px)`}}>
      <span className="captura-simple-lado derecha">Derecha</span><span className="captura-simple-lado izquierda">Izquierda</span>
      {['superior','inferior'].map(a=><span key={a} className={`captura-simple-nombre-arcada ${a}${fuera(a)?' apagada':''}`}>Arcada {a}</span>)}
      <div className="captura-simple-linea-media" aria-hidden="true"/>
      {DIENTES.map(({n:d,a,x,y})=>{const t=piezas.find(p=>p.tooth===d),apagado=fuera(a)||Boolean(line?.arch)&&pideArcadaCaptura(modo)&&!enArcadaCaptura(line.arch,d);
       return <button type="button" key={d} aria-pressed={Boolean(t)} title={t?MARCA[t.role]??t.role:undefined} style={{left:x,top:y}} className={[t&&'marcado',t&&`papel-${t.role}`,t&&implantado&&'implante',apagado&&'fuera'].filter(Boolean).join(' ')||undefined} disabled={bloqueado||apagado} onClick={()=>tocar(d)}>{d}</button>;})}
     </div></div>
     <div className="captura-simple-leyenda">
      <span><i className="muestra trabajo" aria-hidden="true"/>Diente del trabajo</span>
      <span><i className="muestra implante" aria-hidden="true"/>Implante</span>
      {modo==='removible'&&<span><i className="muestra gancho" aria-hidden="true"/>Gancho o apoyo</span>}
      <span><i className="muestra fuera" aria-hidden="true"/>Fuera de la arcada elegida</span>
     </div>
    </div>
   </div>
   {esBarra&&implantes.length>0&&<div className="captura-simple-formato captura-barra-implantes" role="group" aria-label={`Implantes del trabajo ${n}`} data-help-id="captura.trabajo.barra-implantes"><span className="captura-simple-etiqueta">Sistema, conexión y pilar del implante</span>
    <div className="captura-barra-tabla-caja"><table className="captura-barra-tabla"><thead><tr><th scope="col">Implante</th><th scope="col">Sistema *</th><th scope="col">Conexión *</th><th scope="col">Altura del pilar del implante (mm) *</th><th scope="col">Diámetro del pilar del implante (mm) *</th><th scope="col">Código de referencia del pilar del implante (opcional)</th></tr></thead>
    <tbody>{implantes.map(st=><tr key={st.tooth} data-capture-instance={st.tooth}><th scope="row">{st.tooth}</th>
     <td><select data-capture-id="captura.trabajo-simple.barra-implante-sistema" aria-label={`Sistema del implante ${st.tooth}`} value={st.implant_system_code??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:e.target.value}))}><option value="">Elige el sistema</option>{tecnico('implante_sistemas').map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select>
      {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_sistemas" disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:item.code}));}}/>}</td>
     <td><select data-capture-id="captura.trabajo-simple.barra-implante-conexion" aria-label={`Conexión del implante ${st.tooth}`} value={st.implant_connection_code??''} disabled={bloqueado||!st.implant_system_code} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:e.target.value}))}><option value="">Elige la conexión</option>{tecnico('implante_conexiones').filter(i=>i.attributes?.sistema===st.implant_system_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select>
      {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_conexiones" sistema={st.implant_system_code} disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:item.code}));}}/>}</td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-altura" inputMode="decimal" aria-label={`Altura del pilar del implante ${st.tooth} en milímetros`} value={st.abutment_height??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{altura:e.target.value.trim()}))}/></td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-diametro" inputMode="decimal" aria-label={`Diámetro del pilar del implante ${st.tooth} en milímetros`} value={st.abutment_diameter??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{diametro:e.target.value.trim()}))}/></td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-referencia" aria-label={`Código de referencia del pilar del implante ${st.tooth}`} placeholder="Si lo tienes" maxLength={LIMITE_REFERENCIA_PILAR} value={st.abutment_reference??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{referencia:e.target.value}))}/></td>
    </tr>)}</tbody></table></div>
    {implantes.length>1&&<button type="button" data-capture-id="captura.trabajo-simple.pilar-copiar" disabled={bloqueado} onClick={()=>setForm(f=>copiarPrimerImplanteCaptura(f,implantes.map(s=>s.tooth)))}>Copiar el primer renglón a los demás</button>}
    <p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.pilar-ayuda" data-capture-kind="mensaje">Cada implante de la barra lleva pilar del implante. Los datos con * se piden para enviar o registrar la orden.</p></div>}
   {!esBarra&&implantes.length>0&&<div className="captura-simple-formato" role="group" aria-label={`Implantes del trabajo ${n}`} data-help-id="captura.odontograma"><span className="captura-simple-etiqueta">Sistema y conexión de cada implante</span>
    {implantes.map(st=><div key={st.tooth} className="captura-simple-formato-campos captura-implante" data-capture-instance={st.tooth}>
     <div className="captura-implante-columna"><label className="captura-simple-campo"><span>Sistema del implante {st.tooth}</span><select data-capture-id="captura.trabajo-simple.implante-sistema" aria-label={`Sistema del implante ${st.tooth}`} value={st.implant_system_code??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:e.target.value}))}><option value="">Sin especificar</option>{tecnico('implante_sistemas').map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label>
     {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_sistemas" disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:item.code}));}}/>}</div>
     <div className="captura-implante-columna"><label className="captura-simple-campo"><span>Conexión del implante {st.tooth}</span><select data-capture-id="captura.trabajo-simple.implante-conexion" aria-label={`Conexión del implante ${st.tooth}`} value={st.implant_connection_code??''} disabled={bloqueado||!st.implant_system_code} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:e.target.value}))}><option value="">Sin especificar</option>{tecnico('implante_conexiones').filter(i=>i.attributes?.sistema===st.implant_system_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label>
     {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_conexiones" sistema={st.implant_system_code} disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:item.code}));}}/>}</div>
    </div>)}</div>}
   {formato.length>0&&<div className="captura-simple-formato" role="group" aria-label={`Formato de implante del trabajo ${n}`} data-help-id="captura.trabajos"><span className="captura-simple-etiqueta">Formato de prótesis sobre implante</span>
    <div className="captura-simple-formato-campos">{formato.map(k=><CampoFormatoImplante key={k} campo={k} valor={line?.clinical_data?.[k]} onChange={v=>setForm(f=>fijarDatoClinicoCaptura(f,work.id,k,v))}/>)}</div></div>}
  </section>
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.colorimetro" data-help-id="captura.trabajo.colorimetro" aria-label={`Colorímetro del trabajo ${n}`}><Paso num={4}>Colorímetro</Paso>
   {guias.length||otroColor?<div className="captura-simple-material-campos">
    <label className="captura-simple-campo"><span>Guía de color</span><select data-capture-id="captura.trabajo-simple.color-guia" aria-label={`Guía de color del trabajo ${n}`} value={otroColor?'__otro':shade?.guide??''} disabled={bloqueado} onChange={e=>setForm(f=>e.target.value==='__otro'?fijarColorimetroCaptura(f,work.id,{other:''}):fijarColorimetroCaptura(f,work.id,{guide:e.target.value}))}><option value="">Sin color</option>{guias.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}<option value="__otro">Otro</option></select></label>
    {shade?.guide&&<label className="captura-simple-campo"><span>Tono</span><select data-capture-id="captura.trabajo-simple.color-tono" aria-label={`Tono del trabajo ${n}`} value={shade.tone??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarColorimetroCaptura(f,work.id,{tone:e.target.value}))}><option value="">Elige el tono</option>{(guia?.tones??[]).map(t=><option key={t.code} value={t.code}>{t.label}</option>)}{shade.tone&&guia&&!guia.tones?.some(t=>t.code===shade.tone)&&<option value={shade.tone}>{work.shade_label??shade.tone} (guardado)</option>}</select></label>}
    {otroColor&&<label className="captura-simple-campo"><span>Cuál color</span><input data-capture-id="captura.trabajo-simple.color-otro" aria-label={`Cuál color, trabajo ${n}`} maxLength={100} value={shade.other} disabled={bloqueado} onChange={e=>setForm(f=>fijarColorimetroCaptura(f,work.id,{other:e.target.value}))}/></label>}
    {shade?.guide&&!guia&&<p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.color-guardado" data-capture-kind="mensaje">Color guardado: {work.shade_label??'guía que ya no está vigente'}. Elige otra guía para cambiarlo.</p>}
   </div>:<p className="captura-extras-vacio" data-capture-id="captura.trabajo-simple.sin-guias" data-capture-kind="mensaje">El laboratorio no ha dado de alta guías de color en Configuración. Puedes indicar el color en las instrucciones.</p>}
   {esBarra&&<p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.color-barra" data-capture-kind="mensaje">En una barra el color se pide para enviar o registrar la orden.</p>}
  </section>
  {!esBarra&&<section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.terminacion" data-help-id="captura.trabajo.terminacion" aria-label={`Terminación cervical del trabajo ${n}`}><Paso num={5}>Terminación cervical</Paso>
   {terminaciones.length||terminacionGuardada?<label className="captura-simple-campo"><span>Terminación</span><select data-capture-id="captura.trabajo-simple.terminacion-select" aria-label={`Terminación cervical del trabajo ${n}`} value={work.cervical_finish_code??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarTerminacionCaptura(f,work.id,e.target.value))}><option value="">Sin especificar</option>{terminaciones.map(t=><option key={t.code} value={t.code}>{t.label}</option>)}{terminacionGuardada&&<option value={work.cervical_finish_code}>{work.cervical_finish_code} (ya no está en la lista)</option>}</select></label>
   :<p className="captura-extras-vacio" data-capture-id="captura.trabajo-simple.sin-terminaciones" data-capture-kind="mensaje">El laboratorio no tiene terminaciones activas en Configuración.</p>}
  </section>}
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.diseno" data-help-id="captura.trabajo.diseno" aria-label={`Diseño del trabajo ${n}`}><Paso num={paso(6)}>Requiere diseño digital</Paso>
   <div role="radiogroup" aria-label={`¿El trabajo ${n} requiere diseño digital?`} className="captura-tipos-lista">{[[true,'Sí'],[false,'No']].map(([v,label])=><label key={label} className="captura-tipo-pastilla"><input type="radio" data-capture-id="captura.trabajo-simple.diseno-opcion" data-capture-instance={v?'si':'no'} name={`diseno-${work.id}`} checked={work.requires_design===v} disabled={bloqueado} onChange={()=>setForm(f=>fijarDisenoCaptura(f,work.id,{requiere:v}))}/>{label}</label>)}</div>
   {work.requires_design===true&&<label className="captura-simple-campo"><span>Nota del diseño</span><textarea data-capture-id="captura.trabajo-simple.diseno-nota" aria-label={`Nota del diseño, trabajo ${n}`} maxLength={2000} rows={2} value={work.design_note??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarDisenoCaptura(f,work.id,{nota:e.target.value}))}/></label>}
   <p className="captura-simple-ayuda">Indica si el trabajo requiere diseño digital y, si es así, agrega una nota.</p>
  </section>
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.pruebas" data-help-id="captura.trabajo.pruebas" aria-label={`Pruebas del trabajo ${n}`}><Paso num={paso(7)}>Pruebas</Paso>
   {sinPruebas&&!cuantas?<p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.sin-pruebas" data-capture-kind="mensaje">Este material no lleva pruebas.</p>:<>
   <label className="captura-checkbox captura-simple-requiere"><input type="checkbox" data-capture-id="captura.trabajo-simple.requiere-pruebas" data-help-id="captura.pruebas" checked={cuantas>0} disabled={bloqueado||guardadas>0} onChange={e=>cambiarPlan(fijarNumeroPruebasCaptura(plan,e.target.checked?1:0,work.id))}/>Este trabajo requiere pruebas</label>
   {cuantas>0&&<div className="captura-simple-pruebas"><label className="captura-simple-campo"><span>Número de pruebas</span><select data-capture-id="captura.trabajo-simple.numero-pruebas" value={cuantas} disabled={bloqueado} onChange={e=>cambiarPlan(fijarNumeroPruebasCaptura(plan,Number(e.target.value),work.id))}>{Array.from({length:maximo==null?cuantas+1:Math.max(maximo,cuantas)},(_,k)=>k+1).filter(k=>k>=Math.max(1,guardadas)).map(k=><option key={k} value={k}>{k}</option>)}</select></label>
    {plan.filter(activa).map((p,k)=><div key={p.id??p.client_key} className="captura-simple-campo" data-capture-instance={p.id??p.client_key}><span>Prueba {k+1}</span>{p.id?<strong>{p.name??'Prueba'} <small>(guardada)</small></strong>:<>
     <select data-capture-id="captura.trabajo-simple.prueba" aria-label={`Prueba ${k+1} del trabajo ${n}`} value={p.kind==='otro'?'__otra':p.proof_code??''} disabled={bloqueado} onChange={e=>cambiarPlan(elegirPruebaCaptura(plan,p.client_key,e.target.value,pruebasDisponibles))}><option value="">Elige la prueba</option>{pruebasDisponibles.map(d=><option key={d.code} value={d.code}>{d.label}</option>)}{policy?.admite_otro===true&&<option value="__otra">Otra</option>}</select>
     {p.kind==='otro'&&<input data-capture-id="captura.trabajo-simple.prueba-otra" aria-label={`Cuál es la prueba ${k+1}`} value={p.other_text??''} disabled={bloqueado} onChange={e=>cambiarPlan(plan.map(x=>x.client_key===p.client_key?{...x,other_text:e.target.value}:x))}/>}</>}</div>)}
    <small>{maximo==null?'El laboratorio no ha declarado un máximo de pruebas.':`Máximo ${maximo} pruebas.`} Antes del terminado, una prueba puede regresar varias veces.</small></div>}</>}
  </section>
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.envios" data-help-id="captura.trabajo.envios" aria-label={`Lo que envía el dentista/clínica, trabajo ${n}`}><Paso num={paso(8)}>Lo que envía el dentista/clínica</Paso>
   {enviables.length?<><p className="captura-simple-ayuda">Lista para {tipo} ({enviables.length+1} elementos). Si un objeto sirve a varios trabajos, se marca en cada uno; Logística lo regresa una sola vez.</p><div className="captura-simple-envios">{enviables.map(e=><label key={e.code} className="captura-checkbox" data-capture-instance={e.code}><input type="checkbox" data-capture-id="captura.trabajo-simple.envio" checked={marcado(e.code)} disabled={bloqueado} onChange={x=>setForm(f=>marcarEnviadoCaptura(f,work.id,{kind:'catalogo',item_code:e.code},x.target.checked))}/>{e.label}</label>)}
    <label className="captura-checkbox"><input type="checkbox" data-capture-id="captura.trabajo-simple.envio-otro" checked={Boolean(otroMarcado)} disabled={bloqueado} onChange={x=>setForm(f=>marcarEnviadoCaptura(f,work.id,{kind:'otro',other_text:otro},x.target.checked))}/>Otro</label>
    {otroMarcado&&<input data-capture-id="captura.trabajo-simple.envio-otro-texto" aria-label={`Qué otro envía, trabajo ${n}`} value={otroMarcado.other_text??''} disabled={bloqueado} onChange={x=>{setOtro(x.target.value);setForm(f=>marcarEnviadoCaptura(f,work.id,{kind:'otro',other_text:x.target.value},true));}}/>}</div></>
   :<p className="captura-extras-vacio">{work.category?'El laboratorio no ha configurado qué se envía para este tipo.':'La lista sale del tipo del trabajo.'}</p>}
  </section>
  <section className="captura-simple-paso" data-capture-id="captura.trabajo-simple.archivos" data-help-id="captura.trabajo.archivos"><Paso num={paso(9)}>Subir archivo</Paso>
   {ranuraArchivos?<div className="captura-simple-archivos" ref={ranuraArchivos}/>
    :!onArchivosAqui?<p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.archivos-orden" data-capture-kind="mensaje">Los archivos de la orden están en «Archivos y escaneos».</p>
    :guardado?<button type="button" data-capture-id="captura.trabajo-simple.archivos-aqui" onClick={onArchivosAqui}>Subir archivos de este trabajo</button>
    :<p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.archivos-sin-guardar" data-capture-kind="mensaje">Los archivos de este trabajo se suben después de guardar el borrador.</p>}
  </section>
  {esBarra&&<section className={`captura-simple-paso captura-barra-dudas${work.dentist_questions?' con-dudas':''}`} data-capture-id="captura.trabajo-simple.dudas" data-help-id="captura.trabajo.barra-dudas" aria-label={`Dudas sobre la barra del trabajo ${n}`}>
   {work.dentist_questions==null?<button type="button" data-capture-id="captura.trabajo-simple.dudas-abrir" disabled={bloqueado} onClick={()=>setForm(f=>fijarDudasCaptura(f,work.id,''))}>¿Tienes dudas sobre esta barra?</button>
   :<><label className="captura-simple-campo"><span>Dudas del dentista para el laboratorio</span><textarea data-capture-id="captura.trabajo-simple.dudas-texto" aria-label={`Dudas sobre la barra del trabajo ${n}`} rows={3} value={work.dentist_questions} disabled={bloqueado} placeholder="Escribe con tus palabras lo que no tengas claro." onChange={e=>setForm(f=>fijarDudasCaptura(f,work.id,e.target.value))}/></label>
    <small data-capture-id="captura.trabajo-simple.dudas-contador" data-capture-kind="mensaje" className={longitudTexto(work.dentist_questions)>LIMITE_DUDAS_BARRA?'captura-error':''}>{longitudTexto(work.dentist_questions)} / {LIMITE_DUDAS_BARRA} caracteres · el laboratorio las ve al revisar la orden</small>
    {!bloqueado&&<button type="button" data-capture-id="captura.trabajo-simple.dudas-quitar" onClick={()=>setForm(f=>fijarDudasCaptura(f,work.id,null))}>Quitar las dudas</button>}</>}
  </section>}
 </article>;
}
