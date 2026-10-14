import {arcadaFDI} from '../../../../../shared/captura-odontograma.mjs';

export function admiteAtajoAmbasArcadas(work, concept){
 const meta=concept?.definition??concept;
 return work?.category==='guardas'&&!work.work_id&&work.catalog_item_id===concept?.id&&meta?.concept_class==='principal'&&meta?.charge_unit==='arcada'&&meta?.double_arch!==true&&meta?.allowed_arches?.includes('superior')&&meta.allowed_arches.includes('inferior')&&work.lines?.length===1&&work.lines[0].line_no===1;
}

// La segunda guarda obtiene identidad propia. Los dientes y conectores se reparten por arcada.
export function expandirAmbasArcadasGuardas(form,workId,concept,{uuid=()=>crypto.randomUUID()}={}){
 const position=form.works.findIndex(work=>work.id===workId);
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
