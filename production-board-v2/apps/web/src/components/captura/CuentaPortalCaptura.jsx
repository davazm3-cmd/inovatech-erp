import {useEffect,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {dineroCaptura} from './cotizacion-ui.mjs';

export default function CuentaPortalCaptura({contextId}){
 const [account,setAccount]=useState(null),[error,setError]=useState(''),[forbidden,setForbidden]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true;
  setAccount(null);setError('');setForbidden(false);
  api('/captura/cuenta',{headers:{'X-Order-Context':contextId}})
   .then(result=>{if(active)setAccount(result);})
   .catch(e=>{if(active){if(e.status===403)setForbidden(true);else setError(describeError(e));}});
  return()=>{active=false;};
 },[contextId,refresh]);
 if(forbidden)return null;
 return <section data-capture-id="captura.cuenta-portal-captura.pantalla-01" className="captura-acuse" aria-label="Estado de cuenta" data-help-id="captura.cuenta" data-testid="captura-cuenta-portal">
  <h2>Estado de cuenta</h2>
  {account?<>
   <p data-capture-id="captura.cuenta-portal-captura.mensaje-01" data-capture-kind="mensaje">{account.customer.display_name} · Saldo: {dineroCaptura(account.summary.saldo)} · Vencido: {dineroCaptura(account.summary.vencido)}</p>
   {Number(account.summary.saldo_en_revision)>0&&<p data-capture-id="captura.cuenta-portal-captura.mensaje-02" data-capture-kind="mensaje">Incluye {dineroCaptura(account.summary.saldo_en_revision)} en revisión.</p>}
   <h3>Órdenes con cargos</h3>
   {account.orders.length?<table><thead><tr><th>Orden</th><th>Dentista</th><th>Importe</th><th>Pagos aplicados</th><th>Notas de crédito</th><th>Saldo</th><th>En revisión</th></tr></thead><tbody>
    {account.orders.map(row=><tr key={row.order_id}><td>{row.orden_folio??'Sin folio'}</td><td>{row.dentista}</td><td>{dineroCaptura(row.importe)}</td><td>{dineroCaptura(row.pagos)}</td><td>{dineroCaptura(row.notas_credito)}</td><td>{dineroCaptura(row.saldo)}</td><td>{Number(row.saldo_en_revision)>0?dineroCaptura(row.saldo_en_revision):'—'}</td></tr>)}
   </tbody></table>:<p data-capture-id="captura.cuenta-portal-captura.mensaje-03" data-capture-kind="mensaje">Sin órdenes con cargos.</p>}
   <h3>Pagos recientes</h3>
   {account.payments.length?<ul>{account.payments.map(row=><li key={row.folio}>{row.fecha} · {row.folio} · {dineroCaptura(row.monto)} · {row.metodo}</li>)}</ul>:<p data-capture-id="captura.cuenta-portal-captura.mensaje-04" data-capture-kind="mensaje">Sin pagos registrados.</p>}
  </>:error?<p data-capture-id="captura.cuenta-portal-captura.error-01" role="alert">{error}</p>:<p data-capture-id="captura.cuenta-portal-captura.mensaje-05" data-capture-kind="mensaje">Consultando cuenta…</p>}
  <button type="button" onClick={()=>setRefresh(n=>n+1)}>Actualizar cuenta</button>
 </section>;
}
