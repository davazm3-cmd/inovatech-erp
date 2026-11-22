const EXTENSIONES={unilateral:'unilateral',bilateral:'bilateral',sin_separar:'sin separar'};
const lista=v=>Array.isArray(v)&&v.length?v.join(', '):'ninguno';
const rango=(desde,hasta)=>hasta==null?`${desde} o más`:desde===hasta?`${desde}`:`${desde} a ${hasta}`;

// V-155 y V-156: aviso (modal) cuando la celda deducida no existe o está inactiva. La pantalla lo monta con los datos
// de `warnings[].deduccion` del reporte clínico; `puedeActivar` es que la sesión tenga `catalogo.gestionar`.
export default function AvisoCeldaInactiva({tipo,variante=null,extension,desde,hasta=null,dientes=[],ganchos=[],puedeActivar=false,onActivar,onCerrar}){
 const nombre=variante?`${tipo} · ${variante}`:tipo;
 return <section data-capture-id="captura.aviso-celda-inactiva.pantalla-01" data-help-id="captura.cotizacion" role="alertdialog" aria-modal="true" aria-label="Celda sin precio">
  <p data-capture-id="captura.aviso-celda-inactiva.mensaje-01">No hay precio para {nombre}, {EXTENSIONES[extension]??extension}, {rango(desde,hasta)} piezas, deducido de los dientes {lista(dientes)} y los ganchos {lista(ganchos)}. {puedeActivar?'Puedes activar esa celda (solo quien administra el catálogo), marcar «diseño bilateral» si esa celda existe, o cambiar el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.':'Marca «diseño bilateral» si esa celda existe, o cambia el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.'}</p>
  {!puedeActivar&&<p data-capture-id="captura.aviso-celda-inactiva.mensaje-02" role="status">Avisa a quien administra el catálogo.</p>}
  <div>
   {puedeActivar&&<button type="button" data-capture-id="captura.aviso-celda-inactiva.accion-01" onClick={onActivar}>Activar esa celda</button>}
   <button type="button" data-capture-id="captura.aviso-celda-inactiva.accion-02" onClick={onCerrar}>Cerrar</button>
  </div>
 </section>;
}
