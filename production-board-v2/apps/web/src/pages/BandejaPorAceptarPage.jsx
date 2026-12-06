import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {api,describeError} from '@/lib/api';
import {fechaLargaCaptura,listaConY} from '../../../../shared/captura-formato.mjs';
import { fechaHora } from '@/lib/fechas';
import './captura-orden.css';

// origin_channel lo fija el servidor al registrar (captura-ordenes.js): la etiqueta evita mostrar la clave interna.
export const CANALES_ORIGEN=Object.freeze({captura_laboratorio:'Captura del laboratorio',pedido_portal:'Pedido del portal'});
const etiquetaCanal=c=>c?CANALES_ORIGEN[c]??c:'Sin canal';
const fecha=v=>v?fechaHora(v):'';
const TIPOS={fija:'Fija',removible:'Removible',implante:'Implante',barras:'Barras'};
// §10.21: trabajos «tipo y cuántos» («Fija ×2 y Removible ×1»).
export const textoTrabajos=tipos=>listaConY((tipos??[]).map(t=>`${TIPOS[t.type]??t.type} ×${t.count}`));
const FILTROS_VACIOS={cliente:'',dentista:'',canal:'',urgentes:'',enviado_desde:'',enviado_hasta:'',deseada_desde:'',deseada_hasta:''};
const consulta=(filtros,cursor)=>{const p=new URLSearchParams();for(const[k,v]of Object.entries(filtros))if(v)p.set(k,v);if(cursor)p.set('cursor',cursor);const t=p.toString();return t?`?${t}`:'';};

export function EstadoFaltantes({fila}){
 return fila.has_missing
  ?<span className="captura-bandeja-estado" data-estado="pendiente">{fila.missing_count} pendiente{fila.missing_count===1?'':'s'}</span>
  :<span className="captura-bandeja-estado" data-estado="lista">Lista para aceptar</span>;
}

export default function BandejaPorAceptarPage(){
 const[contextId,setContextId]=useState(''),[filtros,setFiltros]=useState(FILTROS_VACIOS),[aplicados,setAplicados]=useState(FILTROS_VACIOS),[items,setItems]=useState([]),[next,setNext]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const cargar=useCallback(async(ctx,cursor=null,f=FILTROS_VACIOS)=>{
  setLoading(true);setError('');
  try{
   if(!cursor)setAplicados(f);
   const r=await api(`/captura/bandeja/por-aceptar${consulta(f,cursor)}`,{headers:{'X-Order-Context':ctx}});
   setItems(old=>cursor?[...old,...r.items]:r.items);setNext(r.next_cursor);
  }catch(e){setError(describeError(e));}finally{setLoading(false);}
 },[]);
 useEffect(()=>{let activo=true;
  api('/captura/contextos').then(c=>{
   const labs=c.items.filter(x=>x.kind==='lab_staff'&&x.permissions?.includes('orders.read')),ctx=labs.find(x=>!x.customer)??labs[0];
   if(!activo)return;
   if(!ctx){setLoading(false);setError('Esta bandeja es solo para el personal del laboratorio con permiso de revisión.');return;}
   setContextId(ctx.context_id);return cargar(ctx.context_id,null,FILTROS_VACIOS);
  }).catch(e=>{if(activo){setLoading(false);setError(describeError(e));}});
  return()=>{activo=false;};
 },[cargar]);
 return<main aria-label="Pedidos por aceptar" className="captura-orden-page captura-bandeja">
  <header className="captura-encabezado"><div className="captura-encabezado-fila"><div className="captura-encabezado-texto"><p className="captura-encabezado-ruta">Órdenes</p><h1>Pedidos por aceptar</h1><p>Pedidos enviados que esperan revisión del laboratorio. Abre el folio para revisarlo y aceptarlo.</p></div></div>
   <nav className="captura-pestanas" aria-label="Navegación de Captura"><Link to="/ordenes">Nueva orden</Link><span aria-current="page">Por aceptar</span></nav></header>
  <form className="captura-tarjeta captura-bandeja-filtros" aria-label="Filtros de la bandeja" onSubmit={e=>{e.preventDefault();if(contextId)cargar(contextId,null,filtros);}}>
   <label>Cliente<input type="text" maxLength={80} data-capture-id="captura.bandeja-por-aceptar.filtro-cliente" value={filtros.cliente} onChange={e=>setFiltros({...filtros,cliente:e.target.value})}/></label>
   <label>Dentista<input type="text" maxLength={80} data-capture-id="captura.bandeja-por-aceptar.filtro-dentista" value={filtros.dentista} onChange={e=>setFiltros({...filtros,dentista:e.target.value})}/></label>
   <label>Canal<select data-capture-id="captura.bandeja-por-aceptar.filtro-canal" value={filtros.canal} onChange={e=>setFiltros({...filtros,canal:e.target.value})}><option value="">Todos</option>{Object.entries(CANALES_ORIGEN).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>Urgencia<select data-capture-id="captura.bandeja-por-aceptar.filtro-urgencia" value={filtros.urgentes} onChange={e=>setFiltros({...filtros,urgentes:e.target.value})}>
    <option value="">Todas</option><option value="si">Con trabajos urgentes</option><option value="no">Sin trabajos urgentes</option></select></label>
   <label>Enviado desde<input type="date" data-capture-id="captura.bandeja-por-aceptar.filtro-enviado-desde" value={filtros.enviado_desde} onChange={e=>setFiltros({...filtros,enviado_desde:e.target.value})}/></label>
   <label>Enviado hasta<input type="date" data-capture-id="captura.bandeja-por-aceptar.filtro-enviado-hasta" value={filtros.enviado_hasta} onChange={e=>setFiltros({...filtros,enviado_hasta:e.target.value})}/></label>
   <label>Fecha deseada desde<input type="date" data-capture-id="captura.bandeja-por-aceptar.filtro-deseada-desde" value={filtros.deseada_desde} onChange={e=>setFiltros({...filtros,deseada_desde:e.target.value})}/></label>
   <label>Fecha deseada hasta<input type="date" data-capture-id="captura.bandeja-por-aceptar.filtro-deseada-hasta" value={filtros.deseada_hasta} onChange={e=>setFiltros({...filtros,deseada_hasta:e.target.value})}/></label>
   <div className="captura-bandeja-filtros-acciones"><button type="submit" className="captura-boton-principal" disabled={loading||!contextId} data-capture-id="captura.bandeja-por-aceptar.filtrar">Filtrar</button>
   <button type="button" disabled={loading||!contextId} data-capture-id="captura.bandeja-por-aceptar.limpiar-filtros" onClick={()=>{setFiltros(FILTROS_VACIOS);cargar(contextId,null,FILTROS_VACIOS);}}>Quitar filtros</button></div>
  </form>
  {error&&<p role="alert" className="captura-bandeja-aviso" data-tono="error">{error}</p>}
  {loading&&<p role="status" className="captura-bandeja-aviso">Consultando los pedidos por aceptar…</p>}
  {!loading&&!error&&items.length===0&&<p role="status" className="captura-tarjeta captura-bandeja-vacia">No hay pedidos por aceptar.</p>}
  {items.length>0&&<div className="captura-tarjeta captura-bandeja-tabla"><table><thead><tr><th>Folio</th><th>Enviado</th><th>Canal</th><th>Enviado por</th><th>Cliente</th><th>Dentista</th><th>Paciente</th><th>Trabajos</th><th>Urgentes</th><th>Fecha deseada</th><th>Estado</th></tr></thead>
   <tbody>{items.map(f=><tr key={f.order_id}>
    <td><Link className="captura-bandeja-folio" to={`/ordenes/${f.order_id}`}>{f.folio??'Abrir'}</Link></td>
    <td>{fecha(f.sent_at)}</td><td>{etiquetaCanal(f.origin_channel)}</td><td>{f.submitted_by_name??''}</td>
    <td>{f.customer_name}</td><td>{f.dentist_name??''}</td><td>{f.patient_name??''}</td><td>{textoTrabajos(f.work_types)}</td>
    <td>{f.urgent_count>0?<span className="captura-bandeja-urgente">{`${f.urgent_count} de ${f.works_count}`}</span>:'Ninguno'}</td><td>{f.desired_date?fechaLargaCaptura(f.desired_date):''}</td><td><EstadoFaltantes fila={f}/></td></tr>)}</tbody></table></div>}
  {next&&<button type="button" className="captura-bandeja-mas" data-capture-id="captura.bandeja-por-aceptar.ver-mas" disabled={loading} onClick={()=>cargar(contextId,next,aplicados)}>Ver más</button>}
 </main>;
}
