import { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Users,
  CheckCircle2,
  History as HistoryIcon,
  Calculator,
  AlertCircle,
  ShieldCheck,
  TrendingUp,
  Plus,
  Send,
  RotateCcw,
  RefreshCw,
  Loader2,
  Lock,
  Ban,
  Undo2,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { api, describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { COMPLETITUD_LABEL } from '@/data/nomina';
import {
  dinero, signo, cantidad, porcentaje, fecha, fechaHora, toneBadge, toneDot, ESTADO_PERIODO, ESTADO_CORTE, MOTIVO_LABEL, METODO_PAGO, COMPLEJIDAD_LABEL,
} from '@/components/destajo/formato';
import { AbrirPeriodoDialog, PagoDialog, TransicionDialog } from '@/components/destajo/NominaDialogs';
import { EmptyState, LoadingState, ErrorState, RestrictedState } from './shared';

// Finanzas → Nómina productiva. Periodos persistidos en el servidor: abrir, calcular (corridas inmutables trazables a
// cada participación), enviar a revisión, reabrir con motivo, ajustar con motivo, aprobar (inmutable) y registrar el
// pago manual por empleado. Sin integración bancaria ni timbrado; sin reglas fiscales.
// AUD-08 (David, 2026-10-06): un periodo abierto se cancela con motivo, un pago equivocado se reversa con motivo y un periodo
// aprobado se corrige con un ajuste en el siguiente. AUD-09: cuatro ojos (el servidor decide; aquí se muestra si alguna regla
// está apagada y con qué motivo). AUD-23: si el periodo tiene ajustes de otra persona (o en la ficha de quien cancela), cancelar
// deja una solicitud que autoriza otra persona y quien la pidió puede retirar; mientras tanto el periodo está en pausa.
// AUD-29 a AUD-31 (David, 2026-10-07): otra persona que prepara la nómina también puede rechazarla con motivo (el periodo sale de la
// pausa y el motivo queda en una franja); quien tiene ajustes en su propia ficha no la autoriza (el botón se ve deshabilitado, con
// la explicación), y al pedirla se avisa en el panel a quienes pueden autorizarla.
// AUD-46 (David, 2026-10-07): «Quien calcula no aprueba» apagada aparece en la franja de reglas de cuatro ojos apagadas, con quién,
// cuándo, por qué y en qué versión (el servidor la incluye en `cuatro_ojos`). En pausa, ninguna franja pide recalcular.

const EstadoBadge = ({ meta }) => {
  if (!meta) return null;
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>
      <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(meta.tone))} />
      {meta.label}
    </span>
  );
};

// ── Banner de propiedad ──
const OwnershipBanner = () => (
  <div className="flex shrink-0 items-start gap-2 border-b bg-muted/30 px-4 py-2.5 sm:px-5">
    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
    <p className="text-[11px] leading-relaxed text-muted-foreground">
      <span className="font-semibold text-foreground">Quien tiene «Pagos y costos» paga el resultado aprobado</span>{' '}
      (de fábrica, el permiso de pagar nómina lo trae Dirección; el administrador del laboratorio decide quién más lo tiene). Los cortes se arman con la evidencia que
      registra Producción y se calculan con las tarifas que define Configuración. Aquí se revisan, ajustan, aprueban y pagan. La
      productividad (evidencia) y el pago aprobado son cosas distintas. El pago es un registro manual (sin banco ni timbrado).
    </p>
  </div>
);

const montoClase = (texto) => (signo(texto) < 0 ? 'text-red-700' : signo(texto) > 0 ? 'text-emerald-700' : 'text-muted-foreground');

// ── Detalle de un corte (empleado × periodo) ──
const SIN_CORRECCION = '__ninguno__';
const CorteDetalle = ({ periodoId, staffId, presentar, onPagar, onReversar, onChanged, periodosCorregibles = [] }) => {
  const { data, loading, error, reload } = useApiQuery(`/nomina/periodos/${periodoId}/empleados/${staffId}`);
  const [ajuste, setAjuste] = useState({ monto: '', motivo: '', corrige: SIN_CORRECCION });
  const [errorAjuste, setErrorAjuste] = useState('');
  const { run, busy } = useCommand();

  if (error && !data) return <ErrorState description={describeError(error)} onRetry={reload} />;
  if (!data) return <LoadingState label="Cargando corte…" />;

  const aplicarAjuste = async () => {
    const monto = ajuste.monto.trim();
    if (!/^-?(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(monto) || signo(monto) === 0) { setErrorAjuste('Captura un monto distinto de cero (negativo para descuento), con hasta 2 decimales.'); return; }
    if (!ajuste.motivo.trim()) { setErrorAjuste('El motivo es obligatorio.'); return; }
    setErrorAjuste('');
    const r = await run(`/nomina/periodos/${periodoId}/ajustes`, {
      expected_revision: data.periodo.revision, staff_id: staffId, monto, motivo: ajuste.motivo.trim(),
      ...(ajuste.corrige !== SIN_CORRECCION ? { corrige_periodo_id: ajuste.corrige } : {}),
    }, {
      success: `Ajuste registrado · ${data.empleado.nombre} · ${dinero(monto)}`,
      onError: (e) => setErrorAjuste(describeError(e)),
    });
    if (r) { setAjuste({ monto: '', motivo: '', corrige: SIN_CORRECCION }); reload(); onChanged?.(); }
  };

  return (
    <div className="flex h-full flex-col">
      <SheetHeader className="shrink-0">
        <SheetTitle className="flex items-center gap-2 text-base">
          <Wallet className="h-4 w-4 text-primary" /> Corte de nómina
        </SheetTitle>
        <SheetDescription className="text-xs">
          {data.empleado.nombre} · {data.empleado.codigo} · {data.periodo.etiqueta} ({data.periodo.period_code})
        </SheetDescription>
      </SheetHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <EstadoBadge meta={ESTADO_CORTE[data.estado]} />
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          {data.pago && <span className="text-[11px] text-muted-foreground">Pago {data.pago.folio} · {fecha(data.pago.fecha)} · {METODO_PAGO[data.pago.metodo]}{data.pago.registrado_por ? ` · registró ${data.pago.registrado_por}` : ''}</span>}
          {presentar && data.pago && data.acciones.reversar && (
            <Button size="sm" variant="outline" className="ml-auto h-7 gap-1 text-[11px]" onClick={() => onReversar({ ...data.pago, nombre: data.empleado.nombre }, data.periodo)}>
              <Undo2 className="h-3.5 w-3.5" /> Reversar pago
            </Button>
          )}
        </div>
        {data.pagos_reversados?.length > 0 && (
          <ul className="mt-2 space-y-1 rounded-md border border-dashed bg-muted/30 px-2 py-1.5" aria-label="Pagos reversados">
            {data.pagos_reversados.map((x) => (
              <li key={x.id} className="text-[10px] text-muted-foreground">
                <span className="font-mono line-through">{x.folio} · {dinero(x.monto)}</span> · reversado por {x.reversado_por} ({fechaHora(x.reversado_en)}): {x.motivo}
              </li>
            ))}
          </ul>
        )}

        {/* Resumen de montos */}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md border bg-card p-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Estimado</p>
            <p className="font-mono text-[14px] font-semibold text-foreground">{dinero(data.estimado)}</p>
          </div>
          <div className="rounded-md border bg-card p-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Ajustes</p>
            <p className={cn('font-mono text-[14px] font-semibold', montoClase(data.ajustes_total))}>{dinero(data.ajustes_total)}</p>
          </div>
          <div className="rounded-md border bg-primary/5 p-2">
            <p className="text-[10px] uppercase tracking-wide text-primary/70">Total a pagar</p>
            <p className={cn('font-mono text-[14px] font-semibold', signo(data.total) < 0 ? 'text-red-700' : 'text-primary')}>{dinero(data.total)}</p>
          </div>
        </div>
        {signo(data.total) < 0 && (
          <p className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-[10px] text-red-700">
            Saldo negativo explícito: no se paga. Su arrastre al siguiente periodo es una decisión pendiente del laboratorio.
          </p>
        )}

        {/* Trabajos que componen el pago */}
        <div className="mt-4">
          <h3 className="text-sm font-semibold">Trabajos que componen el pago</h3>
          <p className="text-[11px] text-muted-foreground">
            Líneas del cálculo vigente, trazables a cada participación y a la configuración aplicada.
          </p>
          <div className="mt-2 divide-y rounded-lg border bg-card">
            {data.lineas.length === 0 && (
              <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">
                {/* En pausa (solicitud de cancelación pendiente) no se calcula: no se pide. */}
                Sin trabajos pagables en este corte{data.periodo.estado === 'abierto' && !data.periodo.cancelacion_pendiente ? ' (calcula el periodo para incluir la evidencia más reciente)' : ''}.
              </p>
            )}
            {data.lineas.map((l) => (
              <div key={`${l.participation_id}-${l.rol}`} className="flex items-start gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[11px] font-medium text-foreground">
                    {l.folio} · {l.unit_code} · {l.estacion} <span className="text-muted-foreground">({l.nodo})</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {l.participation_code} v{l.version} · {fecha(l.fecha_trabajo)} · {l.linea} · {cantidad(l.unidades)} ud(s) · {l.tiempo_min ?? '—'} min · {COMPLETITUD_LABEL[l.completitud]?.label}
                    {l.visita_numero > 1 ? ` · ${l.visita_numero}ª visita (reproceso)` : ''}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {l.rol === 'responsable' ? 'Responsable' : 'Colaborador'} {porcentaje(l.porcentaje)} · tarifa {dinero(l.tarifa)} × {cantidad(l.multiplicador)}
                    {l.complejidad ? ` (${COMPLEJIDAD_LABEL[l.complejidad]?.toLowerCase()})` : ''}
                    {l.ajustes.length > 0 && ` · ${l.ajustes.map((a) => `${a.tipo === 'bono' ? '+' : '−'}${cantidad(a.porcentaje)}% ${a.etiqueta}`).join(', ')}`}
                  </p>
                </div>
                <span className={cn('font-mono text-[12px] font-semibold', signo(l.monto) < 0 ? 'text-red-700' : 'text-foreground')}>{dinero(l.monto)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Ajustes manuales (append-only) */}
        <div className="mt-4 rounded-lg border bg-muted/30 p-3">
          <h3 className="text-sm font-semibold">Ajustes manuales</h3>
          <p className="text-[11px] text-muted-foreground">
            Bono extra, descuento o corrección. Cada ajuste se suma al estimado y queda registrado con su motivo, quién lo hizo y cuándo.
            Un periodo aprobado no se edita: su corrección es un ajuste aquí, que puede señalar el periodo que corrige. Nadie registra un ajuste a su propia ficha.
          </p>
          <ul className="mt-2 space-y-1">
            {data.ajustes.length === 0 && <li className="text-[11px] text-muted-foreground">Sin ajustes registrados.</li>}
            {data.ajustes.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-2 text-[11px]">
                <span className="text-foreground/80">{a.motivo}{a.corrige ? <span className="text-amber-700"> · corrige {a.corrige.period_code}</span> : null} <span className="text-muted-foreground">· {a.registrado_por} · {fechaHora(a.en)}</span></span>
                <span className={cn('font-mono font-semibold', montoClase(a.monto))}>{dinero(a.monto)}</span>
              </li>
            ))}
          </ul>
          {data.periodo.cancelacion_pendiente && (
            <p className="mt-2 text-[11px] text-amber-700" role="status">
              El periodo está en pausa: hay una solicitud para cancelarlo. No se registran ajustes hasta que otra persona la autorice o la rechace, o quien la pidió la retire.
            </p>
          )}
          {presentar && data.acciones.ajustar && (
            <div className="mt-3 grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input value={ajuste.monto} onChange={(e) => setAjuste({ ...ajuste, monto: e.target.value })} className="h-8 w-32 font-mono text-xs"
                  placeholder="± 0.00" aria-label="Monto del ajuste" inputMode="decimal" />
                <Input value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} className="h-8 min-w-[12rem] flex-1 text-xs"
                  placeholder="Motivo del ajuste" maxLength={500} aria-label="Motivo del ajuste" />
                <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={aplicarAjuste} disabled={busy}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Aplicar ajuste
                </Button>
              </div>
              {periodosCorregibles.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Corrige el periodo (opcional):</span>
                  <Select value={ajuste.corrige} onValueChange={(v) => setAjuste({ ...ajuste, corrige: v })}>
                    <SelectTrigger className="h-8 w-[260px] text-xs" aria-label="Periodo que corrige"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SIN_CORRECCION}>No corrige un periodo anterior</SelectItem>
                      {periodosCorregibles.map((x) => <SelectItem key={x.id} value={x.id}>{x.etiqueta} · {x.period_code}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {errorAjuste && <p className="text-[11px] text-red-700" role="alert">{errorAjuste}</p>}
            </div>
          )}
        </div>

        {/* Nota de regla */}
        <p className="mt-4 flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-700">
          <ShieldCheck className="h-3 w-3 shrink-0" />
          El corte no es pago hasta que se aprueba el periodo. Los trabajos sin evidencia no aparecen aquí; un periodo aprobado ya no cambia: se corrige con un ajuste en el siguiente.
        </p>
      </div>

      {presentar && data.acciones.pagar && (
        <SheetFooter className="shrink-0 px-4 pb-6">
          <Button className="gap-1.5" onClick={() => onPagar({ staff_id: staffId, nombre: data.empleado.nombre, total: data.total }, data.periodo)}>
            <Wallet className="h-4 w-4" /> Marcar como pagado
          </Button>
        </SheetFooter>
      )}
    </div>
  );
};

// ── Vista principal ──
// Prop de FinanzasPage: `canEdit` (solo presentación; si es false se ocultan las acciones). La autoridad es del servidor
// (nomina.leer/aprobar/pagar). H-104: ya no recibe `sim` ni `onRetry` del prototipo; los estados de carga son reales.
const NominaProductiva = ({ canEdit }) => {
  const { session } = useSession();
  const lista = useApiQuery('/nomina/periodos');
  const [periodoId, setPeriodoId] = useState(null);
  // Al recargar se conserva el detalle (los diálogos abiertos no se desmontan y muestran el rechazo del servidor); al cambiar
  // de periodo, el detalle de otro periodo no se muestra.
  const det = useApiQuery(periodoId ? `/nomina/periodos/${periodoId}` : null);
  const detalle = det.data?.periodo?.id === periodoId ? det.data : null;
  const [filtroEstado, setFiltroEstado] = useState('all');
  const [selectedStaff, setSelectedStaff] = useState(null);
  const [dialogo, setDialogo] = useState(null);
  const { run, busy } = useCommand();
  const presentar = canEdit !== false;
  const zona = session?.laboratory_timezone;

  useEffect(() => {
    const items = lista.data?.items ?? [];
    if (!items.length) return;
    if (!periodoId || !items.some((p) => p.id === periodoId)) {
      setPeriodoId((items.find((p) => ['abierto', 'en_revision'].includes(p.estado)) ?? items[0]).id);
    }
  }, [lista.data, periodoId]);

  const recargar = () => { lista.reload(); det.reload(); };
  const p = detalle?.periodo;
  const acciones = detalle?.acciones ?? {};
  const empleados = useMemo(() => detalle?.empleados ?? [], [detalle]);
  const filtrados = useMemo(() => (filtroEstado === 'all' ? empleados : empleados.filter((e) => e.estado === filtroEstado)), [empleados, filtroEstado]);

  // Devuelve '' si la transición se aplicó o el mensaje del servidor (409 con su código) para mostrarlo en el diálogo.
  const transicion = async (ruta, body, success) => {
    let mensaje = '';
    const r = await run(`/nomina/periodos/${p.id}/${ruta}`, { expected_revision: p.revision, ...body }, { success, onError: (e) => { mensaje = describeError(e); } });
    recargar();
    if (r) { setDialogo(null); return ''; }
    return mensaje || 'No se pudo completar la acción.';
  };
  const calcular = async () => {
    const r = await run(`/nomina/periodos/${p.id}/calculo`, { expected_revision: p.revision }, {
      success: (x) => `Cálculo ${x.run}: ${x.participations} participación(es), ${x.incidents} incidencia(s), total ${dinero(x.total)}`,
    });
    recargar();
    return r;
  };
  const enviarRevision = async () => {
    await run(`/nomina/periodos/${p.id}/revision`, { expected_revision: p.revision }, { success: `${p.period_code} enviado a revisión` });
    recargar();
  };
  // AUD-08: reverso de un pago con motivo (lo autoriza una persona distinta de quien lo registró; el servidor lo comprueba).
  const reversar = async (motivo) => {
    const { pago, periodo: per } = dialogo.reversar;
    let mensaje = '';
    const r = await run(`/nomina/periodos/${p.id}/pagos/${pago.id}/reverso`, { expected_revision: per?.revision ?? p.revision, motivo }, {
      success: (x) => `Pago ${x.folio} reversado`, onError: (e) => { mensaje = describeError(e); },
    });
    recargar();
    if (r) { setDialogo(null); setSelectedStaff(null); return ''; }
    return mensaje || 'No se pudo reversar el pago.';
  };

  if (lista.error && !lista.data) {
    if (lista.error.status === 403) {
      return <RestrictedState title="Nómina restringida" description="Tu perfil no tiene permiso para ver la nómina productiva. Solicita el acceso al responsable del laboratorio." />;
    }
    return <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />;
  }
  if (!lista.data) return <LoadingState label="Cargando nómina productiva…" />;

  const periodos = lista.data.items;
  const hoy = lista.data.hoy;
  // Periodos que un ajuste puede corregir: aprobados o pagados, anteriores al seleccionado (AUD-08).
  const corregibles = p ? periodos.filter((x) => ['aprobado', 'pagado'].includes(x.estado) && x.hasta < p.desde) : [];
  const cuatroOjos = detalle?.cuatro_ojos;
  // R21: cada regla apagada trae la versión de la política que la apagó; si se apagaron en versiones distintas, se dice de cada una.
  const variasVersiones = new Set((cuatroOjos?.apagadas ?? []).map((x) => x.revision)).size > 1;
  // Con una sola regla apagada, la franja va en singular («La apagó…», «Cada operación que la usa…»); con versiones distintas
  // siempre son dos o más.
  const unaApagada = cuatroOjos?.apagadas?.length === 1;
  // AUD-23: si cancelar lo autoriza otra persona (visto por quien consulta) y la solicitud pendiente, si la hay.
  const cancelacion = detalle?.cancelacion;
  const solicitud = cancelacion?.solicitud;
  const conAutorizacion = Boolean(cancelacion?.requiere_autorizacion);
  const ajustesCancelacion = cancelacion?.ajustes;
  // Solo con ajustes en tu ficha se nombran («1 ajuste(s) en tu ficha»); con los de otra persona, «… y 1 en tu ficha».
  const ajOtros = ajustesCancelacion?.de_otros ?? 0, ajFicha = ajustesCancelacion?.en_ficha_propia ?? 0;
  const motivoAutorizacion = [ajOtros ? `${ajOtros} ajuste(s) que registró otra persona` : null,
    ajFicha ? `${ajFicha}${ajOtros ? '' : ' ajuste(s)'} en tu ficha` : null].filter(Boolean).join(' y ');
  // AUD-30: quien tiene ajustes en su propia ficha no autoriza (el servidor lo dice); AUD-29: la última solicitud rechazada.
  const autorizacionBloqueada = cancelacion?.autorizacion_bloqueada;
  const rechazada = cancelacion?.rechazada;
  // Quién autoriza, en el diálogo de autorizar: quien la pidió, o quien tiene ajustes en su ficha, solo llega ahí con la regla
  // apagada (el servidor lo audita como excepción).
  const quienAutoriza = solicitud?.propia
    ? 'La pediste tú: la regla de cuatro ojos está apagada, así que puedes autorizarla y la auditoría lo deja escrito.'
    : ajFicha ? 'Tienes ajustes en tu ficha en este periodo: la regla de cuatro ojos está apagada, así que puedes autorizarla y la auditoría lo deja escrito.'
      : 'La autoriza una persona distinta de quien la pidió y sin ajustes en su propia ficha en este periodo.';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <OwnershipBanner />

      {/* Barra superior: periodo y acciones del periodo */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Nómina productiva</h2>
          {p && <EstadoBadge meta={ESTADO_PERIODO[p.estado]} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {periodos.length > 0 && (
            <>
              <span className="text-[11px] text-muted-foreground">Periodo:</span>
              <Select value={periodoId ?? undefined} onValueChange={(v) => { setPeriodoId(v); setSelectedStaff(null); }}>
                <SelectTrigger className="h-8 w-[250px] text-xs" aria-label="Periodo"><SelectValue placeholder="Selecciona un periodo" /></SelectTrigger>
                <SelectContent>
                  {periodos.map((x) => (
                    <SelectItem key={x.id} value={x.id}>{x.etiqueta} · {x.period_code} · {ESTADO_PERIODO[x.estado]?.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={recargar} aria-label="Actualizar" title="Actualizar">
            <RefreshCw className={cn('h-3.5 w-3.5', (lista.loading || det.loading) && 'animate-spin')} />
          </Button>
          {presentar && lista.data.puede_abrir && (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo('abrir')}>
              <Plus className="h-3.5 w-3.5" /> Abrir periodo
            </Button>
          )}
        </div>
      </div>

      {periodos.length === 0 ? (
        <EmptyState icon={Wallet} title="Sin periodos de nómina"
          description="Abre el primer periodo para calcular el destajo con la evidencia registrada por Producción." />
      ) : !detalle ? (
        det.error ? <ErrorState description={describeError(det.error)} onRetry={det.reload} /> : <LoadingState label="Cargando periodo…" />
      ) : (
        <>
          {/* Acciones del periodo y estado del cálculo */}
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <p className="mr-auto text-[11px] text-muted-foreground">
              {fecha(p.desde)} – {fecha(p.hasta)} ·{' '}
              {p.calculo
                ? `Cálculo ${p.corrida} · ${fechaHora(p.calculo.calculado_en, zona)} · ${p.calculo.calculado_por} · ${p.calculo.participaciones} participación(es): ${p.calculo.pagables} pagables, ${p.calculo.excluidas} excluidas, ${p.calculo.incidencias} incidencia(s)`
                : 'Sin calcular'}
              {p.revision_por ? ` · enviado a revisión por ${p.revision_por}` : ''}
              {p.aprobado_por ? ` · aprobado por ${p.aprobado_por} (${fechaHora(p.aprobado_en, zona)})` : ''}
              {p.pagos_reversados ? ` · ${p.pagos_reversados} pago(s) reversado(s)` : ''}
            </p>
            {presentar && (
              <>
                {acciones.calcular && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={calcular} disabled={busy}>
                    <Calculator className="h-3.5 w-3.5" /> {p.corrida ? 'Recalcular' : 'Calcular'}
                  </Button>
                )}
                {acciones.enviar_revision && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={enviarRevision} disabled={busy}>
                    <Send className="h-3.5 w-3.5" /> Enviar a revisión
                  </Button>
                )}
                {acciones.cancelar && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs text-red-700" onClick={() => setDialogo('cancelar')} disabled={busy}>
                    <Ban className="h-3.5 w-3.5" /> {conAutorizacion ? 'Solicitar cancelación' : 'Cancelar periodo'}
                  </Button>
                )}
                {acciones.autorizar_cancelacion && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs text-red-700" onClick={() => setDialogo('autorizar-cancelacion')} disabled={busy}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Autorizar cancelación
                  </Button>
                )}
                {/* AUD-30: deshabilitado, con la explicación en la franja de la solicitud (aria-describedby; en Firefox un botón
                    deshabilitado puede no mostrar su título al pasar el ratón). */}
                {!acciones.autorizar_cancelacion && autorizacionBloqueada && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled aria-describedby="autorizacion-bloqueada"
                    title="Tienes ajustes en tu ficha en este periodo: la cancelación la autoriza otra persona">
                    <ShieldCheck className="h-3.5 w-3.5" /> Autorizar cancelación
                  </Button>
                )}
                {acciones.rechazar_cancelacion && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo('rechazar-cancelacion')} disabled={busy}>
                    <XCircle className="h-3.5 w-3.5" /> Rechazar solicitud
                  </Button>
                )}
                {acciones.retirar_cancelacion && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo('retirar-cancelacion')} disabled={busy}>
                    <Undo2 className="h-3.5 w-3.5" /> Retirar solicitud
                  </Button>
                )}
                {acciones.reabrir && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo('reabrir')} disabled={busy}>
                    <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                  </Button>
                )}
                {acciones.aprobar && (
                  <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo('aprobar')} disabled={busy}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Aprobar periodo
                  </Button>
                )}
                {acciones.pagar && (
                  <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo({ pagar: [] })} disabled={busy}>
                    <Wallet className="h-3.5 w-3.5" /> Registrar pagos pendientes
                  </Button>
                )}
                {!acciones.pagar && acciones.cerrar_pagado && (
                  <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDialogo({ pagar: [] })} disabled={busy}>
                    <Wallet className="h-3.5 w-3.5" /> Marcar periodo como pagado
                  </Button>
                )}
              </>
            )}
            {!presentar && <span className="inline-flex items-center gap-1 text-[11px] text-amber-700"><Lock className="h-3 w-3" /> Solo lectura</span>}
          </div>

          {p.estado === 'cancelado' && (
            <p className="flex shrink-0 items-center gap-1.5 border-b bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground sm:px-5" role="status">
              <Ban className="h-3.5 w-3.5 shrink-0" />
              Periodo cancelado por {p.cancelado_por} ({fechaHora(p.cancelado_en, zona)}){p.cancelado_a_solicitud_de ? `, a solicitud de ${p.cancelado_a_solicitud_de}` : ''}: {p.motivo_cancelacion}. No se aprueba ni se paga; sus participaciones quedan para el periodo correcto.
            </p>
          )}
          {solicitud && (
            <p className="flex shrink-0 items-start gap-1.5 border-b bg-amber-50 px-4 py-2 text-[11px] text-amber-900 sm:px-5" role="status" data-testid="cancelacion-pendiente">
              <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Cancelación solicitada por {solicitud.por} ({fechaHora(solicitud.en, zona)}) con el motivo «{solicitud.motivo}». El periodo tiene ajustes de otra persona o en la
                {' '}ficha de quien la pidió: la autoriza o la rechaza otra persona que pueda aprobar la nómina{solicitud.propia ? ', y tú puedes retirarla' : ''}.
                {/* AUD-23: con la regla apagada, quien la pidió también la autoriza (el servidor lo permite y lo audita como excepción). */}
                {solicitud.propia && acciones.autorizar_cancelacion ? ' Con la regla de cuatro ojos apagada, también puedes autorizarla tú (la auditoría lo deja escrito).' : ''}
                {/* AUD-30: con ajustes en tu ficha no la autorizas (descartarlos te beneficiaría); sí puedes rechazarla. */}
                {autorizacionBloqueada && (
                  <span id="autorizacion-bloqueada" data-testid="autorizacion-bloqueada">
                    {' '}Tienes {autorizacionBloqueada.ajustes_en_ficha_propia} ajuste(s) en tu ficha en este periodo y la cancelación los descartaría: no la autorizas tú, la
                    {' '}autoriza otra persona; sí puedes rechazarla.
                  </span>
                )}
                {' '}Mientras tanto el periodo está en pausa: no se calcula, no se ajusta ni se envía a revisión. Al autorizarse, sus {ajustesCancelacion?.total ?? 0} ajuste(s) no se
                {' '}pagan y se avisa a quienes los registraron.
              </span>
            </p>
          )}
          {/* AUD-29: la última solicitud rechazada, con su motivo, mientras el periodo sigue en curso. */}
          {!solicitud && rechazada && ['abierto', 'en_revision'].includes(p.estado) && (
            <p className="flex shrink-0 items-start gap-1.5 border-b bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground sm:px-5" role="status" data-testid="cancelacion-rechazada">
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Solicitud de cancelación rechazada por {rechazada.por} ({fechaHora(rechazada.en, zona)}) con el motivo «{rechazada.motivo}». La había pedido
                {' '}{rechazada.solicitada_por} con el motivo «{rechazada.motivo_solicitud}». Al rechazarse, el periodo salió de la pausa.
              </span>
            </p>
          )}
          {cuatroOjos?.apagadas?.length > 0 && (
            <p className="flex shrink-0 items-start gap-1.5 border-b bg-amber-50 px-4 py-2 text-[11px] text-amber-800 sm:px-5" role="status">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {variasVersiones ? (
                <span>
                  Reglas de cuatro ojos apagadas: {cuatroOjos.apagadas.map((x) => `${x.etiqueta}: la apagó ${x.por} (${fechaHora(x.desde, zona)}, política rev. ${x.revision})`
                    + ` con el motivo «${x.motivo}»`).join('; ')}. Cada operación que las usa queda en la bitácora.
                </span>
              ) : (
                <span>
                  {unaApagada ? 'Regla de cuatro ojos apagada' : 'Reglas de cuatro ojos apagadas'}: {cuatroOjos.apagadas.map((x) => x.etiqueta).join('; ')}.
                  {' '}{unaApagada ? 'La' : 'Las'} apagó {cuatroOjos.por} ({fechaHora(cuatroOjos.desde, zona)}, política
                  {' '}rev. {cuatroOjos.revision}) con el motivo «{cuatroOjos.motivo}». Cada operación que {unaApagada ? 'la' : 'las'} usa queda en la bitácora.
                </span>
              )}
            </p>
          )}
          {detalle.frescura && !detalle.frescura.vigente && !detalle.frescura.sin_calculo && (
            <p className="flex shrink-0 items-center gap-1.5 border-b bg-amber-50 px-4 py-2 text-[11px] text-amber-800 sm:px-5" role="status">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              El cálculo está desactualizado: {detalle.frescura.nuevas} participación(es) nueva(s), {detalle.frescura.cambiadas} corregida(s)
              {detalle.frescura.configuracion ? ' y configuración de destajo modificada' : ''}.
              {/* AUD-23: en pausa no se recalcula; no se pide algo que la pantalla no ofrece (tampoco «Recalcula antes de aprobar»). */}
              {' '}{solicitud ? 'Mientras la cancelación está pendiente no se recalcula. Si la solicitud se rechaza o se retira, habrá que recalcular antes de aprobar.'
                : `${p.estado === 'abierto' ? 'Recalcula' : 'Reabre y recalcula'} antes de aprobar.`}
            </p>
          )}
          {detalle.incidencias.length > 0 && (
            <div className="shrink-0 border-b bg-red-50 px-4 py-2 sm:px-5" role="alert" data-testid="incidencias-periodo">
              {/* En pausa (solicitud de cancelación pendiente) no se recalcula: no se pide, como en el aviso de cálculo desactualizado. */}
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {detalle.incidencias.length} incidencia(s): el periodo no se aprueba hasta resolverlas
                {solicitud ? ' (configura la tarifa faltante o anula la participación). Mientras la cancelación está pendiente no se recalcula. Si la solicitud se rechaza o se retira, habrá que recalcular antes de aprobar.'
                  : ' (configura la tarifa faltante y recalcula, o anula la participación).'}
              </p>
              <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto text-[10px] text-red-700">
                {detalle.incidencias.map((i) => (
                  <li key={i.participation_id}>{i.participation_code} · {i.unit_code} · {i.folio} · {i.estacion} ({i.nodo}) · {i.linea} · {fecha(i.fecha_trabajo)} — {i.detalle || MOTIVO_LABEL[i.motivo]}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Resumen del periodo */}
          <div className="grid shrink-0 grid-cols-2 gap-2 border-b bg-muted/20 px-4 py-3 sm:grid-cols-4 sm:px-5">
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                <Users className="h-3 w-3" /> Empleados
              </p>
              <p className="font-mono text-[16px] font-semibold text-foreground">{p.empleados}</p>
            </div>
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                <Calculator className="h-3 w-3" /> Estimado
              </p>
              <p className="font-mono text-[16px] font-semibold text-foreground">{dinero(p.estimado)}</p>
            </div>
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                <TrendingUp className="h-3 w-3" /> Ajustes
              </p>
              <p className={cn('font-mono text-[16px] font-semibold', signo(p.ajustes) < 0 ? 'text-red-700' : 'text-amber-700')}>{dinero(p.ajustes)}</p>
            </div>
            <div className="rounded-md border bg-primary/5 px-3 py-2">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-primary/70">
                <Wallet className="h-3 w-3" /> Total a pagar
              </p>
              <p className="font-mono text-[16px] font-semibold text-primary">{dinero(p.total)}</p>
            </div>
          </div>
          {detalle.excluidas.length > 0 && (
            <p className="shrink-0 border-b px-4 py-1.5 text-[10px] text-muted-foreground sm:px-5">
              No pagables por regla en este cálculo: {detalle.excluidas.map((x) => `${x.n} · ${MOTIVO_LABEL[x.motivo] ?? x.detalle}`).join('; ')}.
            </p>
          )}

          {/* Sub-pestañas internas: Cortes | Historial */}
          <NominaTabs
            cortesFiltrados={filtrados}
            total={empleados.length}
            filtroEstado={filtroEstado}
            setFiltroEstado={setFiltroEstado}
            onSelectCorte={(id) => setSelectedStaff(id)}
            zona={zona}
          />

          {/* Drawer de detalle del corte */}
          <Sheet open={!!selectedStaff} onOpenChange={(o) => { if (!o) setSelectedStaff(null); }}>
            <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
              {selectedStaff && (
                <CorteDetalle
                  key={`${p.id}-${selectedStaff}-${p.revision}`}
                  periodoId={p.id}
                  staffId={selectedStaff}
                  presentar={presentar}
                  onChanged={recargar}
                  periodosCorregibles={corregibles}
                  onPagar={(empleado, periodo) => setDialogo({ pagar: [empleado], periodo })}
                  onReversar={(pago, periodo) => setDialogo({ reversar: { pago, periodo } })}
                />
              )}
            </SheetContent>
          </Sheet>
        </>
      )}

      <AbrirPeriodoDialog open={dialogo === 'abrir'} onOpenChange={(o) => { if (!o) setDialogo(null); }} ultimoHasta={lista.data.ultimo_hasta} hoy={hoy}
        onSaved={(r) => { setPeriodoId(r.period_id); lista.reload(); }} />
      {p && (
        <>
          <TransicionDialog open={dialogo === 'reabrir'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy} conMotivo
            titulo={`Reabrir ${p.period_code}`} accion="Reabrir"
            descripcion="El periodo vuelve a abierto para recalcular o ajustar; la reapertura queda auditada con su motivo."
            onConfirm={(motivo) => transicion('reapertura', { motivo }, `${p.period_code} reabierto`)} />
          <TransicionDialog open={dialogo === 'aprobar'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy}
            titulo={`Aprobar ${p.period_code}`} accion="Aprobar periodo"
            descripcion={`Total ${dinero(p.total)} para ${p.empleados} empleado(s). Al aprobar, el periodo y sus líneas quedan inmutables y las participaciones pagables quedan liquidadas (una participación no se liquida dos veces). Si registraste ajustes de este periodo, lo aprueba otra persona.`}
            onConfirm={() => transicion('aprobacion', {}, `${p.period_code} aprobado`)} />
          {/* AUD-23: con ajustes de otra persona (o en tu ficha), cancelar deja una solicitud que autoriza otra persona. */}
          <TransicionDialog open={dialogo === 'cancelar'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy} conMotivo
            titulo={conAutorizacion ? `Solicitar la cancelación de ${p.period_code}` : `Cancelar ${p.period_code}`}
            accion={conAutorizacion ? 'Solicitar cancelación' : 'Cancelar periodo'}
            descripcion={conAutorizacion
              ? `El periodo tiene ${motivoAutorizacion}: la cancelación la autoriza otra persona que pueda aprobar la nómina. Queda tu solicitud con el motivo y el periodo en pausa (no se calcula, no se ajusta ni se envía a revisión) hasta que la autoricen o la retires. Al autorizarse, el periodo queda cancelado, sus ajustes no se pagan y se avisa a quienes los registraron.`
              : 'El periodo abierto queda cancelado: no se aprueba ni se paga y no cuenta para las fechas del siguiente. Sus participaciones quedan libres para el periodo correcto; sus ajustes no se pagan (regístralos de nuevo allí). Queda en la bitácora con el motivo.'}
            onConfirm={(motivo) => transicion('cancelacion', { motivo },
              (x) => (x.cancelacion === 'solicitada' ? `Cancelación de ${p.period_code} solicitada: la autoriza otra persona` : `${p.period_code} cancelado`))} />
          <TransicionDialog open={dialogo === 'autorizar-cancelacion'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy}
            titulo={`Autorizar la cancelación de ${p.period_code}`} accion="Autorizar cancelación"
            descripcion={`La pidió ${solicitud?.por ?? ''} con el motivo «${solicitud?.motivo ?? ''}». Al autorizar, el periodo queda cancelado: no se aprueba ni se paga, sus participaciones quedan libres para el periodo correcto y sus ${ajustesCancelacion?.total ?? 0} ajuste(s) no se pagan. Se avisa a quienes registraron esos ajustes, sin montos. ${quienAutoriza}`}
            onConfirm={() => transicion('cancelacion/autorizacion', {}, `${p.period_code} cancelado`)} />
          {/* AUD-29: otra persona que prepara la nómina rechaza la solicitud con motivo; el periodo sale de la pausa. */}
          <TransicionDialog open={dialogo === 'rechazar-cancelacion'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy} conMotivo
            titulo={`Rechazar la solicitud de cancelación de ${p.period_code}`} accion="Rechazar solicitud"
            descripcion={`La pidió ${solicitud?.por ?? ''} con el motivo «${solicitud?.motivo ?? ''}». Al rechazarla, el periodo sale de la pausa y sigue abierto (se calcula, se ajusta y se envía a revisión), sus ajustes se conservan y se avisa a quien la pidió. Tu motivo queda en la bitácora y a la vista en el periodo.`}
            onConfirm={(motivo) => transicion('cancelacion/rechazo', { motivo }, `Solicitud de cancelación de ${p.period_code} rechazada`)} />
          <TransicionDialog open={dialogo === 'retirar-cancelacion'} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy}
            titulo={`Retirar la solicitud de cancelación de ${p.period_code}`} accion="Retirar solicitud"
            descripcion="El periodo sale de la pausa y sigue abierto: se puede calcular, ajustar y enviar a revisión. El retiro queda en la bitácora."
            onConfirm={() => transicion('cancelacion/retiro', {}, `Solicitud de cancelación de ${p.period_code} retirada`)} />
          <TransicionDialog open={!!dialogo?.reversar} onOpenChange={(o) => { if (!o) setDialogo(null); }} busy={busy} conMotivo
            titulo={`Reversar el pago ${dialogo?.reversar?.pago?.folio ?? ''}`} accion="Reversar pago"
            descripcion={`${dialogo?.reversar?.pago?.nombre ?? ''} · ${dinero(dialogo?.reversar?.pago?.monto)}. El pago queda reversado (no se borra) y el corte vuelve a quedar pendiente de pago para registrar el correcto. Lo autoriza una persona distinta de quien registró el pago.`}
            onConfirm={reversar} />
          <PagoDialog open={!!dialogo?.pagar} onOpenChange={(o) => { if (!o) setDialogo(null); }} hoy={hoy}
            periodo={{ id: p.id, revision: dialogo?.periodo?.revision ?? p.revision, period_code: p.period_code, etiqueta: p.etiqueta }}
            empleados={dialogo?.pagar ?? []} onSaved={() => { setSelectedStaff(null); recargar(); }} />
        </>
      )}
    </div>
  );
};

// ── Sub-pestañas: Cortes por empleado / Historial de pagos ──
const NominaTabs = ({ cortesFiltrados, total, filtroEstado, setFiltroEstado, onSelectCorte, zona }) => {
  const [sub, setSub] = useState('cortes');
  const pagos = useApiQuery(sub === 'historial' ? '/nomina/pagos?limit=50' : null);
  const [mas, setMas] = useState({ items: [], cursor: null });
  useEffect(() => { setMas({ items: [], cursor: null }); }, [pagos.data]);
  const historial = [...(pagos.data?.items ?? []), ...mas.items];
  const cursor = mas.cursor ?? pagos.data?.next_cursor ?? null;
  const cargarMas = async () => {
    const r = await api(`/nomina/pagos?limit=50&cursor=${encodeURIComponent(cursor)}`);
    setMas((prev) => ({ items: [...prev.items, ...r.items], cursor: r.next_cursor ?? '' }));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" aria-label="Vistas de Nómina productiva" testId="barra-pestanas-nomina">
        <TabBtn active={sub === 'cortes'} onClick={() => setSub('cortes')} icon={Users} label="Cortes por empleado" count={cortesFiltrados.length} />
        <TabBtn active={sub === 'historial'} onClick={() => setSub('historial')} icon={HistoryIcon} label="Historial de pagos" count={pagos.data ? historial.length : undefined} />
      </BarraDesplazable>

      {sub === 'cortes' && (
        <>
          {/* Filtro por estado */}
          <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <span className="text-[11px] text-muted-foreground">Estado:</span>
            <Select value={filtroEstado} onValueChange={setFiltroEstado}>
              <SelectTrigger className="h-7 w-[160px] text-[11px]" aria-label="Estado del corte"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="pendiente">Pendiente</SelectItem>
                <SelectItem value="en-revision">En revisión</SelectItem>
                <SelectItem value="aprobado">Aprobado</SelectItem>
                <SelectItem value="pagado">Pagado</SelectItem>
                <SelectItem value="sin-pago">Sin pago (total ≤ 0)</SelectItem>
              </SelectContent>
            </Select>
            <span className="ml-auto text-[11px] text-muted-foreground">
              {cortesFiltrados.length} de {total} cortes
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {cortesFiltrados.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Ningún corte para este filtro"
                description="Ajusta el estado o el periodo; un periodo sin calcular aún no tiene cortes."
              />
            ) : (
              <div className="divide-y">
                {cortesFiltrados.map((c) => (
                  <button
                    key={c.staff_id}
                    onClick={() => onSelectCorte(c.staff_id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30 sm:px-5"
                    data-testid={`corte-${c.codigo}`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {(c.nombre || '?').split(' ').map((s) => s[0]).slice(0, 2).join('')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">{c.nombre}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {c.puesto || c.codigo} · {c.trabajos} trabajo(s){c.ajustes_registrados ? ` · ${c.ajustes_registrados} ajuste(s)` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <EstadoBadge meta={ESTADO_CORTE[c.estado]} />
                      <span className={cn('font-mono text-[13px] font-semibold', signo(c.total) < 0 ? 'text-red-700' : 'text-foreground')}>{dinero(c.total)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {sub === 'historial' && (
        <div className="min-h-0 flex-1 overflow-auto">
          {!pagos.data ? (
            pagos.error ? <ErrorState description={describeError(pagos.error)} onRetry={pagos.reload} /> : <LoadingState label="Cargando historial…" />
          ) : historial.length === 0 ? (
            <EmptyState icon={HistoryIcon} title="Sin pagos registrados" description="Los pagos de periodos aprobados aparecerán aquí como historial." />
          ) : (
            <div className="divide-y">
              {historial.map((x) => (
                <div key={x.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[12px] font-medium text-foreground">{x.folio}</p>
                    <p className="text-[11px] text-muted-foreground">{x.empleado} · {x.periodo} ({x.period_code})</p>
                    <p className="text-[10px] text-muted-foreground">
                      {fecha(x.fecha)} · {METODO_PAGO[x.metodo] ?? x.metodo}{x.referencia ? ` · ${x.referencia}` : ''} · aprobó {x.aprobado_por ?? '—'} · registró {x.registrado_por} ({fechaHora(x.registrado_en, zona)})
                    </p>
                    {x.reversado && (
                      <p className="text-[10px] text-muted-foreground">Reversado por {x.reversado.por} ({fechaHora(x.reversado.en, zona)}): {x.reversado.motivo}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {x.reversado ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" /> Reversado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Pagado
                      </span>
                    )}
                    <span className={cn('font-mono text-[13px] font-semibold', x.reversado ? 'text-muted-foreground line-through' : 'text-foreground')}>{dinero(x.monto)}</span>
                  </div>
                </div>
              ))}
              {cursor && (
                <div className="p-3 text-center">
                  <Button variant="outline" size="sm" className="h-8 text-xs" onClick={cargarMas}>Cargar más</Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const TabBtn = ({ active, onClick, icon: Icon, label, count }) => (
  <button
    onClick={onClick}
    data-activa={active ? 'true' : undefined}
    className={cn(
      'relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
      active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
    )}
  >
    <Icon className="h-4 w-4" strokeWidth={1.9} />
    {label}
    {typeof count === 'number' && (
      <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold', active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
        {count}
      </span>
    )}
    {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
  </button>
);

export default NominaProductiva;
