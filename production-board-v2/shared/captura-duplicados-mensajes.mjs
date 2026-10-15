const tipos={fija:'fija',removible:'removible',implante:'implantología',ortodoncia:'ortodoncia',guardas:'guardas',servicios:'servicios'};
const estados={presupuesto:'presupuesto',borrador:'borrador',en_revision:'en revisión del laboratorio',requiere_correccion:'devuelta',revisada_conforme:'aceptada','en-revision':'en revisión del laboratorio',aprobada:'aceptada',entregada:'entregada',terminada:'terminada','en-proceso':'en producción'};
export function mensajeDuplicadoCaptura({side,visible=[],window}){
 const units={horas:'horas',dias_calendario:'días calendario',dias_habiles:'días hábiles'},span=`${window.valor} ${units[window.unidad]}`,v=visible[0];
 if(!v)return `No se puede enviar: el laboratorio ya tiene un pedido igual para este paciente en ${span}. Comuníquese con el laboratorio.`;
 const works=v.works??[],teeth=[...new Set(works.flatMap(w=>w.teeth??[]))],concepts=[...new Set(works.flatMap(w=>w.concept_labels??[]))],arches=[...new Set(works.flatMap(w=>w.arches??[]))];
 const what=[teeth.length?`dientes ${teeth.join(', ')}`:null,concepts.length?`conceptos ${concepts.join(', ')}`:null,arches.length?`arcada ${arches.join(', ')}`:null].filter(Boolean).join('; ');
 const date=v.date_label??v.date,folio=v.folio??'sin folio';
 if(side==='laboratorio')return `No se puede guardar: ya existe la orden ${folio} del ${date}, ${estados[v.state]??v.state}, capturada por ${v.captured_by_name??'sin registro'} (${v.channel??'sin registro'}), con el mismo dentista, paciente, tipo de trabajo y ${what}. El laboratorio no admite dos órdenes iguales en ${span}.`;
 return `No se puede enviar: ya tiene el pedido ${folio} del ${date} para ${v.patient_reference}, con el mismo tipo de trabajo y ${what}. Si es otro trabajo, revise los dientes o los conceptos; si es una repetición, pídala al laboratorio.`;
}
export function etiquetasTiposDuplicados(works){return [...new Set(works.map(w=>tipos[w.category]).filter(Boolean))];}
