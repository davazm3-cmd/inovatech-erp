import { useRef, useState } from 'react';
import { FileUp, Download, Loader2, CheckCircle2, AlertTriangle, XCircle, ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { consultaPost } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { fmtCaducidad, fmtDateTime, fmtMoney, sinCodigo } from './meta';
import { QueryState, Vacio, CampoTexto } from './ui';
import { useInvCommand, useInvQuery, usePermisos, mensajeError } from './useInventario';

// D17 (David, 2026-10-04): carga inicial de inventario por CSV validada. El servidor valida línea por línea (sin efectos) y
// la carga aplica todo o nada; una posición (artículo, almacén) con movimientos no admite carga inicial.
// AUD-22 (David, 2026-10-06): Almacén carga cantidades, lotes y caducidades. El costo de cada lote lo captura quien tiene el
// permiso de costos o sale del costo de referencia del artículo (congelado al registrar); sin referencia, queda desconocido.
// Sin el permiso de costos, la plantilla no trae la columna costo_unitario, la vista previa no muestra montos (solo de dónde
// saldrá el costo) y el servidor rechaza con 403 un archivo que traiga algún costo.
const columnas = (costos) => [
  ['articulo', 'Código del artículo, como en el catálogo.'],
  ['almacen', 'Código del almacén.'],
  ['lote', 'Código del lote.'],
  ['caducidad', 'AAAA-MM-DD. Vacía solo si la categoría del artículo está configurada como «no caduca».'],
  ['cantidad', 'En la unidad del artículo, con punto decimal.'],
  ...(costos ? [['costo_unitario', 'Opcional. Vacío = costo de referencia del artículo; sin referencia, desconocido (nunca cero).']] : []),
  ['documento', 'Opcional: factura o documento de origen de la línea.'],
];
const plantilla = (costos) => (costos
  ? 'articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento\r\nCODIGO-ARTICULO,ALMACEN-PRINCIPAL,LOTE-0001,2027-12-31,10,125.50,FACTURA-0001\r\n'
  : 'articulo,almacen,lote,caducidad,cantidad,documento\r\nCODIGO-ARTICULO,ALMACEN-PRINCIPAL,LOTE-0001,2027-12-31,10,FACTURA-0001\r\n');
const MAX_BYTES = 250000;
// De dónde sale el costo del lote (cost_origin del servidor); sin el permiso de costos se muestra esto en lugar del monto.
const PROCEDENCIA = { capturado: 'Capturado', referencia: 'De referencia', sin_costo: 'Desconocido' };

function descargarPlantilla(costos) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${plantilla(costos)}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'plantilla-carga-inicial.csv';
  // Como download() de lib/api.js: el enlace en el documento y la URL viva un momento (Firefox cancela la descarga si se
  // revoca enseguida).
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Costo de la línea en la vista previa: con el permiso, el monto y su procedencia; sin él, solo la procedencia.
const costoLinea = (l, costos) => {
  if (!l.cost_origin) return l.costo_unitario || '—';
  const origen = PROCEDENCIA[l.cost_origin];
  return costos && l.unit_cost ? `${fmtMoney(l.unit_cost)} · ${origen.toLowerCase()}` : origen;
};
// Un 403 por costos trae su motivo: se muestra tal cual (el genérico «sin permiso» no dice qué quitar del archivo).
const mensajeCarga = (e) => {
  const detalle = sinCodigo(e?.message);
  return e?.status === 403 && detalle && detalle !== e.code ? detalle : mensajeError(e);
};

const Estado = ({ l }) => (l.errors.length
  ? <span className="inline-flex items-center gap-1 text-red-700"><XCircle className="h-3.5 w-3.5" />{l.errors.join(' ')}</span>
  : l.warnings.length
    ? <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3.5 w-3.5" />{l.warnings.join(' ')}</span>
    : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Lista</span>);

function Detalle({ id }) {
  const q = useInvQuery(`/inventario/cargas-iniciales/${id}`);
  return (
    <QueryState query={q}>
      {(d) => (
        <Table>
          <TableHeader><TableRow><TableHead>Línea</TableHead><TableHead>Artículo</TableHead><TableHead>Lote</TableHead><TableHead>Caducidad</TableHead>
            <TableHead>Almacén</TableHead><TableHead className="text-right">Cantidad</TableHead><TableHead className="text-right">Costo</TableHead><TableHead>Documento</TableHead></TableRow></TableHeader>
          <TableBody>{d.lines.map((l) => (
            <TableRow key={l.line} className="text-[11px]">
              <TableCell>{l.line}</TableCell><TableCell className="font-mono">{l.sku_code}</TableCell><TableCell className="font-mono">{l.lot_code}</TableCell>
              <TableCell>{fmtCaducidad(l.expires_at)}</TableCell><TableCell>{l.warehouse_code}</TableCell>
              <TableCell className="text-right">{l.quantity} {l.unit}</TableCell>
              <TableCell className="text-right">{l.without_cost ? 'Desconocido' : l.unit_cost ?? 'Con costo'}</TableCell><TableCell>{l.document ?? '—'}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </QueryState>
  );
}

export default function CargaInicial() {
  const permisos = usePermisos();
  const historial = useInvQuery('/inventario/cargas-iniciales');
  const { run, busy } = useInvCommand();
  const [referencia, setReferencia] = useState('');
  const [archivo, setArchivo] = useState(null);
  const entrada = useRef(null);
  const [validacion, setValidacion] = useState(null);
  const [error, setError] = useState('');
  const [validando, setValidando] = useState(false);
  const [soloErrores, setSoloErrores] = useState(false);
  const [abierto, setAbierto] = useState(null);

  const elegir = async (file) => {
    setValidacion(null); setError('');
    if (!file) { setArchivo(null); return; }
    if (file.size > MAX_BYTES) { setArchivo(null); setError('El archivo excede 250 KB: divídalo en varias cargas.'); return; }
    setArchivo({ nombre: file.name, csv: await file.text() });
  };
  const cuerpo = () => ({ csv: archivo.csv, reference: referencia.trim(), file_name: archivo.nombre });
  const validar = async () => {
    setValidando(true); setError('');
    try { setValidacion(await consultaPost('/inventario/carga-inicial/validacion', cuerpo())); } catch (e) { setValidacion(null); setError(mensajeCarga(e)); }
    setValidando(false);
  };
  const cargar = async () => {
    const r = await run('/inventario/carga-inicial', cuerpo(), { success: (x) => `${x.folio}: ${x.line_count} líneas cargadas; ${x.created_lots} lotes nuevos`,
      onError: (e) => setError(mensajeCarga(e)) });
    if (r) { setArchivo(null); setValidacion(null); setReferencia(''); historial.reload(); }
  };
  const lista = validacion?.general_errors.length === 0;
  const lineas = (validacion?.lines ?? []).filter((l) => !soloErrores || l.errors.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="grid gap-4 px-4 py-4 sm:px-5">
        <AvisoDatosLaboratorio testId="aviso-datos-carga-inicial"
          mientras="los almacenes empiezan sin existencias: no hay nada que surtir ni consumir, y las órdenes quedan con faltantes.">
          El archivo de existencias iniciales (lo que hay en cada almacén el primer día: artículo, lote, caducidad y cantidad) lo da el laboratorio.
          El costo de cada lote lo captura quien tiene el permiso de costos o sale del costo de referencia del artículo.
        </AvisoDatosLaboratorio>

        {permisos.ajustar && (
          <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="inv-carga-formulario">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Carga inicial desde CSV</h2>
                <p className="text-[11px] text-muted-foreground">Primero se valida cada línea sin registrar nada; la carga entra completa o no entra.
                  Una posición (artículo, almacén) que ya tiene movimientos no admite carga inicial: use una recepción o un conteo.</p>
              </div>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => descargarPlantilla(permisos.costos)} data-testid="inv-carga-plantilla">
                <Download className="mr-1 h-3.5 w-3.5" />Plantilla CSV
              </Button>
            </div>
            <ul className="grid gap-0.5 text-[11px] text-muted-foreground sm:grid-cols-2">
              {columnas(permisos.costos).map(([c, d]) => <li key={c}><span className="font-mono text-foreground">{c}</span>: {d}</li>)}
            </ul>
            {!permisos.costos && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900" data-testid="inv-carga-sin-costos">
                El costo de cada lote no se captura aquí: lo captura quien tiene el permiso de costos («Pagos y costos») o sale del costo de referencia
                del artículo, que queda fijo al registrar la carga. Si el artículo no tiene costo de referencia, el lote queda con costo desconocido
                (nunca cero). Un archivo con la columna costo_unitario llena se rechaza.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <CampoTexto label="Referencia (documento de origen)" value={referencia} onChange={(v) => { setReferencia(v); setValidacion(null); }}
                placeholder="Inventario físico del 1 de noviembre" data-testid="inv-carga-referencia" />
              <div className="grid gap-1 text-xs">
                <span className="font-medium">Archivo CSV</span>
                {/* Como en Archivos e Inspección: el selector nativo queda oculto y el botón dice lo que hace en español. */}
                <div className="flex min-w-0 items-center gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 text-xs" onClick={() => entrada.current?.click()}>
                    <FileUp className="mr-1 h-3.5 w-3.5" />Elegir archivo
                  </Button>
                  <span className="truncate text-muted-foreground" data-testid="inv-carga-nombre">{archivo ? archivo.nombre : 'Ningún archivo elegido'}</span>
                </div>
                <input ref={entrada} type="file" accept=".csv,text/csv" className="hidden" aria-label="Archivo CSV" onChange={(e) => elegir(e.target.files?.[0])}
                  data-testid="inv-carga-archivo" />
              </div>
            </div>
            {error && <p className="text-[11px] text-red-700" role="alert">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="h-8 text-xs" disabled={!archivo || !referencia.trim() || validando} onClick={validar} data-testid="inv-carga-validar">
                {validando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <FileUp className="mr-1 h-3.5 w-3.5" />}Validar
              </Button>
              <Button size="sm" className="h-8 text-xs" disabled={!lista || validacion.summary.with_errors > 0 || busy} onClick={cargar} data-testid="inv-carga-cargar">
                {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Cargar {validacion?.summary.lines ?? ''} líneas
              </Button>
            </div>
            {validacion && (
              <div className="grid gap-2" data-testid="inv-carga-resultado">
                {validacion.general_errors.map((e) => <p key={e} className="text-[11px] text-red-700">{e}</p>)}
                {lista && (
                  <>
                    <p className="text-[11px]" data-testid="inv-carga-resumen">
                      {validacion.summary.lines} líneas · <span className={cn(validacion.summary.with_errors ? 'font-semibold text-red-700' : 'text-emerald-700')}>{validacion.summary.with_errors} con errores</span>
                      {' '}· {validacion.summary.with_warnings} con avisos · {validacion.summary.cost_from_reference} con costo de referencia
                      {permisos.costos ? ` · ${validacion.summary.cost_captured} con costo capturado` : ''} · {validacion.summary.without_cost} sin costo · {validacion.summary.new_lots} lotes nuevos
                    </p>
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input type="checkbox" checked={soloErrores} onChange={(e) => setSoloErrores(e.target.checked)} />Solo líneas con errores
                    </label>
                    <div className="max-h-[360px] overflow-y-auto rounded-md border">
                      <Table>
                        <TableHeader><TableRow><TableHead>Línea</TableHead><TableHead>Artículo</TableHead><TableHead>Almacén</TableHead><TableHead>Lote</TableHead>
                          <TableHead>Caducidad</TableHead><TableHead className="text-right">Cantidad</TableHead><TableHead className="text-right">Costo</TableHead><TableHead>Resultado</TableHead></TableRow></TableHeader>
                        <TableBody>{lineas.map((l) => (
                          <TableRow key={l.line} className="text-[11px]" data-testid="inv-carga-linea" data-estado={l.errors.length ? 'error' : l.warnings.length ? 'aviso' : 'ok'}>
                            <TableCell>{l.line}</TableCell><TableCell className="font-mono">{l.articulo || '—'}</TableCell><TableCell>{l.almacen || '—'}</TableCell>
                            <TableCell className="font-mono">{l.lote || '—'}</TableCell><TableCell>{l.expires_at ? fmtCaducidad(l.expires_at) : l.caducidad || '—'}</TableCell>
                            <TableCell className="text-right">{l.cantidad}</TableCell>
                            <TableCell className="text-right" data-testid="inv-carga-linea-costo" data-origen={l.cost_origin ?? ''}>{costoLinea(l, permisos.costos)}</TableCell>
                            <TableCell className="max-w-[360px]"><Estado l={l} /></TableCell>
                          </TableRow>
                        ))}</TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        <section className="grid gap-2">
          <h2 className="text-sm font-semibold">Cargas registradas</h2>
          <QueryState query={historial}>
            {(d) => (!d.items.length ? <Vacio title="Sin cargas iniciales" description="Aún no se ha cargado ninguna existencia inicial." /> : (
              <div className="rounded-md border">
                {d.items.map((h) => (
                  <div key={h.id} className="border-b last:border-b-0" data-testid="inv-carga-historial-fila">
                    <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] hover:bg-muted/40" onClick={() => setAbierto(abierto === h.id ? null : h.id)}>
                      {abierto === h.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      <span className="font-mono font-semibold">{h.folio}</span><span className="flex-1 truncate">{h.reference}{h.file_name ? ` · ${h.file_name}` : ''}</span>
                      <span>{h.line_count} líneas{h.without_cost ? ` · ${h.without_cost} sin costo` : ''}</span>
                      <span className="text-muted-foreground">{h.created_by} · {fmtDateTime(h.created_at)}</span>
                    </button>
                    {abierto === h.id && <div className="px-3 pb-3"><Detalle id={h.id} /></div>}
                  </div>
                ))}
              </div>
            ))}
          </QueryState>
        </section>
      </div>
    </div>
  );
}
