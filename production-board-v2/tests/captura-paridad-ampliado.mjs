import {catalogoReferencia,casosReferencia,entradaCasoSimple,faltaBindingCaso} from './captura-paridad-binding.mjs';
const doctor=c=>catalogoReferencia.doctores.find(d=>d.id===c.doctor);
const segment=c=>doctor(c).segmento?{id:doctor(c).segmento,revision:'1',activo:true,pct:doctor(c).segmento==='Convenio clínicas'?'10':'20',paso:'decena',alcance:doctor(c).segmento==='Convenio clínicas'?['fija/principal','fija/material','implante/principal','implante/material','removible/principal','guardas/principal','ortodoncia/principal','ortodoncia/extra']:['fija/principal','fija/material','implante/principal','implante/material'],excepciones:[]}:null;
const base=c=>({politicas:{precios:{precio_por_segmento:true,revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}},dentista:{id:c.doctor,descuento_pct:null},segmento:segment(c),trabajos:[]});
const priced=(c,type,code,unidad,cantidad,clase='principal')=>{const source=catalogoReferencia.catalogo.find(i=>i.tipo_trabajo===type&&i.codigo===code);if(!source||!Number.isInteger(source.precio))throw new Error(`Precio fuente no resuelto: ${type}/${code}`);return {id:`${clase}:${code}`,concepto_id:code,concepto_revision:'1',clase,unidad,cantidad:String(cantidad),precio_lista:`${source.precio}.00`,precio_especial:null,sin_cargo:false,referencias:{lista_id:'vertice-ejemplo',lista_revision:'1'}};};
const work=(c,id,tipo,lineas)=>({id:`${c.id}:${id}`,revision:'1',tipo,urgente:c.urgente,urgencia_pct:c.urgente?String(c.recargo_urgencia_pct):null,lineas,incluidas:[]});
export function faltaBindingAmpliado(c){
 if(!faltaBindingCaso(c,{allowSegment:true}))return null;
 const t=c.trabajo;
 if(t.descuentos_por_linea)return 'Motivo de descuento no presente en fuente';
 if(t.servicios_extra)return 'Separación Servicios/arcadas requiere binding dedicado';
 if(c.tipo_trabajo==='fija'&&t.puentes?.length&&(!t.dientes?.length||t.dientes.every(d=>d.ausente===true)))return null;
 if(c.tipo_trabajo==='ortodoncia'&&t.aparatos?.length)return null;
 if(c.tipo_trabajo==='oclusal'&&t.arcada&&t.material_base?.codigo)return null;
 if(c.tipo_trabajo==='removible'&&t.arcada&&t.material_base?.codigo&&!t.ganchos?.length&&!(t.arcada==='ambas'&&!t.material_base_inferior))return null;
 return faltaBindingCaso(c);
}
export function entradaCasoAmpliado(c){
 const missing=faltaBindingAmpliado(c);if(missing)throw new Error(`${c.id}: ${missing}`);
 if(!faltaBindingCaso(c,{allowSegment:true})){const i=entradaCasoSimple(c,{allowSegment:true});i.segmento=segment(c);return i;}
 const i=base(c),t=c.trabajo;
 if(c.tipo_trabajo==='fija'){
  for(const [index,bridge]of t.puentes.entries()){
   const w=work(c,`puente${index}`,'fija',[priced(c,'fija','puente','unidad_puente',bridge.dientes.length)]);
   if(bridge.material.codigo==='material_provisional')w.incluidas.push({concepto_id:'material_provisional',concepto_revision:'1',unidad:'incluido',nombre:bridge.material.nombre,work_line_key:`${c.id}:puente:${index}`});
   else w.lineas.push(priced(c,'fija',bridge.material.codigo,'pieza',bridge.dientes.length,'material'));i.trabajos.push(w);
  }
 }else if(c.tipo_trabajo==='ortodoncia'){
  for(const [index,apparatus]of t.aparatos.entries())i.trabajos.push(work(c,`aparato${index}`,'ortodoncia',[priced(c,'ortodoncia',apparatus.codigo,'aparato',apparatus.cantidad)]));
 }else{
  const sources=t.arcada==='ambas'?[t.material_base,t.material_base_inferior]:[t.material_base];
  for(const [index,source]of sources.entries()){const w=work(c,`arcada${index}`,c.tipo_trabajo==='oclusal'?'guardas':'removible',[priced(c,c.tipo_trabajo,source.codigo,c.tipo_trabajo==='oclusal'?'arcada':'protesis',1)]);if(t.conector_mayor?.codigo){const connector=catalogoReferencia.catalogo.find(x=>x.tipo_trabajo==='removible'&&x.codigo===t.conector_mayor.codigo);if(connector?.precio===0)w.incluidas.push({concepto_id:connector.codigo,concepto_revision:'1',unidad:'incluido',nombre:connector.nombre,work_line_key:`${c.id}:arcada:${index}:conector`});else w.lineas.push(priced(c,'removible',t.conector_mayor.codigo,'cantidad',1,'extra'));}i.trabajos.push(w);}
 }
 return i;
}
export const casosAmpliados=casosReferencia.filter(c=>!faltaBindingAmpliado(c)&&faltaBindingCaso(c));
