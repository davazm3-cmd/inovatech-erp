export const CAPTURA_CATALOGOS_UI=Object.freeze({elementos_enviados:'Lo que envía la clínica',pruebas:'Pruebas',canales_contacto:'Canales de contacto',motivos_repeticion:'Motivos de repetición',motivos_cancelacion:'Motivos de cancelación',motivos_correccion_estado:'Motivos de corrección de estado',implante_sistemas:'Sistemas de implante',implante_conexiones:'Conexiones de implante',guarda_esquemas:'Esquemas oclusales de guarda',guarda_bordes:'Bordes de guarda',guarda_ganchos:'Ganchos de guarda',guarda_niveles:'Niveles de protección de guarda',ortodoncia_subgrupos:'Subgrupos de aparatos de ortodoncia'});
// R-60/CA-060: nombres y orden de los seis tipos según la SPEC.
export const TIPOS_CATALOGO_CAPTURA={fija:'Fija',implante:'Implantes',removible:'Removible',guardas:'Guarda',ortodoncia:'Ortodoncia',servicios:'Servicios'};
export function erroresAtributosCatalogoCaptura(key,value){
 const errors=[];
 if(['elementos_enviados','pruebas'].includes(key)&&!value.tipos_trabajo?.length)errors.push('Seleccione al menos un tipo de trabajo.');
 if(key==='elementos_enviados'&&(value.avisar_si_falta_en??[]).some(t=>!value.tipos_trabajo?.includes(t)))errors.push('Solo se avisa para tipos en los que el elemento se ofrece.');
 if(key==='motivos_repeticion'&&!['laboratorio','clinica','paciente'].includes(value.causa))errors.push('Seleccione quién causa la repetición.');
 if(key==='motivos_cancelacion'&&typeof value.exige_orden_relacionada!=='boolean')errors.push('Elija si el motivo exige una orden relacionada.');
 if(key==='implante_conexiones'&&!value.sistema)errors.push('Seleccione el sistema de implante.');
 return errors;
}
export function cuerpoAtributosCatalogoCaptura(key,value){
 if(key==='elementos_enviados')return {tipos_trabajo:[...(value.tipos_trabajo??[])],avisar_si_falta_en:[...(value.avisar_si_falta_en??[])]};
 if(key==='pruebas')return {tipos_trabajo:[...(value.tipos_trabajo??[])]};
 if(key==='motivos_repeticion')return {causa:value.causa};if(key==='motivos_cancelacion')return {exige_orden_relacionada:value.exige_orden_relacionada};if(key==='implante_conexiones')return {sistema:value.sistema};return {};
}
export function AtributosCatalogoCaptura({clave,value={},onChange,systems=[],disabled=false}){
 const listChange=(field,code,checked)=>{const prior=value[field]??[],next=checked?[...prior.filter(x=>x!==code),code]:prior.filter(x=>x!==code);onChange({...value,[field]:next});};
 return <fieldset disabled={disabled}>
 {['elementos_enviados','pruebas'].includes(clave)&&<div><strong>Tipos de trabajo donde se ofrece</strong>{Object.entries(TIPOS_CATALOGO_CAPTURA).map(([code,label])=><label key={code}><input type="checkbox" checked={value.tipos_trabajo?.includes(code)??false} onChange={e=>listChange('tipos_trabajo',code,e.target.checked)}/>{label}</label>)}</div>}
 {clave==='elementos_enviados'&&<div><strong>Avisar si falta en</strong><p>El aviso no bloquea; vacío significa que no se avisa.</p>{Object.entries(TIPOS_CATALOGO_CAPTURA).map(([code,label])=><label key={code}><input type="checkbox" disabled={!value.tipos_trabajo?.includes(code)&&!value.avisar_si_falta_en?.includes(code)} checked={value.avisar_si_falta_en?.includes(code)??false} onChange={e=>listChange('avisar_si_falta_en',code,e.target.checked)}/>{label}</label>)}</div>}
 {clave==='motivos_repeticion'&&<label>Causa de la repetición<select value={value.causa??''} onChange={e=>onChange({...value,causa:e.target.value||undefined})}><option value="">Seleccione causa</option><option value="laboratorio">Laboratorio</option><option value="clinica">Clínica</option><option value="paciente">Paciente</option></select></label>}
 {clave==='motivos_cancelacion'&&<label>¿Exige una orden relacionada?<select value={typeof value.exige_orden_relacionada==='boolean'?(value.exige_orden_relacionada?'si':'no'):''} onChange={e=>onChange({...value,exige_orden_relacionada:e.target.value===''?undefined:e.target.value==='si'})}><option value="">Seleccione regla</option><option value="si">Sí</option><option value="no">No</option></select></label>}
 {clave==='implante_conexiones'&&<label>Sistema de implante<select value={value.sistema??''} onChange={e=>onChange({...value,sistema:e.target.value||undefined})}><option value="">Seleccione sistema</option>{systems.map(s=><option key={s.code} value={s.code} disabled={!s.active&&s.code!==value.sistema}>{s.label}{s.active?'':' (inactivo)'}</option>)}</select></label>}
 {erroresAtributosCatalogoCaptura(clave,value).map(e=><p role="alert" key={e}>{e}</p>)}
 </fieldset>;
}
