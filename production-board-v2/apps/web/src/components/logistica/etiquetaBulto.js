// ESC-C4 (David, 2026-11-19): etiqueta del bulto con las dos marcas del laboratorio: el color del DÍA de entrega y el color
// de la ZONA (ruta), además del bulto, el envío, el destino, los folios y la ventana. Función pura: arma el documento y no
// abre ventanas. Dónde y en qué impresora se imprime no es asunto del sistema (ESC-C1): sale por el cuadro de impresión.
import { colorReparto, diaDeReparto } from '../../../../../shared/reparto-colores.mjs';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// Fecha de entrega del envío: la de su ventana; si no tiene, la de su ruta.
export const fechaEntrega = (envio) => envio?.window_date || envio?.route_date || null;

// Marcas de reparto de un envío: {dia, zona}. `dia` = {nombre, color|null} o null sin fecha; `zona` = {nombre, color|null}
// o null sin zona. Un color que no está en la paleta (zona agregada sin color) queda en null: se imprime sin fondo.
export function marcasReparto(envio, zonas = []) {
  const d = diaDeReparto(fechaEntrega(envio));
  const z = envio?.zone_code ? zonas.find((x) => x.code === envio.zone_code) : null;
  return {
    dia: d ? { nombre: d.nombre, color: colorReparto(d.color) } : null,
    zona: envio?.zone_code ? { nombre: z?.label ?? envio.zone_code, color: colorReparto(z?.color) } : null,
  };
}

const banda = (texto, color, clase) => {
  const estilo = color ? `background:${color.fondo};color:${color.texto}` : 'background:#fff;color:#000;border:0.4mm solid #000';
  return `<div class="${clase}" style="${estilo}">${esc(texto)}</div>`;
};

function etiqueta({ bulto, envio, folios, zonas }) {
  const { dia, zona } = marcasReparto(envio, zonas);
  const ventana = envio.window_start ? `${envio.window_start}–${envio.window_end}` : 'Sin confirmar';
  return `<section class="et">
${banda(dia ? dia.nombre : 'Sin día de entrega', dia?.color, 'dia')}
${banda(zona ? zona.nombre : 'Sin zona', zona?.color, 'zona')}
<div class="datos"><p class="bulto">${esc(bulto.code)}</p><p class="destino">${esc(envio.destination_name)}</p>
<p>Envío ${esc(envio.code)}${envio.route_code ? ` · ruta ${esc(envio.route_code)}` : ''}</p>
<p>Folio ${esc(folios.join(', ') || '—')}</p><p>Entrega ${esc(fechaEntrega(envio) ?? 'sin fecha')} · ${esc(ventana)}</p></div></section>`;
}

// Documento con una etiqueta por página. `bultos`: [{bulto, envio, folios}]; `zonas`: catálogo de /logistica/opciones.
export function htmlEtiquetasBulto(bultos, zonas = []) {
  const cuerpo = bultos.map((b) => etiqueta({ ...b, zonas })).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas de bulto</title>
<style>@page{size:100mm 60mm;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:#000}
.et{width:100mm;height:60mm;padding:2mm;display:flex;flex-direction:column;gap:1.5mm;overflow:hidden;page-break-after:always;break-after:page}
.dia,.zona{border-radius:1.5mm;padding:1.5mm 3mm;font-weight:800;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dia{font-size:7mm;line-height:1.1}.zona{font-size:5mm;line-height:1.1}
.datos{flex:1;min-height:0}p{margin:0;font-size:3mm;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bulto{font:700 4mm/1.2 ui-monospace,monospace}.destino{font-weight:700;font-size:3.6mm}</style></head><body>${cuerpo}
<script>window.addEventListener('load',()=>{window.print();});</script></body></html>`;
}

// Abre la ventana en el clic (para que el navegador no la bloquee) y escribe las etiquetas.
export function imprimirEtiquetasBulto(bultos, zonas = []) {
  if (!bultos.length) return false;
  const w = window.open('', '_blank', 'noopener=no,width=520,height=420');
  if (!w) return false;
  w.document.write(htmlEtiquetasBulto(bultos, zonas));
  w.document.close();
  return true;
}
