// R183 indicators supplement the state; they never perform or replace a transition.
export function indicadoresOrdenCaptura({works=[],proofSent=false,openChange=false,archived=false}={}){
 const live=[...new Map(works.filter(w=>!w.retired_at).map(w=>[w.work_id,w])).values()],delivered=live.filter(w=>w.unit_status==='entregada').length;
 const result=[];
 if(delivered>0&&delivered<live.length)result.push({code:'entrega_parcial',label:`Entregada en parte, ${delivered} de ${live.length}`});
 if(proofSent===true)result.push({code:'prueba_enviada',label:'Prueba enviada al dentista'});
 if(live.some(w=>w.urgent===true))result.push({code:'urgente',label:'Urgente'});
 if(openChange===true)result.push({code:'solicitud_abierta',label:'Solicitud de cambio abierta'});
 if(archived===true)result.push({code:'archivada',label:'Archivada en mi vista'});
 return result;
}
