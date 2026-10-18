import {arcadaFDI} from '../../../../../shared/captura-odontograma.mjs';

// R-71: la prótesis removible es de una sola arcada; «Ambas» agrega la segunda, sin datos heredados.
export const ROTULO_AMBAS_PROTESIS='Ambas arcadas: crear dos prótesis';
export const AVISO_AMBAS_PROTESIS='Ambas arcadas son dos prótesis, una superior y una inferior. Cada una lleva su propio tipo y variante, y se cobra.';

export function admiteAtajoAmbasProtesis(work, concept){
 const meta=concept?.definition??concept;
 return work?.category==='removible'&&!work.work_id&&work.catalog_item_id===concept?.id&&meta?.concept_class==='principal'&&work.lines?.some(line=>line.line_no===1);
}

// Dientes de la arcada contraria que la primera prótesis dejaría de tener al separar.
export function dientesAjenosAtajoAmbasProtesis(work){
 return (work?.lines??[]).flatMap(line=>(line.teeth??[]).filter(tooth=>arcadaFDI(tooth.tooth)==='inferior').map(tooth=>tooth.tooth));
}

export function admiteAtajoAmbasArcadas(work, concept){
 const meta=concept?.definition??concept;
 return work?.category==='guardas'&&!work.work_id&&work.catalog_item_id===concept?.id&&meta?.concept_class==='principal'&&meta?.charge_unit==='arcada'&&meta?.double_arch!==true&&meta?.allowed_arches?.includes('superior')&&meta.allowed_arches.includes('inferior')&&work.lines?.length===1&&work.lines[0].line_no===1;
}

// La segunda guarda obtiene identidad propia. Los dientes y conectores se reparten por arcada.
export function expandirAmbasArcadasGuardas(form,workId,concept,{uuid=()=>crypto.randomUUID()}={}){
 const position=form.works.findIndex(work=>work.id===workId);
 if(position>=0&&admiteAtajoAmbasProtesis(form.works[position],concept))return expandirAmbasProtesis(form,position,uuid);
 if(position<0||!admiteAtajoAmbasArcadas(form.works[position],concept))return form;
 const next=structuredClone(form),first=next.works[position],second=structuredClone(first),main=first.lines[0];
 const project=(line,arch)=>{
  const teeth=(line.teeth??[]).filter(tooth=>arcadaFDI(tooth.tooth)===arch),numbers=new Set(teeth.map(tooth=>tooth.tooth));
  return {...line,line_key:uuid(),arch,teeth,connectors:(line.connectors??[]).filter(link=>numbers.has(link.tooth_a)&&numbers.has(link.tooth_b))};
 };
 first.lines[0]=project(main,'superior');
 second.id=uuid();delete second.work_id;second.revision='1';second.lines=[project(main,'inferior')];
 next.works.splice(position+1,0,second);
 return next;
}

// La primera prótesis queda superior con sus datos y solo con sus dientes; la segunda nace vacía (sin tipo, variante, conector ni extras)
// para que el servidor pida sus datos (V-151) y nunca se copie la base superior a la inferior.
function expandirAmbasProtesis(form,position,uuid){
 const next=structuredClone(form),first=next.works[position];
 const arribaSolo=line=>{const teeth=(line.teeth??[]).filter(tooth=>arcadaFDI(tooth.tooth)!=='inferior'),numbers=new Set(teeth.map(tooth=>tooth.tooth));
  return {...line,teeth,connectors:(line.connectors??[]).filter(link=>numbers.has(link.tooth_a)&&numbers.has(link.tooth_b))};};
 first.lines=first.lines.map(arribaSolo);
 const principal=first.lines.find(line=>line.line_no===1);principal.arch='superior';
 const second={...structuredClone(first),id:uuid(),revision:'1',catalog_item_id:'',catalog_item_version:'',description:'',instructions:'',planned_proofs:[],plan_edited:false,lines:[]};
 delete second.work_id;delete second.details;
 next.works.splice(position+1,0,second);
 return next;
}
