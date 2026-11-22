import {avisosDeclaracionesRemovible}from '../../../../shared/captura-declaraciones.mjs';
import {deducirRemovible,arcadaFDI,fdiValido,ordenBoca}from'../../../../shared/captura-odontograma.mjs';
const computed=['cell_extension','cell_from_pieces','deduced_arch','deduced_extension','deduced_pieces'];
const clear=line=>{for(const field of computed)line[field]=null;};
const key=(id,version)=>`${id}/${version}`;
// Pure, no prices, material defaults, gancho inclusion, mutation of caller or inference from names.
export function deducirCapturaRemovible(captura,catalogo,{avisoUnilateral=false,conectores=null}={}){
 const normalized=structuredClone(captura),errors=[],warnings=[],suggestions=[];
 for(const[wi,work]of normalized.works.entries()){
  const main=catalogo.get(key(work.catalog_item_id,work.catalog_item_version));
  for(const line of work.lines)clear(line);
  if(main?.category!=='removible')continue;
  const replacing=new Set(),clasps=new Set();
  for(const line of work.lines){const meta=catalogo.get(key(line.catalog_item_id,line.catalog_item_version));if(meta?.category!=='removible')continue;
   for(const tooth of line.teeth){if(!fdiValido(tooth.tooth))continue;if(tooth.role==='diente_repuesto')replacing.add(tooth.tooth);if(tooth.role==='pilar_removible')clasps.add(tooth.tooth);}
  }
  const arches=new Set([...replacing,...clasps].map(arcadaFDI));
  if(arches.size>1){errors.push({codigo:'DIENTE_DE_OTRA_ARCADA',mensaje:'Marcó dientes de las dos arcadas en una sola prótesis. ¿Son dos prótesis? Usa «Ambas» para separarlas.',trabajo:wi+1});continue;}
  const bilateral=work.lines.find(l=>l.line_no===1)?.bilateral_design===true;
  const geometry=deducirRemovible([...replacing],[...clasps],bilateral);
  const extension=geometry.arch?geometry.extension:null;
  for(const line of work.lines){const meta=catalogo.get(key(line.catalog_item_id,line.catalog_item_version));if(meta?.category!=='removible')continue;
   line.deduced_arch=geometry.arch;line.deduced_extension=extension;line.deduced_pieces=['total','sobredentadura'].includes(meta.removable_clinical_mode)?null:geometry.pieces;
   // Declared anatomical arch remains a clinical choice. Missing arch can be filled from observed FDI.
   if(line.arch==null&&geometry.arch&&!['total','sobredentadura'].includes(meta.removable_clinical_mode))line.arch=geometry.arch;
   if(meta.charge_unit!=='celda')continue;
   if(!geometry.pieces){warnings.push({id:'V-153',mensaje:'Esta parcial no tiene dientes marcados para reponer: no se puede deducir su tamaño ni su precio.',trabajo:wi+1,linea:line.line_no});continue;}
   const cellExtension=meta.separates_extension===true?extension:meta.separates_extension===false?'sin_separar':null;
   const matches=(meta.cells??[]).filter(cell=>cell.extension===cellExtension&&geometry.pieces>=cell.from_pieces&&(cell.to_pieces==null||geometry.pieces<=cell.to_pieces));
   if(matches.length>1){errors.push({codigo:'CONFIGURACION_PENDIENTE',mensaje:'La tabla de la variante contiene rangos superpuestos; revisa su configuración.',trabajo:wi+1,linea:line.line_no});continue;}
   const cell=matches[0];
   if(cell){line.cell_extension=cell.extension;line.cell_from_pieces=cell.from_pieces;}
   // An inactive real row still gets selected; quotation owns PRECIOS_PENDIENTES. Never make a fake FK row or price0.
   if(!cell?.active)warnings.push({id:'V-155',mensaje:'La celda deducida no existe o está inactiva. La prótesis queda sin precio hasta configurar esa celda.',trabajo:wi+1,linea:line.line_no,
    deduccion:{concepto:meta.display_name??null,desde:cell?.from_pieces??null,hasta:cell?.to_pieces??null,arcada:geometry.arch,extension:cellExtension,piezas:geometry.pieces,dientes:ordenBoca([...replacing]),ganchos:ordenBoca([...clasps])}});
  }
  // V-162 (R-79): solo si el laboratorio activó el aviso clínico; sin valor de fábrica. No aplica a total ni sobredentadura.
  if(avisoUnilateral===true&&geometry.arch&&geometry.extension==='unilateral'&&!['total','sobredentadura'].includes(main.removable_clinical_mode))warnings.push({id:'V-162',mensaje:'Prótesis unilateral: hay riesgo de que el paciente la trague o la aspire. Considera el diseño bilateral.',trabajo:wi+1});
  // Conector mayor (decisión 10 de David, 2026-10-21; R-79): lo da de alta el laboratorio y cada uno declara su arcada.
  // `conectores` es un Map id → {arch,name}; ausente, no se valida nada (los datos no se inventan).
  if(conectores)for(const line of work.lines){if(line.major_connector_id==null)continue;
   const conector=conectores.get(line.major_connector_id);
   if(!conector){errors.push({codigo:'CONECTOR_INEXISTENTE',mensaje:'El conector mayor elegido no existe en el catálogo del laboratorio.',trabajo:wi+1,linea:line.line_no});continue;}
   if(geometry.arch&&geometry.extension==='unilateral')warnings.push({id:'V-160',mensaje:'La prótesis lleva conector mayor y resultó unilateral. ¿Quieres marcar «diseño bilateral»?',trabajo:wi+1,linea:line.line_no});
   const arcadaProtesis=geometry.arch??(['superior','inferior'].includes(line.arch)?line.arch:null);
   if(arcadaProtesis&&conector.arch!==arcadaProtesis)warnings.push({id:'V-358',mensaje:`El conector «${conector.name}» es de la arcada ${conector.arch} y esta prótesis es ${arcadaProtesis}. Revisa.`,trabajo:wi+1,linea:line.line_no});
  }
  for(const n of replacing){if(n%10===8)warnings.push({id:'V-159',mensaje:`El tercer molar ${n} cuenta como pieza para el tamaño de la prótesis.`,trabajo:wi+1});if(clasps.has(n))warnings.push({id:'V-161',mensaje:`El diente ${n} está marcado para reponer y también lleva gancho. Revisa.`,trabajo:wi+1});}
  const quadrants=geometry.arch==='superior'?[1,2]:geometry.arch==='inferior'?[3,4]:[];
  // Adult positions1..7 or corresponding temporal positions when present are not assumed interchangeable.
  const allPermanent=quadrants.length>0&&quadrants.every(q=>Array.from({length:7},(_,i)=>q*10+i+1).every(n=>replacing.has(n)));
  if(allPermanent&&![...clasps].some(n=>n%10===8))suggestions.push({id:'V-158',mensaje:`Marcó para reponer las posiciones 1 a 7 de ambos lados de la arcada ${geometry.arch==='superior'?'superior':'inferior'}. ¿Es una prótesis total?`,trabajo:wi+1});
 }
 warnings.push(...avisosDeclaracionesRemovible(normalized,catalogo));
 return {captura:normalized,errors,warnings,suggestions};
}
// Ajuste captura.removible.mostrar_aviso_unilateral: solo true activa el aviso; ausente o false, no avisa.
export async function leerAvisoUnilateral(c,config){
 const row=(await c.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope='captura.removible'",[config.labId])).rows[0];
 return row?.payload?.mostrar_aviso_unilateral===true;
}
export async function normalizarDeduccionesCaptura(c,config,captura,catalogo,{avisoUnilateral}={}){
 // Conectores mayores elegidos en las líneas: se leen del catálogo del laboratorio (nunca del navegador).
 const ids=[...new Set(captura.works.flatMap(w=>w.lines).map(l=>l.major_connector_id).filter(id=>typeof id==='string'))];
 const conectores=new Map(ids.length?(await c.query('SELECT id,arch,name FROM removable_major_connectors WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,ids])).rows.map(r=>[r.id,{arch:r.arch,name:r.name}]):[]);
 const keys=[...catalogo].filter(([,meta])=>meta.category==='removible'&&meta.charge_unit==='celda').map(([id])=>id);
 if(keys.length){const rows=(await c.query(`SELECT item_id,version::text,extension,from_pieces,to_pieces,active FROM removable_size_cells WHERE laboratory_id=$1 AND(item_id::text||'/'||version::text)=ANY($2::text[])ORDER BY item_id,version,extension,from_pieces`,[config.labId,keys])).rows;
  for(const k of keys)catalogo.get(k).cells=rows.filter(row=>key(row.item_id,row.version)===k);
 }
 return deducirCapturaRemovible(captura,catalogo,{avisoUnilateral:avisoUnilateral===true,conectores});
}
