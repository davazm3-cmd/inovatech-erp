import {catalogoReferencia,casosReferencia,faltaBindingCaso} from './captura-paridad-binding.mjs';
import {faltaBindingAmpliado} from './captura-paridad-ampliado.mjs';
const money=n=>{if(typeof n!=='number'||!Number.isFinite(n))throw new Error('Precio fuente inválido');return n.toFixed(2);};
export function entradaFinancieraFuente(c){
 const d=catalogoReferencia.doctores.find(d=>d.id===c.doctor),seg=d.segmento;
 const input={politicas:{precios:{precio_por_segmento:true,revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}},dentista:{id:d.id,descuento_pct:null},segmento:seg?{id:seg,revision:'1',activo:true,pct:seg==='Convenio clínicas'?'10':'20',paso:'decena',alcance:seg==='Convenio clínicas'?['fija/principal','fija/material','implante/principal','implante/material','removible/principal','guardas/principal','ortodoncia/principal','ortodoncia/extra']:['fija/principal','fija/material','implante/principal','implante/material'],excepciones:[]}:null,trabajos:[]};
 const groups=new Map();
 const add=(group,type,code,clase,unidad,quantity)=>{
  const source=catalogoReferencia.catalogo.find(x=>x.codigo===code);if(!source)throw new Error('Código fuente ausente: '+code);
  let w=groups.get(group);if(!w){w={id:`${c.id}:${group}`,revision:'1',tipo:type,urgente:c.urgente,urgencia_pct:c.urgente?String(c.recargo_urgencia_pct):null,lineas:[],incluidas:[]};groups.set(group,w);input.trabajos.push(w);}
  if(source.precio===0){w.incluidas.push({concepto_id:code,concepto_revision:'1',unidad:'incluido',nombre:source.nombre,work_line_key:`${c.id}:${group}:${code}`});return;}
  const id=`${clase}:${code}`,previous=w.lineas.find(l=>l.id===id);if(previous){previous.cantidad=String(Number(previous.cantidad)+quantity);return;}
  w.lineas.push({id,concepto_id:code,concepto_revision:'1',clase,unidad,cantidad:String(quantity),precio_lista:money(source.precio),precio_especial:null,sin_cargo:false,referencias:{lista_id:'vertice-ejemplo',lista_revision:'1'}});
 };
 const t=c.trabajo;
 for(const tooth of t.dientes??[])for(const tr of tooth.tratamientos??[]){
  // Preserve source classification for financial parity; this does not certify clinical compatibility.
  const type=tr.codigo.includes('implante')?'implante':catalogoReferencia.catalogo.find(x=>x.codigo===tr.codigo)?.tipo_trabajo??'fija',group=`${type}:${tr.codigo}`;
  add(group,type,tr.codigo,'principal','pieza',1);
  if(tooth.material?.codigo&&!tr.codigo.startsWith('provisional_'))add(group,type,tooth.material.codigo,'material','pieza',1);
 }
 for(const [index,bridge]of(t.puentes??[]).entries()){const group='puente'+index;add(group,'fija','puente','principal','unidad_puente',bridge.dientes.length);add(group,'fija',bridge.material.codigo,'material','pieza',bridge.dientes.length);}
 if(t.material_base){const sources=t.arcada==='ambas'?[t.material_base,t.material_base_inferior]:[t.material_base];for(const [index,source]of sources.entries()){if(!source)throw new Error('Variante inferior ausente de fuente');const type=c.tipo_trabajo==='oclusal'?'guardas':'removible',group='arcada'+index;add(group,type,source.codigo,'principal',type==='guardas'?'arcada':'protesis',1);if(t.conector_mayor)add(group,type,t.conector_mayor.codigo,'extra','cantidad',1);}}
 for(const [index,apparatus]of(t.aparatos??[]).entries())add('aparato'+index,'ortodoncia',apparatus.codigo,'principal','aparato',apparatus.cantidad);
 for(const hook of t.ganchos??[])add('arcada0','removible',hook.gancho.codigo,'extra','gancho',1);
 for(const [index,extra]of(t.servicios_extra??[]).entries())add('servicio'+index,'servicios',extra.codigo,'principal',/por arcada/.test(extra.nombre)?'arcada':'cantidad',extra.cantidad);
 for(const discount of t.descuentos_por_linea??[]){const lines=input.trabajos.flatMap(w=>w.lineas).filter(l=>l.concepto_id===discount.concepto.codigo);if(lines.length!==1)throw new Error('Descuento fuente requiere asignación explícita por línea');lines[0].descuento={...(discount.porcentaje!=null?{pct:String(discount.porcentaje)}:{monto:money(discount.monto)}),motivo:'SINTÉTICO solo financiero: el caso original no trae motivo'};}
 return input;
}
export const casosFinancierosRestantes=casosReferencia.filter(c=>faltaBindingCaso(c)&&faltaBindingAmpliado(c));
