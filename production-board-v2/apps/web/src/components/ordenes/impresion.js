import { SEDES_ACTIVAS } from '../../lib/sedes';
// Impresión (y «Guardar como PDF» del navegador) de una orden o del listado filtrado. Solo datos ya autorizados por
// el servidor para la sesión; los importes aparecen únicamente si la sesión tiene permiso de economía, y el listado lleva
// el nombre del paciente solo con `ordenes.exportar_pacientes` (AUD-24).
import { toast } from 'sonner';
import { nombreLaboratorio } from '@/lib/marca';
import { fechaHora } from '../../lib/fechas';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const dinero = (n) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }));

function abrir(titulo, cuerpo) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) { toast.error('El navegador bloqueó la ventana de impresión', { description: 'Permite las ventanas emergentes de este sitio y vuelve a imprimir.' }); return false; }
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;margin:24px}h1{font-size:18px;margin:0 0 4px}
.sub{color:#555;margin:0 0 16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#f3f4f6}.aviso{margin-top:16px;color:#777;font-size:12px}</style></head><body>${cuerpo}
<p class="aviso">Documento de trabajo, sin validez fiscal · impreso ${esc(fechaHora(new Date()))}</p>
<script>window.addEventListener('load',()=>{window.print();});</script></body></html>`);
  w.document.close();
  return true;
}

export function imprimirOrden(o, units = []) {
  const filas = [
    ['Folio', o.code], ['Paciente', o.patient], ['Dentista', o.doctor], ['Cliente responsable', o.customerName || '—'],
    ['Trabajos', o.work], ['Prioridad', o.priority], ['Estado', o.estadoGeneral], ['Ingreso', o.entered],
    ['Fecha compromiso', o.committedDueDate || 'Por confirmar'], ...(SEDES_ACTIVAS ? [['Sede', o.sedeNombre || '—']] : []),
    ...(o.economiaVisible ? [['Importe', dinero(o.monto)], ['Saldo', dinero(o.saldo)], ['Cargo', o.chargeFolio || '—']] : []),
  ];
  const ups = units.length
    ? `<h2 style="font-size:14px;margin-top:16px">Unidades de producción</h2><table><tr><th>UP</th><th>Trabajo</th><th>Estación</th><th>Estado</th></tr>${units
      .map((u) => `<tr><td>${esc(u.id)}</td><td>${esc(u.tipo)}</td><td>${esc(u.delivered ? 'Entregada' : u.station)}</td><td>${esc(u.estado)}</td></tr>`).join('')}</table>`
    : '';
  return abrir(`Orden ${o.code}`, `<h1>Orden de trabajo ${esc(o.code)}</h1><p class="sub">${esc(nombreLaboratorio() || 'Mancilla InovvaTech')}</p><table>${filas
    .map(([k, v]) => `<tr><th style="width:30%">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>${ups}`);
}

// Cuerpo del listado impreso (función pura: no abre ventanas). AUD-24 (David, 2026-10-06; R6 de la revisión de la etapa 3;
// TRV-05 y CLI-05): la columna Paciente solo con `ordenes.exportar_pacientes` (`pacientes`), como el CSV del servidor; sin el
// permiso, el nombre del paciente no viaja en el documento. Sin indicarlo, sale sin la columna. La hoja de una orden
// (imprimirOrden) no cambia.
export function htmlListado(orders, { economia = false, pacientes = false, titulo = '' } = {}) {
  const cab = ['Folio', ...(pacientes ? ['Paciente'] : []), 'Dentista', 'Cliente', 'Trabajos', 'Estado', 'Ingreso', 'Fecha compromiso', ...(economia ? ['Importe', 'Saldo'] : [])];
  const filas = orders.map((o) => [o.code, ...(pacientes ? [o.patient] : []), o.doctor, o.customerName || '—', o.work, o.estadoGeneral, o.fecha, o.committedDueDate || '—',
    ...(economia ? [dinero(o.monto), dinero(o.saldo)] : [])]);
  return `<h1>Órdenes de trabajo · ${esc(titulo)}</h1><p class="sub">${orders.length} órdenes</p><table><tr>${cab
    .map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${filas.map((f) => `<tr>${f.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
}

export function imprimirListado(orders, opciones) {
  return abrir('Órdenes de trabajo', htmlListado(orders, opciones));
}
