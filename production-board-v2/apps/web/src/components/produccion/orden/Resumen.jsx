import { SEDES_ACTIVAS } from '@/lib/sedes';
import {
  ChevronRight,
  MessageCircle,
  Lock,
  StickyNote,
  FileCheck2,
  ArrowRight,
  ShieldAlert,
  Ban,
  Package,
  Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { ESTADOS_GENERALES, CATEGORIES } from '@/lib/orderConfig';
import { TONE_BADGE, TONE_DOT, fmtFecha, fmtFechaHora } from '@/lib/calidad';
import { formatCurrency } from '@/lib/format';
import { stationLabel, categoriaDeLinea } from '@/lib/flow';
import { AccionesOrden } from '@/components/ordenes/AccionesOrden';
import { imprimirEtiquetasUnidad } from '@/components/produccion/imprimirEtiqueta';
import { textoTrabajosEnviado } from '../../../../../../shared/captura-textos-elementos.mjs';

const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

const REVISION = {
  en_revision: { label: 'En revisión del laboratorio', tone: 'amber' },
  requiere_correccion: { label: 'Requiere corrección', tone: 'orange' },
  revisada_conforme: { label: 'Revisada y aprobada', tone: 'emerald' },
};

const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground" title={typeof value === 'string' ? value : undefined}>{value || '—'}</dd>
  </div>
);

// Etapas reales: revisión → producción (UP en flujo / listas) → entrega.
const Pipeline = ({ d }) => {
  const rev = REVISION[d.review_status] || REVISION.en_revision;
  // Una unidad cancelada no cuenta como terminada ni como pendiente de entrega: se cuentan solo las vigentes y las canceladas
  // se dicen aparte (una orden cancelada con su unidad en Recepción decía «1/1 UP terminadas» en verde).
  const canceladas = d.units_cancelled ?? 0;
  const vigentes = (d.units_total ?? 0) - canceladas;
  const textoCanceladas = canceladas ? `${canceladas} UP cancelada${canceladas === 1 ? '' : 's'}` : '';
  const prodDone = vigentes > 0 && d.units_in_flow === 0;
  const steps = [
    { label: 'Revisión', sub: rev.label, done: d.review_status === 'revisada_conforme', rejected: d.review_status === 'requiere_correccion', tone: rev.tone },
    { label: 'Producción', sub: vigentes > 0 ? [`${vigentes - d.units_in_flow}/${vigentes} UP terminadas`, textoCanceladas].filter(Boolean).join(' · ')
      : textoCanceladas || 'Sin incorporar', done: prodDone, tone: 'teal' },
    { label: 'Entrega', sub: vigentes > 0 ? `${d.units_delivered}/${vigentes} entregadas` : canceladas ? 'No aplica' : 'Pendiente', done: Boolean(d.delivered_at), tone: 'emerald' },
  ];
  return (
    <div className="flex items-stretch gap-2">
      {steps.map((s, i) => (
        <div key={s.label} className="flex flex-1 items-stretch gap-2">
          <div className={cn('flex flex-1 flex-col rounded-lg border px-3 py-2', s.rejected ? 'border-red-200 bg-red-50' : s.done ? 'border-emerald-200 bg-emerald-50' : 'border-border bg-muted/40')}>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(s.tone))} /> {s.label}
            </span>
            <span className={cn('mt-0.5 text-xs font-medium', s.rejected ? 'text-red-700' : s.done ? 'text-emerald-700' : 'text-foreground/80')}>{s.sub}</span>
          </div>
          {i < steps.length - 1 && <ChevronRight className="my-auto h-4 w-4 shrink-0 text-muted-foreground" />}
        </div>
      ))}
    </div>
  );
};

const Resumen = ({ detalle: d, orden, onGoTab, onChanged, onEntregar }) => {
  // Etiqueta para el escáner de estación: solo folio y trabajo, sin paciente ni dentista.
  const datosEtiqueta = (u) => ({ code: u.code, folio: d.folio, trabajo: (d.works || []).find((w) => w.work_id === u.work_id)?.name });
  const etiquetables = (d.units || []).filter((u) => u.status !== 'entregada' && u.status !== 'cancelada');
  const eg = ESTADOS_GENERALES[d.estado_general];
  const ultimaRevision = d.reviews?.at(-1);
  const nextAction = (() => {
    if (d.cancellation) return { label: 'Orden cancelada: ya no admite cambios', tone: 'slate' };
    if (d.review_status === 'requiere_correccion') return { label: 'Corregir la captura según las observaciones de revisión', tone: 'red' };
    if (d.review_status === 'en_revision') return { label: 'Revisión del laboratorio pendiente', tone: 'amber' };
    if (!d.units_total) return { label: 'Aprobada: incorporar a producción', tone: 'blue' };
    if (d.units_in_flow > 0) return { label: `${d.units_in_flow} UP en flujo de producción`, tone: 'blue' };
    if (d.units_ready > 0) return { label: `${d.units_ready} UP listas: coordinar entrega`, tone: 'emerald' };
    if (d.delivered_at) return { label: 'Orden entregada', tone: 'emerald' };
    return { label: 'Revisar estado de la orden', tone: 'slate' };
  })();
  const economia = d.economy?.visible ? d.economy : null;
  const indicators = [
    { key: 'notas', icon: StickyNote, label: 'Notas abiertas', value: d.counts?.notes ?? 0, tone: 'blue', tab: 'notas' },
    { key: 'archivos', icon: FileCheck2, label: 'Archivos', value: d.counts?.files ?? 0, tone: 'amber', tab: 'archivos' },
  ];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <Pipeline d={d} />
      {orden && (
        <div className="mt-3"><AccionesOrden order={orden} onChanged={onChanged} onEntregar={onEntregar} /></div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        <Field label="Estado general" value={eg?.label} />
        <Field label="Trabajos" value={(d.works || []).map((w) => `${w.name}${Number(w.quantity) > 1 ? ` × ${Number(w.quantity)}` : ''}`).join(' + ')} />
        <Field label="Línea" value={CATEGORIES[categoriaDeLinea(d.works?.[0]?.line_code)]?.label} />
        <Field label="Paciente" value={d.patient_reference} />
        <Field label="Dentista" value={d.dentist_name} />
        <Field label="Cliente responsable" value={d.customer_name} />
        <Field label="Ingreso" value={fmtFechaHora(d.submitted_at)} />
        <Field label="Fecha deseada" value={d.requested_due_date ? fmtFecha(d.requested_due_date) : 'Sin fecha'} />
        <Field label="Fecha compromiso" value={d.committed_due_date ? fmtFecha(d.committed_due_date) : 'Se confirma al aprobar'} />
        {SEDES_ACTIVAS && <Field label="Sede" value={d.site_name} />}
        <Field label="Materiales" value={{ 'sin-demanda': 'Sin demanda de material', 'por-reservar': 'Se reserva al aprobar',
          'demanda-pendiente': 'Demanda en proceso o en cuarentena (Inventarios aún no la reserva)', reservado: 'Reservado', incompleto: 'Faltante',
          surtido: 'Entregado a producción', consumido: 'Consumido' }[d.materials_status]} />
        {economia && <Field label="Importe" value={economia.amount != null ? `${formatCurrency(Number(economia.amount))}${economia.charge_folio ? ` · ${economia.charge_folio}` : ''}` : 'Se congela al aprobar'} />}
        {economia && <Field label="Saldo" value={economia.balance != null ? `${formatCurrency(Number(economia.balance))} · vence ${economia.due_date ? fmtFecha(economia.due_date) : '—'}` : '—'} />}
      </dl>

      {d.cancellation && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs text-slate-700" data-testid="orden-cancelada">
          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div>
            <p className="font-medium">Cancelada · {d.cancellation.actor ?? '—'} · {fmtFechaHora(d.cancellation.at)}</p>
            <p className="mt-0.5">{d.cancellation.reason}</p>
            <p className="mt-0.5 text-[11px] text-slate-600">Sus reservas se liberaron y lo entregado quedó por resolver en Almacén.</p>
          </div>
        </div>
      )}

      {/* D1 (David, 2026-10-04): antes de aprobar, la demanda congelada se muestra sin comprometer existencia. */}
      {d.materials_status === 'por-reservar' && d.demand?.length > 0 && (
        <div className="mt-4 rounded-lg border px-3 py-2 text-xs" data-testid="demanda-por-reservar">
          <p className="flex items-center gap-1.5 font-medium"><Package className="h-3.5 w-3.5" /> Demanda de material · se reserva al aprobar</p>
          <ul className="mt-1 grid gap-0.5">
            {d.demand.map((x) => (
              <li key={`${x.work_id}-${x.sku_code}`} className="flex gap-2">
                <span className="text-muted-foreground">Trabajo {x.position}</span>
                <span className="font-mono">{x.sku_code}</span>
                <span className="truncate text-muted-foreground">{x.sku_name}</span>
                <span className="ml-auto tabular-nums">{x.quantity.replace(/\.?0+$/, '')} {x.unit}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* HR-1: lo que dejó la clínica es logístico, no clínico; Logística registra si se regresa o va en el trabajo. */}
      {d.material_dejado?.length > 0 && (
        <div className="mt-4 rounded-lg border px-3 py-2 text-xs" data-testid="material-dejado">
          <p className="flex items-center gap-1.5 font-medium"><Package className="h-3.5 w-3.5" /> Lo que deja la clínica</p>
          <ul className="mt-1 grid gap-0.5">
            {d.material_dejado.map((p) => (
              <li key={p.item_no} className="flex gap-2" data-testid="material-dejado-pieza">
                <span>{p.other_text ? `${p.label} (${p.other_text})` : p.label}{textoTrabajosEnviado(p.trabajos)}</span>
                <span className="ml-auto text-muted-foreground" data-testid="material-dejado-destino">
                  {p.outcome === 'regresa' ? 'Se regresa' : p.outcome === 'va_en_trabajo' ? 'Va en el trabajo' : 'Sin registrar'}{p.corregido ? ' · corregido' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {ultimaRevision && (
        <div className={cn('mt-4 rounded-lg border px-3 py-2 text-xs', ultimaRevision.outcome === 'conforme' ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/60')}>
          <p className="font-medium">{ultimaRevision.outcome === 'conforme' ? 'Aprobada' : 'Requiere corrección'} · {ultimaRevision.actor} · {fmtFechaHora(ultimaRevision.at)}</p>
          {ultimaRevision.observations && <p className="mt-0.5 text-muted-foreground">{ultimaRevision.observations}</p>}
        </div>
      )}

      {d.units?.length > 0 && (
        <>
          <Separator className="my-4" />
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Unidades de Producción · {d.units.length}</h3>
            {etiquetables.length > 1 && (
              <Button variant="outline" size="sm" className="ml-auto h-7 text-xs" data-testid="etiquetas-ups" onClick={() => imprimirEtiquetasUnidad(etiquetables.map(datosEtiqueta))}>
                <Printer className="h-3.5 w-3.5" /> Etiquetas ({etiquetables.length})
              </Button>
            )}
          </div>
          <ul className="mt-2 divide-y rounded-lg border">
            {d.units.map((u) => (
              <li key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-xs">
                <span className="font-mono font-semibold">{u.code}</span>
                <span className="text-muted-foreground">{u.route_code} v{u.route_version}</span>
                <span className="ml-auto">{u.status === 'entregada' ? 'Entregada' : u.status === 'cancelada' ? `Cancelada (estaba en ${stationLabel(u.station_code)})` : u.status === 'lista' ? 'Lista para entrega' : stationLabel(u.station_code)}</span>
                <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px]', u.quality_status === 'aprobada' ? toneBadge('emerald') : u.quality_status === 'rechazada' ? toneBadge('red') : toneBadge('slate'))}>
                  Calidad {u.quality_status}
                </span>
                {u.status !== 'entregada' && u.status !== 'cancelada' && (
                  <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" aria-label={`Imprimir etiqueta de ${u.code}`} data-testid="etiqueta-up" onClick={() => imprimirEtiquetasUnidad([datosEtiqueta(u)])}>
                    <Printer className="h-3.5 w-3.5" /> Etiqueta
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {d.deliveries?.length > 0 && (
        <div className="mt-3 rounded-lg border px-3 py-2 text-xs">
          {d.deliveries.map((x) => (
            <p key={x.id}>Entrega {fmtFechaHora(x.delivered_at)} · recibe {x.received_by} · {x.units?.join(', ')} · registró {x.actor} ({x.source === 'logistica' ? 'Logística' : 'Tablero'})</p>
          ))}
        </div>
      )}

      <Separator className="my-4" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {indicators.map((it) => (
          <button key={it.key} onClick={() => onGoTab(it.tab)}
            className={cn('flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-left transition-colors', it.value > 0 ? 'border-border hover:border-primary/40' : 'border-border opacity-70')}>
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md border', toneBadge(it.tone))}><it.icon className="h-4 w-4" /></span>
            <span className="min-w-0">
              <span className="block text-lg font-bold leading-none tabular-nums text-foreground">{it.value}</span>
              <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">{it.label}</span>
            </span>
          </button>
        ))}
      </div>

      <Separator className="my-4" />
      <div className={cn('flex items-start gap-2.5 rounded-lg border px-3 py-2.5', toneBadge(nextAction.tone))}>
        <ArrowRight className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="text-xs font-semibold">Qué sigue</p>
          <p className="mt-0.5 text-[12px]">{nextAction.label}</p>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Detalle clínico de la captura (dientes, colores, instrucciones): su política de lectura interna está pendiente de decisión, por eso no se muestra aquí. Hoy solo el dentista que la solicitó puede consultarla en su captura; el personal del laboratorio no tiene esa lectura.</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2 rounded-md border border-violet-200 bg-violet-50/50 px-3 py-2 text-[11px] text-violet-700">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Las notas internas son privadas del laboratorio y no se exponen al dentista.</span>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5 bg-card" onClick={() => onGoTab?.('chat')}>
          <MessageCircle className="h-4 w-4" /> Chat con el dentista
        </Button>
      </div>
    </div>
  );
};

export default Resumen;
