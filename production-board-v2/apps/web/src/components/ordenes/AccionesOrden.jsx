import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Ban, CalendarClock, CheckCircle2, Factory, Loader2, PencilLine, RotateCcw, Undo2, XCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { PRIORITIES, PRIORITY_ORDER } from '@/lib/orderConfig';
import { formatCurrency } from '@/lib/format';
import { evaluarTopeCredito } from '@/lib/credito';
import { useContextosCaptura } from '@/lib/contextosCaptura';
import { RutasTrabajos, ajustesValidos, rutasParaEnviar, tieneAlternas } from './RutasTrabajos';
import { longitudTexto } from '../../../../../shared/captura-textos.mjs';
import { textoPreciosFaltantes } from '../../../../../shared/captura-textos-cotizacion.mjs';
import { fecha as fechaLab } from '@/lib/fechas';

const ESTADO_CLIENTE = { activo: 'Activo', prospecto: 'Prospecto', suspendido: 'Suspendido', inactivo: 'Baja' };

// Ámbitos de configuración sin los que la orden no se aprueba (H-26): el servidor los informa en la cotización.
const AJUSTES_PENDIENTES = { 'comercial.precios': 'Reglas de precio', 'clientes.estados': 'Estados de clínica', 'finanzas.credito': 'Política de crédito' };
// Importe manual en pesos: hasta 12 enteros y 2 decimales, sin signo (el servidor aplica la misma regla). AUD-27 (David,
// 2026-10-06): puede ser 0, y entonces la orden se aprueba sin cargo.
const importeValido = (v) => /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(v);
// AUD-28: cada concepto sin precio, por su variante y su trabajo (o trabajo agregado al corregir la orden), como lo nombra
// el servidor en el rechazo PRECIOS_PENDIENTES y en la bitácora.
const conceptoSinPrecio = (m) => `${m.display_name} (trabajo ${m.position}${m.added ? ' agregado al corregir' : ''})`;
// AUD-55 (David, 2026-10-07): sin la economía de las órdenes no se fija el importe manual (AUD-28). Con un precio faltante,
// «Aprobar orden» queda deshabilitado con esta explicación, la misma que da el rechazo PRECIOS_PENDIENTES del servidor
// (V-080, variante sin economía).
const textoFaltaPrecio = (faltan) => textoPreciosFaltantes({ conceptos: faltan.map(conceptoSinPrecio), economia: false });

// `economia`: si la sesión ve la economía de las órdenes. Sin ella, el rechazo PRECIOS_PENDIENTES ya dice quién aprueba la orden
// (AUD-55) y no se le sugiere el importe manual.
const mensajeRechazo = (e, { economia = true } = {}) => {
  const extra = {
    CLIENTE_BLOQUEADO: 'El estado del cliente bloquea nuevas aprobaciones (Configuración → Estados de clínica).',
    CLIENTE_CON_VENCIDO: 'El cliente tiene cargos vencidos y la política de crédito bloquea la aprobación.',
    PRECIOS_PENDIENTES: economia ? 'Faltan precios en la lista del cliente: captúralos o indica un importe manual con motivo.' : null,
    IMPORTE_MANUAL_NO_PERMITIDO: 'Todos los trabajos tienen precio de lista: el importe manual solo se acepta cuando falta un precio.',
    CONFIGURACION_PENDIENTE: 'Falta configuración del laboratorio para completar esta acción (Configuración).',
    REVISION_CAMBIO: 'La orden cambió mientras la revisabas; se recargó.',
    INCORPORACION_COMPLETA_REQUERIDA: 'La configuración exige incorporar la orden completa.',
    RUTA_NO_ASIGNADA: 'Hay trabajos sin ruta de producción asignada (Producción → Rutas).',
    RUTA_NO_COMPATIBLE: 'Solo se puede cambiar a una ruta alterna que el laboratorio declaró para el producto (Producción → Rutas → Ruteo del catálogo).',
    MOTIVO_REQUERIDO: 'Cambiar la ruta de un trabajo exige motivo.',
    ESTACION_INICIAL_INACTIVA: 'La ruta elegida empieza en una estación inactiva.',
    COBERTURA_INCOMPLETA: 'Cada trabajo de la orden debe quedar confirmado como no afectado.',
    CAMBIO_PRODUCTIVO_PENDIENTE: 'Un cambio que afecta la fabricación no se registra aquí: está pendiente de definir.',
    SIN_CAMBIOS: 'Las fechas no cambian.',
    ORDEN_ENTREGADA: 'La orden ya fue entregada.',
    ORDEN_CANCELADA: 'La orden está cancelada: ya no admite cambios.',
    ORDEN_TERMINADA: 'Una orden que llegó a terminada ya no se cancela, aunque una unidad haya vuelto a producción.',
    REVISION_EN_CAPTURA: 'Esta orden se acepta o se devuelve desde su revisión en la Captura de orden.',
    ACCION_EN_CAPTURA: 'Esta orden se pasa a producción y se cancela desde su página en la Captura de orden.',
    // AUD-06: aprobar y devolver solo desde «En revisión».
    TRANSICION_INVALIDA: 'La orden ya no está en revisión: se recargó con su estado actual.',
    // H-92 (V-050 y V-051).
    FECHA_DESEADA_PASADA: 'La fecha deseada no puede ser anterior a hoy.',
    FECHA_FUTURA: 'La fecha de recepción no puede ser posterior a hoy.',
  }[e.code];
  toast.error(describeError(e), extra ? { description: extra } : undefined);
};

// Revisión del laboratorio antes de producción: aprobar (prioridad, fecha compromiso confirmada; importe congelado
// y cargo al cliente) o devolver con observaciones. La fecha sugerida sale de `produccion.plazos`; el revisor la confirma.
export function RevisarOrdenDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  const captura = useContextosCaptura();
  const cot = useApiQuery(open ? `/tablero/ordenes/${order.id}/cotizacion` : null, { keepPrevious: false });
  const rutasQ = useApiQuery(open ? `/tablero/ordenes/${order.id}/rutas` : null, { keepPrevious: false });
  const [eleccion, setEleccion] = useState({});
  const [modo, setModo] = useState('aprobar');
  const [priority, setPriority] = useState(order.priority || 'normal');
  const [fecha, setFecha] = useState('');
  const [incorporar, setIncorporar] = useState(true);
  const [manual, setManual] = useState(false);
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setModo('aprobar'); setPriority(order.priority || 'normal'); setFecha(''); setIncorporar(true);
    setManual(false); setMonto(''); setMotivo(''); setObs(''); setEleccion({});
  }, [open, order.id, order.priority]);
  useEffect(() => { if (cot.data?.suggested_committed_due_date && !fecha) setFecha(cot.data.suggested_committed_due_date); }, [cot.data, fecha]);
  const c = cot.data;
  const economia = c?.pricing?.visible !== false;
  // FIN-16 (d) y AUD-28: el importe manual solo se ofrece cuando falta algún precio de lista (el servidor responde 409 si no),
  // junto a la lista de los conceptos que no lo tienen.
  const manualPermitido = Boolean(c?.manual_amount_allowed);
  const sinPrecio = c?.pricing?.missing_prices || [];
  const pendientes = c?.pending_settings || [];
  useEffect(() => { if (!manualPermitido) setManual(false); }, [manualPermitido]);
  const sinRuta = (c?.routes || []).filter((r) => !r.route_id || !r.published);
  // Aviso de tope de crédito (informativo; no bloquea): solo con permiso de economía, porque la API entrega saldo,
  // límite e importes únicamente a quien lo tiene. Importe de la orden: el manual, si se fija; si no, el de la lista.
  const avisoCredito = economia ? evaluarTopeCredito({ avisar: c?.credit_policy?.avisar_tope_credito, saldo: c?.customer?.balance,
    limite: c?.customer?.credit_limit, importe: manual ? monto.trim() : c?.pricing?.total }) : null;
  const enviar = async () => {
    setBusy(true);
    try {
      if (modo === 'observar') {
        await enviarComando(`/tablero/ordenes/${order.id}/revision`, { expected_revision: c.revision, observations: obs.trim() });
        toast.message(`${order.code} devuelta con observaciones`);
      } else {
        const r = await enviarComando(`/tablero/ordenes/${order.id}/aprobacion`, {
          expected_revision: c.revision, priority, committed_due_date: fecha, site_id: null, incorporar,
          ...(manual ? { manual_amount: monto.trim(), manual_reason: motivo.trim() } : {}),
          ...(incorporar && rutasParaEnviar(rutasQ.data?.works, eleccion) ? { rutas: rutasParaEnviar(rutasQ.data?.works, eleccion) } : {}),
        });
        // AUD-27: con importe manual de 0 la orden se aprueba sin cargo (un importe manual mayor que cero siempre lo crea).
        // El importe del cargo solo a quien ve la economía de las órdenes, como en la cotización (SPEC §3.3.1; H-07, AUD-03):
        // Coordinación revisa y aprueba sin ver importes, y el aviso le nombra el cargo sin su importe.
        toast.success(`${order.code} aprobada`, {
          description: [r.charge_folio ? `Cargo ${r.charge_folio}${economia && r.amount ? ` · ${formatCurrency(Number(r.amount))}` : ''}` : manual ? 'Sin cargo (importe manual 0)' : null,
            r.units?.length ? `${r.units.length} UP en producción` : 'Pendiente de incorporar'].filter(Boolean).join(' · '),
        });
      }
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      mensajeRechazo(e, { economia });
      if (e.code === 'REVISION_CAMBIO') { cot.reload(); onDone?.(); }
      // AUD-06: la orden dejó de estar en revisión (otra persona la devolvió): se cierra y la lista se recarga.
      else if (e.code === 'TRANSICION_INVALIDA') { onOpenChange(false); onDone?.(); }
      // AUD-55: sin la economía, si al aprobar falta un precio (p. ej., se retiró mientras se revisaba), se vuelve a leer la
      // cotización para que «Aprobar orden» quede deshabilitado con su explicación sin cerrar el diálogo.
      else if (e.code === 'PRECIOS_PENDIENTES' && !economia) cot.reload();
    } finally {
      setBusy(false);
    }
  };
  // AUD-55: sin la economía y con un precio faltante, «Aprobar orden» se deshabilita y la explicación queda a la vista junto al
  // botón (y en aria-describedby), no solo en `title`: en Firefox un botón deshabilitado no muestra su title.
  const faltaPrecio = !economia && sinPrecio.length > 0 ? textoFaltaPrecio(sinPrecio) : null;
  // Una orden de Captura se acepta o devuelve desde su revisión en la Captura (compromiso por trabajo y respuesta a la fecha
  // deseada); aquí se ve su cotización completa y el enlace, sin los botones que el servidor rechazaría.
  const deCaptura = c?.capture_schema === 'captura-v1';
  const contextoCaptura = deCaptura ? captura.contextoRevision(order.customerId) : null;
  const valido = modo === 'observar' ? longitudTexto(obs)>0 && longitudTexto(obs)<=4000 : Boolean(fecha) && pendientes.length === 0 && !faltaPrecio
    && (!manual || (importeValido(monto.trim()) && motivo.trim() && longitudTexto(motivo)<=500)) && (!incorporar || ajustesValidos(rutasQ.data?.works, eleccion));
  const validoTablero = !deCaptura && valido;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Revisión de {order.code}</DialogTitle>
          <DialogDescription>{order.patient} · {order.doctor} · {order.customerName || 'cliente no indicado'}</DialogDescription>
        </DialogHeader>
        {cot.loading && !c ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando cotización…</p>
        ) : cot.error ? (
          <p className="text-sm text-destructive">{describeError(cot.error)}</p>
        ) : c && (
          <div className="grid gap-3">
            {!deCaptura && <div className="flex rounded-lg border p-0.5 text-xs">
              <button type="button" onClick={() => setModo('aprobar')} className={`flex-1 rounded-md px-3 py-1.5 font-medium ${modo === 'aprobar' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>Aprobar</button>
              <button type="button" onClick={() => setModo('observar')} className={`flex-1 rounded-md px-3 py-1.5 font-medium ${modo === 'observar' ? 'bg-amber-600 text-white' : 'text-muted-foreground'}`}>Requiere corrección</button>
            </div>}
            {deCaptura && (
              <p className="flex items-start gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900" data-testid="revision-en-captura">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Esta orden se capturó en la Captura de orden: se acepta o se devuelve desde su revisión, con la fecha compromiso de cada trabajo.
                  {contextoCaptura
                    ? <> <a className="font-medium underline" href={`/ordenes/${encodeURIComponent(order.id)}?context=${encodeURIComponent(contextoCaptura)}`} data-testid="abrir-revision-captura">Abrir su revisión en Captura</a>.</>
                    : ' No tienes un contexto de personal del laboratorio para el cliente de esta orden: pídelo a Administración.'}
                </span>
              </p>
            )}
            {c.customer && (
              <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid="aprobacion-cliente">
                Cliente en estado <b className="text-foreground">{ESTADO_CLIENTE[c.customer.status] ?? c.customer.status}</b> · {c.customer.credit_days ?? '—'} días de crédito
                {c.customer.balance != null && <> · saldo {formatCurrency(Number(c.customer.balance))}</>}
                {c.customer.overdue_charges > 0 && <span className="ml-1 font-semibold text-orange-700">· {c.customer.overdue_charges} cargo(s) vencido(s)</span>}
                {/* AUD-88 (David, 2026-10-08): el saldo por decidir (orden cancelada antes de producción sin «se cobra») en gris; no
                    bloquea ni cambia la política de crédito. El servidor solo lo manda a quien ve importes. */}
                {Number(c.customer.por_decidir) > 0 && (
                  <span className="ml-1 text-muted-foreground" data-testid="aprobacion-cliente-por-decidir">
                    · saldo por decidir {formatCurrency(Number(c.customer.por_decidir))} (orden cancelada; no bloquea)
                  </span>
                )}
              </div>
            )}
            {deCaptura ? null : modo === 'observar' ? (
              <div className="grid gap-1.5">
                <Label className="text-xs">Observaciones para corregir</Label>
                <Textarea value={obs} aria-invalid={longitudTexto(obs)>4000} onChange={(e) => setObs(e.target.value)} className="min-h-[100px] text-sm" placeholder="Qué falta o qué se debe corregir" />
                <small className={longitudTexto(obs)>4000?'text-red-700':'text-muted-foreground'}>{longitudTexto(obs)} / 4,000 caracteres{longitudTexto(obs)>4000?' · Acorte las observaciones para guardar.':''}</small>
              </div>
            ) : (
              <>
                {pendientes.length > 0 && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="aprobacion-configuracion-pendiente">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>No se puede aprobar: falta configurar {pendientes.map((p) => `${AJUSTES_PENDIENTES[p] ?? p} (${p})`).join(' y ')}. Nada se aplica por omisión: Administración lo define en Configuración.</span>
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Prioridad</Label>
                    <Select value={priority} onValueChange={setPriority}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>{PRIORITY_ORDER.map((p) => <SelectItem key={p} value={p}>{PRIORITIES[p].label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Fecha compromiso</Label>
                    <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-9" />
                    <span className="text-xs text-muted-foreground">Sugerida: {c.suggested_committed_due_date ? fechaLab(c.suggested_committed_due_date) : '—'} (plazos configurados)</span>
                  </div>
                </div>
                {economia ? (
                  <div className="rounded-lg border px-3 py-2 text-xs">
                    <p className="font-medium">{c.pricing?.price_source === 'cliente' ? 'Importe según la lista propia del cliente' : 'Importe según la lista de precios del cliente'}</p>
                    {(c.pricing?.lines || []).map((l, i) => (
                      <p key={`${l.work_id}:${i}`} className="mt-1 flex justify-between text-muted-foreground"><span>{l.display_name} × {l.quantity}</span><span className="font-mono">{l.line_amount != null ? formatCurrency(Number(l.line_amount)) : 'sin precio'}</span></p>
                    ))}
                    {Number(c.pricing?.manual_charges_total) > 0 && (
                      <p className="mt-1 flex justify-between text-muted-foreground" data-testid="aprobacion-cargos-manuales"><span>Cargos manuales de la orden</span><span className="font-mono">{formatCurrency(Number(c.pricing.manual_charges_total))}</span></p>
                    )}
                    <p className="mt-1.5 flex justify-between border-t pt-1.5 font-semibold"><span>Total{c.pricing?.discount_pct && Number(c.pricing.discount_pct) > 0 ? ` (desc. ${c.pricing.discount_pct}%)` : ''}</span><span className="font-mono">{c.pricing?.total != null ? formatCurrency(Number(c.pricing.total)) : '—'}</span></p>
                    {/* AUD-28: qué concepto no tiene precio, junto al importe manual (que solo se acepta entonces). */}
                    {sinPrecio.length > 0 && (
                      <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900" data-testid="aprobacion-sin-precio">
                        <p className="font-medium">Sin precio: {sinPrecio.map(conceptoSinPrecio).join(', ')}</p>
                        {can('ordenes.economia', 'finanzas.leer') && manualPermitido && (
                          <label className="mt-2 flex items-center gap-2" data-testid="aprobacion-importe-manual"><Checkbox checked={manual} onCheckedChange={(v) => setManual(!!v)} /> Fijar importe manual porque falta un precio (con motivo)</label>
                        )}
                        {manual && (
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <Input value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Importe (MXN, hasta 2 decimales)" aria-label="Importe manual" className="h-8 bg-background text-xs text-foreground" inputMode="decimal" />
                            <Input value={motivo} aria-invalid={longitudTexto(motivo)>500} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" aria-label="Motivo del importe manual" className="h-8 bg-background text-xs text-foreground" />
                            <small className={longitudTexto(motivo)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</small>
                            {monto.trim() !== '' && !importeValido(monto.trim()) && <span className="text-xs text-red-700 sm:col-span-2">Importe de 0 o más, sin signo y con hasta 2 decimales.</span>}
                            {importeValido(monto.trim()) && Number(monto.trim()) === 0 && <span className="text-xs sm:col-span-2" data-testid="aprobacion-sin-cargo">Con importe 0 la orden se aprueba sin cargo.</span>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">El importe se congela con la lista de precios del cliente al aprobar (no tienes permiso para ver importes).</p>
                )}
                {avisoCredito && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="aviso-tope-credito"
                    data-saldo={avisoCredito.saldo} data-importe={avisoCredito.importe ?? ''} data-total={avisoCredito.total} data-limite={avisoCredito.limite}>
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Tope de crédito: el saldo del cliente ({formatCurrency(Number(avisoCredito.saldo))})
                      {avisoCredito.importe != null ? <> más esta orden ({formatCurrency(Number(avisoCredito.importe))}) suma {formatCurrency(Number(avisoCredito.total))}</> : null}
                      {' '}y supera su límite de {formatCurrency(Number(avisoCredito.limite))} por {formatCurrency(Number(avisoCredito.exceso))}. Es un aviso: puedes aprobar.
                    </span>
                  </p>
                )}
                {sinRuta.length > 0 && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {sinRuta.length} trabajo(s) sin ruta publicada: no se podrán incorporar a producción hasta asignarla.</p>
                )}
                <label className="flex items-center gap-2 text-xs"><Checkbox checked={incorporar} onCheckedChange={(v) => setIncorporar(!!v)} /> Incorporar a producción al aprobar (una UP por trabajo)</label>
                {incorporar && tieneAlternas(rutasQ.data?.works) && (
                  <RutasTrabajos works={rutasQ.data.works} eleccion={eleccion} onChange={(id, v) => setEleccion((p) => ({ ...p, [id]: v }))} />
                )}
                {faltaPrecio && (
                  <p id="aprobacion-falta-precio" className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="aprobacion-sin-precio">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{faltaPrecio}</span>
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          {/* Orden de Captura: en vez del botón deshabilitado (no se aprueba ni se devuelve desde aquí), el acceso a su revisión. */}
          {deCaptura ? (contextoCaptura && (
            <Button asChild className="gap-1.5" data-testid="ir-revision-captura">
              <a href={`/ordenes/${encodeURIComponent(order.id)}?context=${encodeURIComponent(contextoCaptura)}`}>Abrir su revisión en Captura</a>
            </Button>
          )) : (
          <Button disabled={busy || !c || !validoTablero} onClick={enviar} className={`gap-1.5 ${modo === 'observar' ? 'bg-amber-600 hover:bg-amber-700' : ''}`}
            aria-describedby={modo === 'aprobar' && faltaPrecio ? 'aprobacion-falta-precio' : undefined}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : modo === 'observar' ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            {modo === 'observar' ? 'Devolver con observaciones' : 'Aprobar orden'}
          </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Incorporar a producción una orden aprobada (todos sus trabajos, o según la configuración de incorporación). Con `rutas`,
// cada trabajo entra por la ruta elegida (la propuesta o una alterna declarada, con motivo). `enviar` es el de useCommand.
async function incorporarOrden(enviar, order, onDone, { rutas, revision } = {}) {
  try {
    const r = await enviar(`/tablero/ordenes/${order.id}/incorporacion`, { expected_revision: revision ?? order.revision, ...(rutas ? { rutas } : {}) });
    toast.success(`${order.code} incorporada`, { description: `${r.units.length} UP: ${r.units.map((u) => u.unit_code).join(', ')}` });
  } catch (e) {
    mensajeRechazo(e);
  } finally {
    onDone?.();
  }
}

// Incorporación cuando algún trabajo tiene rutas alternas declaradas (bloque D, opción c): quien revisa confirma la ruta de
// cada trabajo antes de incorporar. Sin alternas, «Incorporar a producción» incorpora directo con la ruta propuesta.
export function IncorporarOrdenDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const rutasQ = useApiQuery(open ? `/tablero/ordenes/${order.id}/rutas` : null, { keepPrevious: false });
  const [eleccion, setEleccion] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setEleccion({}); }, [open, order.id]);
  const works = rutasQ.data?.works;
  const confirmar = async () => {
    setBusy(true);
    await incorporarOrden(enviarComando, order, onDone, { rutas: rutasParaEnviar(works, eleccion), revision: rutasQ.data?.revision });
    setBusy(false);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="incorporar-dialogo">
        <DialogHeader>
          <DialogTitle>Incorporar {order.code} a producción</DialogTitle>
          <DialogDescription>Una UP por trabajo, por la ruta que quede elegida.</DialogDescription>
        </DialogHeader>
        {rutasQ.loading && !works ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando rutas…</p>
        ) : rutasQ.error ? (
          <p className="text-sm text-destructive">{describeError(rutasQ.error)}</p>
        ) : works && <RutasTrabajos works={works} eleccion={eleccion} onChange={(id, v) => setEleccion((p) => ({ ...p, [id]: v }))} />}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !works || !ajustesValidos(works, eleccion)} onClick={confirmar} className="gap-1.5" data-testid="incorporar-confirmar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Factory className="h-4 w-4" />} Incorporar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Cambios controlados tras aprobar: prioridad y fecha compromiso, siempre con motivo (quedan en la bitácora).
export function CambiarDatosDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const [priority, setPriority] = useState(order.priority);
  const [fecha, setFecha] = useState(order.committedDueDate || '');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setPriority(order.priority); setFecha(order.committedDueDate || ''); setMotivo(''); } }, [open, order]);
  const cambios = {
    ...(priority !== order.priority ? { priority } : {}),
    ...(fecha && fecha !== order.committedDueDate ? { committed_due_date: fecha } : {}),
  };
  const enviar = async () => {
    setBusy(true);
    try {
      await enviarComando(`/tablero/ordenes/${order.id}/datos`, { expected_revision: order.revision, ...cambios, reason: motivo.trim() });
      toast.success(`${order.code} actualizada`);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      mensajeRechazo(e);
      if (e.code === 'REVISION_CAMBIO') onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PencilLine className="h-4 w-4" /> Cambiar datos de {order.code}</DialogTitle>
          <DialogDescription>Cada cambio queda en la actividad de la orden con su motivo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label className="text-xs">Prioridad</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>{PRIORITY_ORDER.map((p) => <SelectItem key={p} value={p}>{PRIORITIES[p].label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs">Fecha compromiso</Label>
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-9" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">Motivo</Label>
            <Textarea value={motivo} aria-invalid={longitudTexto(motivo)>500} onChange={(e) => setMotivo(e.target.value)} className="min-h-[70px] text-sm" />
            <small className={longitudTexto(motivo)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</small>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !Object.keys(cambios).length || !motivo.trim() || longitudTexto(motivo)>500} onClick={enviar} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// AUD-06 (David, 2026-10-06; T19 de la SPEC): si el laboratorio devolvió una orden por error, Administración (`ordenes.administrar`)
// la regresa a revisión con motivo. Queda en la actividad de la orden.
export function RegresarRevisionDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setMotivo(''); }, [open]);
  const enviar = async () => {
    setBusy(true);
    try {
      await enviarComando(`/tablero/ordenes/${order.id}/regreso-revision`, { expected_revision: order.revision, reason: motivo.trim() });
      toast.success(`${order.code} regresó a revisión`);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      // Aquí TRANSICION_INVALIDA significa que la orden ya no está devuelta (otra persona la regresó, o la clínica la corrigió):
      // no se usa el texto general, que habla de una orden que dejó de estar en revisión.
      if (e.code === 'TRANSICION_INVALIDA') toast.error(describeError(e), { description: 'La orden ya no está devuelta: se recargó con su estado actual.' });
      else mensajeRechazo(e);
      if (e.code === 'TRANSICION_INVALIDA') { onOpenChange(false); onDone?.(); }
      else if (e.code === 'REVISION_CAMBIO') onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="regresar-revision-dialogo">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><RotateCcw className="h-4 w-4" /> Regresar {order.code} a revisión</DialogTitle>
          <DialogDescription>
            Anula la devolución: la orden vuelve a «En revisión» sin que la clínica la corrija, y se puede aprobar o devolver otra vez. Úsalo solo
            si el laboratorio la devolvió por error. Queda en la actividad de la orden con su motivo.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="motivo-regreso-revision">Motivo</Label>
          <Textarea id="motivo-regreso-revision" value={motivo} aria-invalid={longitudTexto(motivo)>500} onChange={(e) => setMotivo(e.target.value)}
            placeholder="Por qué se anula la devolución (p. ej., se devolvió la orden equivocada)" />
          <span className={longitudTexto(motivo)>500?'text-xs text-red-700':'text-xs text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</span>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Volver</Button>
          <Button disabled={busy || !motivo.trim() || longitudTexto(motivo)>500} onClick={enviar} data-testid="regresar-revision-confirmar">
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Regresar a revisión
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Fecha y hora local del navegador (valor de <input type="datetime-local">) ⇄ instante ISO.
const aLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

// Cambio controlado de fechas (SPEC-02 v0.6 y §9.5.2): fecha solicitada por el cliente y fecha de recepción declarada,
// antes o después de incorporar. Solo administrativo: cada trabajo se confirma como «no afectado», con justificación.
// Lo que afecta la fabricación no se registra aquí (pendiente de decisión).
export function CambiarFechasDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const [solicitada, setSolicitada] = useState('');
  const [recepcion, setRecepcion] = useState('');
  const [cubiertos, setCubiertos] = useState({});
  const [justificacion, setJustificacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSolicitada(order.requestedDueDate || ''); setRecepcion(aLocal(order.receivedAt)); setCubiertos({}); setJustificacion(''); setMotivo('');
  }, [open, order]);
  const works = order.works || [];
  const cambios = {
    ...((solicitada || null) !== (order.requestedDueDate || null) ? { requested_due_date: solicitada || null } : {}),
    ...(recepcion !== aLocal(order.receivedAt) ? { received_at: recepcion ? new Date(recepcion).toISOString() : null } : {}),
  };
  const completo = works.length > 0 && works.every((w) => cubiertos[w.work_id]);
  const enviar = async () => {
    if (!motivo.trim() || longitudTexto(motivo)>500 || !justificacion.trim() || longitudTexto(justificacion)>1000) return;
    setBusy(true);
    try {
      await enviarComando(`/tablero/ordenes/${order.id}/cabecera`, { expected_revision: order.revision, ...cambios, reason: motivo.trim(),
        coverage: works.map((w) => ({ work_id: w.work_id, affected: false, justification: justificacion.trim() })) });
      toast.success(`${order.code}: fechas actualizadas`);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      mensajeRechazo(e);
      if (e.code === 'REVISION_CAMBIO') onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Cambiar fechas de {order.code}</DialogTitle>
          <DialogDescription>Cambio administrativo: no cambia qué se fabrica ni cómo, ni la fecha compromiso. Queda en la actividad de la orden.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="fecha-solicitada" className="text-xs">Fecha deseada</Label>
            <div className="flex items-center gap-2">
              <Input id="fecha-solicitada" type="date" value={solicitada} onChange={(e) => setSolicitada(e.target.value)} className="h-9" />
              <Button type="button" variant="ghost" size="sm" disabled={!solicitada} onClick={() => setSolicitada('')}>Sin fecha</Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fecha-recepcion" className="text-xs">Fecha de recepción (hora local)</Label>
            <div className="flex items-center gap-2">
              <Input id="fecha-recepcion" type="datetime-local" value={recepcion} onChange={(e) => setRecepcion(e.target.value)} className="h-9" />
              <Button type="button" variant="ghost" size="sm" disabled={!recepcion} onClick={() => setRecepcion('')}>Sin fecha</Button>
            </div>
          </div>
          <div className="grid gap-1.5 rounded-md border p-2.5">
            <p className="text-xs font-medium">Impacto en la fabricación</p>
            {works.map((w) => (
              <label key={w.work_id} className="flex items-center gap-2 text-xs">
                <Checkbox checked={Boolean(cubiertos[w.work_id])} onCheckedChange={(v) => setCubiertos((c) => ({ ...c, [w.work_id]: v === true }))}
                  aria-label={`No afecta al trabajo ${w.position}`} />
                No afecta al trabajo {w.position} · {w.name}
              </label>
            ))}
            <Textarea value={justificacion} aria-invalid={longitudTexto(justificacion)>1000} onChange={(e) => setJustificacion(e.target.value)} className="min-h-[56px] text-sm"
              placeholder="Por qué el cambio no afecta lo que se fabrica" aria-label="Justificación del impacto" />
            <small className={longitudTexto(justificacion)>1000?'text-red-700':'text-muted-foreground'}>{longitudTexto(justificacion)} / 1,000 caracteres{longitudTexto(justificacion)>1000?' · Acorte la justificación para guardar.':''}</small>
            <p className="text-xs text-muted-foreground">Si el cambio afecta la fabricación, no se registra aquí: su evaluación está pendiente de definir.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fechas-motivo" className="text-xs">Motivo</Label>
            <Textarea id="fechas-motivo" value={motivo} aria-invalid={longitudTexto(motivo)>500} onChange={(e) => setMotivo(e.target.value)} className="min-h-[60px] text-sm" />
            <small className={longitudTexto(motivo)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</small>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !Object.keys(cambios).length || !completo || !justificacion.trim() || longitudTexto(justificacion)>1000 || !motivo.trim() || longitudTexto(motivo)>500} onClick={enviar} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar fechas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Barra de acciones de una orden según su estado y los permisos de la sesión.
// D2 (a) (David, 2026-10-04): Coordinación cancela una orden abandonada, con motivo. Libera sus reservas, deja por resolver el
// material entregado y avisa en el momento a Almacén; si hay cargo, avisa a Finanzas, que decide la nota de crédito. Nada se
// libera solo. D27, opción 1 (David, 2026-10-05): también una orden en producción; sus unidades pasan a «cancelada» y salen del
// tablero, de Calidad y de Logística, y el destajo de lo hecho se paga normal.
const MOTIVO_CANCELACION_MAX = 500;
export function CancelarOrdenDialog({ order, open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const enProduccion = (order.unitsInFlow ?? 0) + (order.unitsReady ?? 0);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setMotivo(''); }, [open]);
  const enviar = async () => {
    if (!motivo.trim() || longitudTexto(motivo)>MOTIVO_CANCELACION_MAX) return;
    setBusy(true);
    try {
      const r = await enviarComando(`/tablero/ordenes/${order.id}/cancelacion`, { expected_revision: order.revision, reason: motivo.trim() });
      const partes = [r.units_cancelled?.length ? `${r.units_cancelled.length} unidad(es) cancelada(s)` : null,
        r.shipments?.length ? `${r.shipments.length} partida(s) retirada(s) de envíos` : null,
        r.reworks_cancelled?.length ? `${r.reworks_cancelled.length} retrabajo(s) cancelado(s)` : null,
        r.reservations_cancelled.length ? `${r.reservations_cancelled.length} reserva(s) liberada(s)` : null,
        r.material_to_resolve.length ? `${r.material_to_resolve.length} entrega(s) por resolver en Almacén` : null,
        r.credit_note ? `nota de crédito ${r.credit_note.folio}: el saldo de ${r.charge_folio} queda en cero`
          : r.charge_folio ? `cargo ${r.charge_folio}: Finanzas decide la nota de crédito` : null].filter(Boolean);
      toast.success(`${order.code} cancelada`, partes.length ? { description: partes.join(' · ') } : undefined);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      mensajeRechazo(e);
      if (e.code === 'REVISION_CAMBIO') onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="cancelar-orden-dialogo">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Ban className="h-4 w-4 text-red-700" /> Cancelar {order.code}</DialogTitle>
          <DialogDescription>
            Libera sus reservas de material y deja por resolver lo ya entregado; Almacén recibe el aviso en el momento. Si la orden tiene cargo y no
            llegó a producción ni tiene pagos, una nota de crédito deja su saldo en cero; si no, Finanzas recibe el aviso y decide la nota de crédito.
            Un administrador puede descancelarla mientras no esté terminada.
          </DialogDescription>
        </DialogHeader>
        {enProduccion > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900" data-testid="cancelar-orden-produccion">
            <p className="font-semibold">La orden está en producción: {enProduccion} unidad{enProduccion === 1 ? '' : 'es'} se cancela{enProduccion === 1 ? '' : 'n'}.</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>Salen del tablero, de Calidad y de Logística; su historia se conserva.</li>
              <li>El destajo de los pasos ya hechos se paga normal.</li>
              <li>Lo consumido queda como costo de la orden; lo entregado sin consumir queda por resolver para Almacén.</li>
              {(order.unitsDelivered ?? 0) > 0 && <li>Las {order.unitsDelivered} unidad(es) ya entregada(s) no cambian.</li>}
              <li>Si una unidad va en ruta o en un bulto sellado, Logística la retira antes.</li>
            </ul>
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="motivo-cancelacion">Motivo</Label>
          <Textarea id="motivo-cancelacion" value={motivo} aria-invalid={longitudTexto(motivo)>MOTIVO_CANCELACION_MAX} onChange={(e) => setMotivo(e.target.value)}
            placeholder="Por qué se cancela (p. ej., el dentista no volvió con el caso)" />
          <span className={longitudTexto(motivo)>MOTIVO_CANCELACION_MAX?'text-xs text-red-700':'text-xs text-muted-foreground'} data-testid="motivo-cancelacion-contador">{longitudTexto(motivo)} / {MOTIVO_CANCELACION_MAX} caracteres{longitudTexto(motivo)>MOTIVO_CANCELACION_MAX?' · Acorte el motivo para guardar.':''}</span>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Volver</Button>
          <Button variant="destructive" disabled={busy || !motivo.trim() || longitudTexto(motivo)>MOTIVO_CANCELACION_MAX} onClick={enviar} data-testid="cancelar-orden-confirmar">
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Cancelar orden
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// David (2026-12-18): junto a la etiqueta «En revisión» va «Aprobar». Lo aprueban Recepción o Coordinación (ordenes.revisar). Una
// orden de Captura se aprueba en su revisión de la Captura (fecha compromiso por trabajo); otra, con el diálogo de revisión.
export function BotonAprobarOrden({ order, onChanged }) {
  const { can } = useSession();
  const captura = useContextosCaptura();
  const [abierto, setAbierto] = useState(false);
  if (order.cancelledAt || order.reviewStatus !== 'en_revision' || !can('ordenes.revisar')) return null;
  if (order.captureSchema === 'captura-v1') {
    const contexto = captura.contextoRevision(order.customerId);
    return contexto ? (
      <Button asChild size="sm" className="h-7 gap-1 px-2.5 text-xs" data-testid="aprobar-orden">
        <a href={`/ordenes/${encodeURIComponent(order.id)}?context=${encodeURIComponent(contexto)}`}><CheckCircle2 className="h-3.5 w-3.5" /> Aprobar</a>
      </Button>
    ) : null;
  }
  return (
    <>
      <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" data-testid="aprobar-orden" onClick={() => setAbierto(true)}><CheckCircle2 className="h-3.5 w-3.5" /> Aprobar</Button>
      <RevisarOrdenDialog order={order} open={abierto} onOpenChange={setAbierto} onDone={onChanged} />
    </>
  );
}

export function AccionesOrden({ order, onChanged, onEntregar, compact = false }) {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  const captura = useContextosCaptura();
  const [revisar, setRevisar] = useState(false);
  const [datos, setDatos] = useState(false);
  const [fechas, setFechas] = useState(false);
  const [cancelar, setCancelar] = useState(false);
  const [regresarRevision, setRegresarRevision] = useState(false);
  const [incorporando, setIncorporando] = useState(false);
  const [busy, setBusy] = useState(false);
  const revisor = can('ordenes.revisar');
  const viva = !order.cancelledAt;
  // AUD-06 (David, 2026-10-06): aprobar y devolver solo desde «En revisión»; una orden devuelta espera su corrección.
  const enRevision = viva && order.reviewStatus === 'en_revision';
  const porIncorporar = viva && order.reviewStatus === 'revisada_conforme' && order.incorporationStatus !== 'incorporada' && !order.deliveredAt;
  const editable = viva && order.reviewStatus === 'revisada_conforme' && !order.deliveredAt && can('ordenes.gestionar', 'ordenes.revisar');
  const entregable = viva && (order.unitsReady ?? 0) > 0 && can('ordenes.gestionar', 'logistica.operar');
  // R-192 (DEC-CAP-37): una orden terminada (todas sus unidades listas o entregadas) o entregada ya no se cancela. AUD-04: tampoco
  // la que llegó alguna vez a terminada (terminatedAt), aunque una unidad haya vuelto a producción.
  const cancelable = viva && !order.deliveredAt && order.estadoGeneral !== 'terminada' && !order.terminatedAt && can('ordenes.cancelar');
  // AUD-06 (T19): una orden devuelta por error la regresa a revisión Administración.
  const regresable = viva && order.reviewStatus === 'requiere_correccion' && can('ordenes.administrar');
  // Orden devuelta: la corrige y la reenvía quien captura para su cliente (ACC-01: Recepción o el dentista, con contexto de
  // captura con alta y lectura). El permiso de laboratorio `ordenes.crear` sin contexto no basta: la acción no se ofrece.
  const corregible = viva && order.reviewStatus === 'requiere_correccion' && captura.puedeCapturarPara(order.customerId);
  const fechasEditables = viva && !order.deliveredAt && can('ordenes.gestionar', 'ordenes.revisar');
  // Una orden de Captura se pasa a producción y se cancela desde su página en Captura (la base exige sus operaciones y su
  // historia de cancelación; el tablero respondía 503). Aquí esos botones llevan a esa página.
  const deCaptura = order.captureSchema === 'captura-v1';
  const contextoCaptura = deCaptura ? captura.contextoRevision(order.customerId) : null;
  const urlCaptura = contextoCaptura ? `/ordenes/${encodeURIComponent(order.id)}?context=${encodeURIComponent(contextoCaptura)}` : null;
  // Una orden de Captura devuelta se corrige y se regresa a revisión en su página: el corrector del tablero no conoce todos sus datos.
  const altaCaptura = deCaptura ? captura.contextoAlta(order.customerId) : null;
  const urlCorregir = deCaptura
    ? (altaCaptura ? `/ordenes/${encodeURIComponent(order.id)}?context=${encodeURIComponent(altaCaptura)}` : null)
    : `/ordenes?corregir=${encodeURIComponent(order.id)}&cliente=${encodeURIComponent(order.customerId || '')}`;
  const size = compact ? 'sm' : 'sm';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {enRevision && revisor && (
          <Button size={size} className="gap-1.5" onClick={() => setRevisar(true)}><CheckCircle2 className="h-4 w-4" /> Revisar</Button>
        )}
        {regresable && deCaptura && urlCaptura && (
          <Button asChild size={size} variant="outline" className="gap-1.5" data-testid="regresar-revision-captura">
            <a href={urlCaptura}><RotateCcw className="h-4 w-4" /> Regresar a revisión en Captura</a>
          </Button>
        )}
        {regresable && !deCaptura && (
          <Button size={size} variant="outline" className="gap-1.5" onClick={() => setRegresarRevision(true)} data-testid="regresar-revision">
            <RotateCcw className="h-4 w-4" /> Regresar a revisión
          </Button>
        )}
        {corregible && urlCorregir && (
          <Button size={size} variant="outline" className="gap-1.5" data-testid="corregir-reenviar"
            onClick={() => { window.location.href = urlCorregir; }}>
            <Undo2 className="h-4 w-4" /> Corregir y reenviar{deCaptura ? ' en Captura' : ''}
          </Button>
        )}
        {porIncorporar && revisor && deCaptura && urlCaptura && (
          <Button asChild size={size} variant="outline" className="gap-1.5" data-testid="incorporar-orden-captura">
            <a href={urlCaptura}><Factory className="h-4 w-4" /> Pasar a producción en Captura</a>
          </Button>
        )}
        {porIncorporar && revisor && !deCaptura && (
          <Button size={size} variant="outline" className="gap-1.5" disabled={busy} data-testid="incorporar-orden" onClick={async () => {
            setBusy(true);
            const rutas = await api(`/tablero/ordenes/${order.id}/rutas`).catch(() => null);
            if (rutas && tieneAlternas(rutas.works)) setIncorporando(true);
            else await incorporarOrden(enviarComando, order, onChanged);
            setBusy(false);
          }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Factory className="h-4 w-4" />} Incorporar a producción
          </Button>
        )}
        {entregable && onEntregar && (
          <Button size={size} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700" onClick={() => onEntregar(order)}><CheckCircle2 className="h-4 w-4" /> Entregar ({order.unitsReady})</Button>
        )}
        {editable && (
          <Button size={size} variant="ghost" className="gap-1.5" onClick={() => setDatos(true)}><PencilLine className="h-4 w-4" /> Cambiar datos</Button>
        )}
        {fechasEditables && (
          <Button size={size} variant="ghost" className="gap-1.5" onClick={() => setFechas(true)}><CalendarClock className="h-4 w-4" /> Cambiar fechas</Button>
        )}
        {cancelable && deCaptura && urlCaptura && (
          <Button asChild size={size} variant="ghost" className="gap-1.5 text-red-700 hover:bg-red-50 hover:text-red-800" data-testid="cancelar-orden-captura">
            <a href={urlCaptura}><Ban className="h-4 w-4" /> Cancelar en Captura</a>
          </Button>
        )}
        {cancelable && !deCaptura && (
          <Button size={size} variant="ghost" className="gap-1.5 text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setCancelar(true)} data-testid="cancelar-orden">
            <Ban className="h-4 w-4" /> Cancelar orden
          </Button>
        )}
      </div>
      {revisar && <RevisarOrdenDialog order={order} open={revisar} onOpenChange={setRevisar} onDone={onChanged} />}
      {datos && <CambiarDatosDialog order={order} open={datos} onOpenChange={setDatos} onDone={onChanged} />}
      {fechas && <CambiarFechasDialog order={order} open={fechas} onOpenChange={setFechas} onDone={onChanged} />}
      {cancelar && <CancelarOrdenDialog order={order} open={cancelar} onOpenChange={setCancelar} onDone={onChanged} />}
      {regresarRevision && <RegresarRevisionDialog order={order} open={regresarRevision} onOpenChange={setRegresarRevision} onDone={onChanged} />}
      {incorporando && <IncorporarOrdenDialog order={order} open={incorporando} onOpenChange={setIncorporando} onDone={onChanged} />}
    </>
  );
}
