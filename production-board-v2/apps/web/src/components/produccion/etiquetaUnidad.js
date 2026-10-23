// Etiqueta de la Unidad de Producción para el escáner de estación (hoja de ruta, paso 3). Lleva el QR y el Code128 con
// `UP-<número>`, el código corto con dígito verificador para teclearlo si el lector falla, el folio y el trabajo. No lleva
// paciente, dentista, importes ni datos clínicos: la etiqueta viaja pegada a la pieza por todo el taller. Se carga bajo
// demanda desde imprimirEtiqueta.js para que bwip-js no pese en el paquete principal.
import { qrcode, code128, drawingSVG } from 'bwip-js';
import { codigoBarrasUnidad, codigoCortoUnidad } from '../../../../../shared/produccion-codigo.mjs';

// Tamaño de la etiqueta adhesiva. Provisional hasta que el laboratorio diga qué impresora y rollo usará.
export const ETIQUETA_MM = { ancho: 50, alto: 25 };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// `UP-48213` → `48213`; el servidor arma el código de la UP con su número.
export function numeroDeUnidad(code) {
  const m = /^UP-([1-9][0-9]*)$/.exec(String(code ?? ''));
  if (!m) throw new TypeError('código de UP inválido');
  return m[1];
}

function etiqueta({ code, folio, trabajo }) {
  const numero = numeroDeUnidad(code);
  const barras = codigoBarrasUnidad(numero);
  const qr = qrcode({ text: barras, eclevel: 'M' }, drawingSVG());
  const lineal = code128({ text: barras, height: 6 }, drawingSVG());
  return `<section class="et"><div class="qr">${qr}</div><div class="datos">
<p class="corto">${esc(codigoCortoUnidad(numero))}</p><p class="up">${esc(barras)}</p>
<p class="txt">${esc(folio || '—')}</p><p class="txt">${esc(trabajo || '—')}</p>
<div class="lineal">${lineal}</div></div></section>`;
}

// Documento con una etiqueta por página (función pura: no abre ventanas).
export function htmlEtiquetasUnidad(unidades) {
  const { ancho, alto } = ETIQUETA_MM;
  const cuerpo = unidades.map(etiqueta).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas de UP</title>
<style>@page{size:${ancho}mm ${alto}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:#000}
.et{width:${ancho}mm;height:${alto}mm;padding:1.5mm;display:flex;gap:1.5mm;overflow:hidden;page-break-after:always;break-after:page}
.qr svg{width:${alto - 3}mm;height:${alto - 3}mm;display:block}.datos{flex:1;min-width:0;display:flex;flex-direction:column}
p{margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.corto{font:700 4.2mm/1 ui-monospace,monospace}
.up{font:2.4mm/1.2 ui-monospace,monospace}.txt{font-size:2.4mm;line-height:1.2}.lineal{margin-top:auto}
.lineal svg{width:100%;height:6mm;display:block}</style></head><body>${cuerpo}
<script>window.addEventListener('load',()=>{window.print();});</script></body></html>`;
}
