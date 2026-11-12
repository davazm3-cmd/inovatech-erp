import {useCallback,useEffect,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {useCan} from '@/lib/session';
import {useContextosCaptura} from '@/lib/contextosCaptura';
import {AvisoDatosLaboratorio} from '@/components/shared/AvisoDatosLaboratorio';

// 10 % por pago anticipado (C2, decisiones de David del 2026-11-10): muestra el descuento que aplica o el motivo de que no
// aplique; Recepción registra el anticipo ligado a la orden y Caja lo valida después (Finanzas › Anticipos). El servidor vuelve a
// comprobar todo al registrar: el cliente no debe nada, la cotización es la vigente y el monto cubre la orden completa.
const ESTADO={por_validar:'Registrado · Caja lo valida',validado:'Validado por Caja',rechazado:'Rechazado por Caja'};
const hoyLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
export default function AnticipoCotizacion({order,onRegistered,disabled=false}){
 const puedeVer=useCan('ordenes.economia','finanzas.leer','ordenes.gestionar','logistica.caja','finanzas.cobranza');
 const puedeRegistrar=useCan('ordenes.gestionar','finanzas.cobranza');
 const {contextoPago}=useContextosCaptura(),{enviarComando}=useCommand();
 const orderId=order?.order_id,customerId=order?.customer_id,contextoId=contextoPago(customerId);
 const [estado,setEstado]=useState(null),[error,setError]=useState(''),[abierto,setAbierto]=useState(false),[busy,setBusy]=useState(false);
 const [metodo,setMetodo]=useState('transferencia'),[referencia,setReferencia]=useState(''),[fecha,setFecha]=useState(hoyLocal());
 const load=useCallback(async()=>{if(!orderId||!puedeVer)return;setEstado(await api(`/captura/ordenes/${orderId}/pago-anticipado`));},[orderId,puedeVer]);
 useEffect(()=>{setEstado(null);setError('');load().catch(e=>setError(describeError(e)));},[load,order?.admin_revision]);
 if(!puedeVer)return null;
 const registrar=async()=>{
  if(busy)return;setBusy(true);setError('');
  try{await enviarComando(`/captura/ordenes/${orderId}/anticipo`,{context_id:contextoId,quote_revision:estado.quote_revision,amount:estado.total,method:metodo,
   reference:referencia.trim()||null,received_on:fecha});setAbierto(false);await load();onRegistered?.();}
  catch(e){setError(describeError(e));await load().catch(()=>{});}
  finally{setBusy(false);}
 };
 const a=estado?.anticipo;
 return <section data-capture-id="captura.anticipo.panel" data-help-id="captura.cotizacion" data-testid="anticipo-cotizacion" aria-label="Pago anticipado">
  <h4 data-capture-id="captura.anticipo.h4-01" data-help-id="captura.cotizacion">Pago anticipado</h4>
  {estado&&!estado.pct&&<AvisoDatosLaboratorio testId="aviso-datos-pago-anticipado" mientras="ninguna orden recibe el descuento por pago anticipado.">
   El porcentaje del pago anticipado lo da el laboratorio (Configuración › Precios › Pago anticipado).</AvisoDatosLaboratorio>}
  {estado&&estado.aplica&&<p data-capture-id="captura.anticipo.p-02" data-help-id="captura.cotizacion" data-testid="anticipo-aplica" role="status"><strong>{estado.etiqueta}</strong>: −${estado.descuento} sobre ${estado.anticipo?.quote_total??estado.total_cotizacion}; total con el descuento ${estado.total}.</p>}
  {estado&&!estado.aplica&&estado.pct&&<p data-capture-id="captura.anticipo.p-03" data-help-id="captura.cotizacion" data-testid="anticipo-motivo">No aplica el {estado.etiqueta}: {estado.motivo}</p>}
  {a&&<p data-capture-id="captura.anticipo.p-04" data-help-id="captura.cotizacion" data-testid="anticipo-estado">Anticipo {a.pago_folio} por ${a.total} ({a.metodo}): {ESTADO[a.status]}{a.motivo_revision?` — ${a.motivo_revision}`:''}.</p>}
  {estado?.puede_registrar&&puedeRegistrar&&(contextoId
   ?(!abierto?<button data-capture-id="captura.anticipo.button-05" data-help-id="captura.cotizacion" type="button" disabled={disabled||busy} onClick={()=>setAbierto(true)}>Registrar anticipo de ${estado.total}</button>
    :<div data-capture-id="captura.anticipo.div-06" data-help-id="captura.cotizacion" role="group" aria-label="Registrar anticipo">
     <p data-capture-id="captura.anticipo.p-07" data-help-id="captura.cotizacion">El anticipo cubre la orden completa ya con el descuento: ${estado.total}.</p>
     <label data-capture-id="captura.anticipo.label-08" data-help-id="captura.cotizacion">Forma de pago <select data-capture-id="captura.anticipo.select-09" data-help-id="captura.cotizacion" value={metodo} onChange={e=>setMetodo(e.target.value)}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option></select></label>
     <label data-capture-id="captura.anticipo.label-10" data-help-id="captura.cotizacion">Referencia <input data-capture-id="captura.anticipo.input-11" data-help-id="captura.cotizacion" value={referencia} maxLength={120} onChange={e=>setReferencia(e.target.value)} required={metodo==='transferencia'}/></label>
     <label data-capture-id="captura.anticipo.label-12" data-help-id="captura.cotizacion">Recibido el <input data-capture-id="captura.anticipo.input-13" data-help-id="captura.cotizacion" type="date" value={fecha} max={hoyLocal()} onChange={e=>setFecha(e.target.value)}/></label>
     <button data-capture-id="captura.anticipo.button-14" data-help-id="captura.cotizacion" type="button" disabled={disabled||busy||!fecha||(metodo==='transferencia'&&!referencia.trim())} onClick={registrar}>Registrar anticipo con el {estado.etiqueta}</button>
     <button data-capture-id="captura.anticipo.button-15" data-help-id="captura.cotizacion" type="button" disabled={busy} onClick={()=>setAbierto(false)}>Cancelar</button>
    </div>)
   :<p data-capture-id="captura.anticipo.p-16" data-help-id="captura.cotizacion" data-testid="anticipo-sin-facultad">Para registrar el anticipo hace falta la facultad de pago manual (Configuración › Usuarios, roles y permisos).</p>)}
  {error&&<p data-capture-id="captura.anticipo.p-17" data-help-id="captura.cotizacion" role="alert">{error}</p>}
 </section>;
}
