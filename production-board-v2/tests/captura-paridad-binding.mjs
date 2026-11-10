import {readFileSync} from 'node:fs';
const load=name=>JSON.parse(readFileSync(new URL(`./oraculo/${name}`,import.meta.url),'utf8'));
export const catalogoReferencia=load('vertice/1_laboratorio_y_catalogo.json');
export const casosReferencia=load('vertice/2_casos.json').casos;
export const resultadosReferencia=load('resultados-spec.json');
const money=n=>{if(!Number.isInteger(n)||n<0)throw new Error('Precio fuente no entero: requiere binding explícito');return `${n}.00`;};
export function faltaBindingCaso(c,{allowSegment=false}={}){
 const doctor=catalogoReferencia.doctores.find(d=>d.id===c.doctor),t=c.trabajo;
 if(c.tipo_trabajo!=='fija')return 'Binding clínico específico para '+c.tipo_trabajo;
 if(doctor.segmento&&!allowSegment)return 'Binding de segmento/excepciones y clases nuevas';
 if(t.puentes)return 'Binding puente: papeles, conectores y modalidad, sin deducir estado ausente';
 if(t.servicios_extra)return 'Binding trabajos Servicios y arcadas originales faltantes cuando corresponda';
 if(t.descuentos_por_linea)return 'Binding descuentos con motivo explícito ausente del caso';
 if(!t.dientes?.length||t.dientes.some(d=>!d.tratamientos?.length))return 'Binding clínico original no expresa tratamientos por diente';
 if(t.dientes.some(d=>d.tratamientos.some(tr=>!/^(corona|incrustacion|overlay|carilla|provisional_)/.test(tr.codigo)||tr.codigo.includes('implante'))))return 'Binding tipo/estado clínico: implantes o servicios fuera de Fija';
 return null;
}
// Lee SOLO fuente clínica/precios para entrada; esperado se usa exclusivamente en assertions.
export function entradaCasoSimple(c,{allowSegment=false}={}){
 const missing=faltaBindingCaso(c,{allowSegment});if(missing)throw new Error(`${c.id}: ${missing}`);
 const groups=new Map();
 for(const tooth of c.trabajo.dientes)for(const treatment of tooth.tratamientos){
  const code=treatment.codigo;let work=groups.get(code);
  if(!work){work={id:`${c.id}:${code}`,revision:'1',tipo:'fija',urgente:c.urgente,urgencia_pct:c.urgente?String(c.recargo_urgencia_pct):null,lineas:[],incluidas:[]};groups.set(code,work);}
  const add=(code,clase)=>{const cat=catalogoReferencia.catalogo.find(x=>x.tipo_trabajo==='fija'&&x.codigo===code);if(!cat)throw new Error(`Catálogo original ausente: ${code}`);
   const key=`${clase}:${code}`,line=work.lineas.find(l=>l.id===key);if(line){line.cantidad=String(Number(line.cantidad)+1);return;}
   work.lineas.push({id:key,concepto_id:code,concepto_revision:'1',clase,unidad:'pieza',cantidad:'1',precio_lista:money(cat.precio),precio_especial:null,sin_cargo:false,referencias:{lista_id:'vertice-ejemplo',lista_revision:'1'}});
  };
  add(code,'principal');
  if(tooth.material?.codigo){
   if(code.startsWith('provisional_')){if(tooth.material.codigo==='material_provisional')work.incluidas.push({concepto_id:tooth.material.codigo,concepto_revision:'1',unidad:'incluido',nombre:tooth.material.nombre,work_line_key:`${c.id}:${code}:${tooth.diente}`});else if(!tooth.tratamientos.some(t=>!t.codigo.startsWith('provisional_')))throw new Error('Provisional con material no incluido requiere binding'); /* R45: material común CAS029 pertenece a definitiva; provisional incluye material del concepto. */}
   else add(tooth.material.codigo,'material');
  }
 }
 return {politicas:{precios:{revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}},dentista:{id:c.doctor,descuento_pct:null},segmento:null,trabajos:[...groups.values()]};
}
// C1 (David, 2026-11-09): el esperado es el dinero que da el oráculo con la regla vigente (lista propia del cliente > lista predeterminada, sin segmentos).
// `ref.esperado` conserva el importe de Vértice (con su rebaja de segmento) solo como evidencia histórica.
export function esperadoCaso(c){const ref=resultadosReferencia.casos.find(r=>r.id===c.id);return {subtotal:ref.spec.subtotal,recargo:ref.spec.recargo,total:ref.spec.total};}
export const casosVinculados=casosReferencia.filter(c=>!faltaBindingCaso(c));
