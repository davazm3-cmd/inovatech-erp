import {useEffect,useRef,useState}from 'react';
import {api}from '@/lib/api';
import {firmaPrecioMontos,crearUltimaPeticion}from './montos-vigentes.mjs';
// David, 2026-12-07: «desde que se crea la orden aparezca el monto de cada rubro». Solo laboratorio con acceso económico. Los importes
// salen siempre del servidor, con un retraso al teclear; la pantalla no calcula dinero. Pedido sin guardar: vista previa del cuerpo
// del borrador (el servidor lo cotiza y lo deshace). Orden guardada: vista previa de la orden guardada.
const RETRASO_MONTOS_MS=700;
export default function useMontosLaboratorio({enabled,contextId,saved=null,body=null,valid=true,refreshToken=null,enviarComando}){
 const [resultado,setResultado]=useState({montos:null,clave:null}),[cargando,setLoading]=useState(false),[error,setError]=useState('');
 const orderId=saved?.order_id??null,firma=!orderId&&enabled&&valid&&body?firmaPrecioMontos(body):'',peticiones=useRef(null);
 if(!peticiones.current)peticiones.current=crearUltimaPeticion();
 // Clave de lo que se calculó: con otra clave las cifras guardadas son de otro estado de la orden y no se dan por vigentes, ni siquiera en el cuadro entre el clic y el efecto.
 const clave=orderId?`orden:${refreshToken??''}`:`borrador:${firma}`;
 useEffect(()=>{
  const generation=peticiones.current,n=generation.nueva();
  if(!enabled||!contextId||(!orderId&&(!valid||!body))){setResultado({montos:null,clave:null});setError('');setLoading(false);return undefined;}
  setLoading(true);
  const timer=setTimeout(async()=>{
   try{
    const result=orderId?(await api(`/captura/ordenes/${encodeURIComponent(orderId)}/cotizacion/preview`,{headers:{'X-Order-Context':contextId}}))?.montos??null
     :(await enviarComando('/captura/ordenes/montos-previos',body,{headers:{'X-Order-Context':contextId}}))?.montos??null;
    if(generation.vigente(n)){setResultado({montos:result,clave});setError('');}
   }catch(e){if(generation.vigente(n)){setResultado({montos:null,clave:null});setError(e?.message||'No se pudo calcular el monto.');}}
   finally{if(generation.vigente(n))setLoading(false);}
  },RETRASO_MONTOS_MS);
  return()=>{clearTimeout(timer);generation.invalidar();};
  // body entra por su firma: el objeto cambia en cada render aunque el contenido sea el mismo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[enabled,contextId,orderId,valid,firma,refreshToken]);
 // Con una petición en curso las cifras que quedan son de la anterior: la pantalla las atenúa y no las da por vigentes.
 const {montos}=resultado,desactualizado=enabled&&montos!==null&&resultado.clave!==clave,loading=cargando||desactualizado;
 return {montos,loading,error,desactualizado};
}
