import {useEffect,useRef,useState}from 'react';
import {api}from '@/lib/api';
import {firmaVistaPortal}from './portal-cotizacion-ui.mjs';
// David, 2026-12-07: «desde que se crea la orden aparezca el monto de cada rubro». Solo laboratorio con acceso económico. Los importes
// salen siempre del servidor, con un retraso al teclear; la pantalla no calcula dinero. Pedido sin guardar: vista previa del cuerpo
// del borrador (el servidor lo cotiza y lo deshace). Orden guardada: vista previa de la orden guardada.
const RETRASO_MONTOS_MS=700;
export default function useMontosLaboratorio({enabled,contextId,saved=null,body=null,valid=true,refreshToken=null,enviarComando}){
 const [montos,setMontos]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const orderId=saved?.order_id??null,firma=!orderId&&enabled&&valid&&body?firmaVistaPortal(body):'',generation=useRef(0);
 useEffect(()=>{
  const n=++generation.current;
  if(!enabled||!contextId||(!orderId&&(!valid||!body))){setMontos(null);setError('');setLoading(false);return undefined;}
  setLoading(true);
  const timer=setTimeout(async()=>{
   try{
    const result=orderId?(await api(`/captura/ordenes/${encodeURIComponent(orderId)}/cotizacion/preview`,{headers:{'X-Order-Context':contextId}}))?.montos??null
     :(await enviarComando('/captura/ordenes/montos-previos',body,{headers:{'X-Order-Context':contextId}}))?.montos??null;
    if(n===generation.current){setMontos(result);setError('');}
   }catch(e){if(n===generation.current){setMontos(null);setError(e?.message||'No se pudo calcular el monto.');}}
   finally{if(n===generation.current)setLoading(false);}
  },RETRASO_MONTOS_MS);
  return()=>clearTimeout(timer);
  // body entra por su firma: el objeto cambia en cada render aunque el contenido sea el mismo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[enabled,contextId,orderId,valid,firma,refreshToken]);
 return {montos,loading,error};
}
