import AltaImplanteCaptura from './AltaImplanteCaptura.jsx';
import {LIMITE_REFERENCIA_PILAR} from '../../../../../shared/captura-barras.mjs';
import {fijarImplanteCaptura,fijarPilarCaptura,copiarPrimerImplanteCaptura} from './capturaSimple.mjs';
// Sistema, conexión y pilar de cada implante de una barra (BAR-11, 256). Lo usan la tarjeta del trabajo y la repetición.
// `setForm` recibe una función que devuelve el form nuevo. `implantes` va en orden de diente.
export default function ImplantesBarraCaptura({setForm,n,implantes,technical,bloqueado=false,puedeAgregarImplante=false,onImplanteAgregado}){
 const tecnico=key=>(technical??[]).filter(i=>i.catalog_key===key&&i.active!==false);
 if(!implantes.length)return null;
 return <div className="captura-simple-formato captura-barra-implantes" role="group" aria-label={`Implantes del trabajo ${n}`} data-help-id="captura.trabajo.barra-implantes"><span className="captura-simple-etiqueta">Sistema, conexión y pilar del implante</span>
    <div className="captura-barra-tabla-caja"><table className="captura-barra-tabla"><thead><tr><th scope="col">Implante</th><th scope="col">Sistema *</th><th scope="col">Conexión *</th><th scope="col">Altura del pilar del implante (mm) *</th><th scope="col">Diámetro del pilar del implante (mm) *</th><th scope="col">Código de referencia del pilar del implante (opcional)</th></tr></thead>
    <tbody>{implantes.map(st=><tr key={st.tooth} data-capture-instance={st.tooth}><th scope="row">{st.tooth}</th>
     <td><select data-capture-id="captura.trabajo-simple.barra-implante-sistema" aria-label={`Sistema del implante ${st.tooth}`} value={st.implant_system_code??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:e.target.value}))}><option value="">Elige el sistema</option>{tecnico('implante_sistemas').map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select>
      {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_sistemas" disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{sistema:item.code}));}}/>}</td>
     <td><select data-capture-id="captura.trabajo-simple.barra-implante-conexion" aria-label={`Conexión del implante ${st.tooth}`} value={st.implant_connection_code??''} disabled={bloqueado||!st.implant_system_code} onChange={e=>setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:e.target.value}))}><option value="">Elige la conexión</option>{tecnico('implante_conexiones').filter(i=>i.attributes?.sistema===st.implant_system_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select>
      {puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_conexiones" sistema={st.implant_system_code} disabled={bloqueado} onAdded={item=>{onImplanteAgregado?.(item);setForm(f=>fijarImplanteCaptura(f,st.tooth,{conexion:item.code}));}}/>}</td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-altura" inputMode="decimal" aria-label={`Altura del pilar del implante ${st.tooth} en milímetros`} value={st.abutment_height??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{altura:e.target.value.trim()}))}/></td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-diametro" inputMode="decimal" aria-label={`Diámetro del pilar del implante ${st.tooth} en milímetros`} value={st.abutment_diameter??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{diametro:e.target.value.trim()}))}/></td>
     <td><input data-capture-id="captura.trabajo-simple.pilar-referencia" aria-label={`Código de referencia del pilar del implante ${st.tooth}`} placeholder="Si lo tienes" maxLength={LIMITE_REFERENCIA_PILAR} value={st.abutment_reference??''} disabled={bloqueado} onChange={e=>setForm(f=>fijarPilarCaptura(f,st.tooth,{referencia:e.target.value}))}/></td>
    </tr>)}</tbody></table></div>
    {implantes.length>1&&<button type="button" data-capture-id="captura.trabajo-simple.pilar-copiar" disabled={bloqueado} onClick={()=>setForm(f=>copiarPrimerImplanteCaptura(f,implantes.map(s=>s.tooth)))}>Copiar el primer renglón a los demás</button>}
    <p className="captura-simple-ayuda" data-capture-id="captura.trabajo-simple.pilar-ayuda" data-capture-kind="mensaje">Cada implante de la barra lleva pilar del implante. Los datos con * se piden para enviar o registrar la orden.</p></div>;
}
