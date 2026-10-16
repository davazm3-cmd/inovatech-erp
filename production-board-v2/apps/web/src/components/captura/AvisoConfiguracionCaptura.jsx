import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {AMBITOS_AVISO_CAPTURA,textoAvisoConfiguracionCaptura} from '../../../../../shared/captura-textos-configuracion.mjs';

// CA-005 · R-05: al abrir la captura avisa qué ámbitos de configuración faltan (calendario, duplicados, repetición).
// Lee /configuracion/ajustes (solo muestra los ámbitos que la sesión puede leer); si no puede leer, no avisa.
export default function AvisoConfiguracionCaptura({habilitado=false}){
 const[faltan,setFaltan]=useState([]);
 useEffect(()=>{if(!habilitado){setFaltan([]);return;}let activo=true;
  api('/configuracion/ajustes').then(r=>{if(activo)setFaltan(AMBITOS_AVISO_CAPTURA.filter(s=>r.items?.some(i=>i.scope===s&&i.configurado===false)));}).catch(()=>{if(activo)setFaltan([]);});
  return()=>{activo=false;};},[habilitado]);
 if(!faltan.length)return null;
 return <p data-capture-id="captura.aviso-configuracion.mensaje-01" data-help-id="captura.editor" role="status" data-validation-code="V-007">{textoAvisoConfiguracionCaptura(faltan)}</p>;
}
