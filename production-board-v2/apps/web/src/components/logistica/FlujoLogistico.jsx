import { useState } from 'react';
import { ArrowRight, Inbox, Truck, PackageCheck, Radar, Clock, AlertTriangle, CalendarDays } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { fmtHours, fmtMin } from '@/lib/flow';
import { useApiQuery } from '@/lib/useApi';
import { useEntorno } from '@/lib/session';
import { FlowKpi, SectionHeader, FlowNote, SlaChip, TONE } from '@/components/flow/shared';
import { Badge, DotBadge, VistaApi, NoDisponible, hora, useLogistica } from './shared';
import { RECOLECCION_ESTADOS } from './constantes';

// ── Flujo logístico y entregas ────────────────────────────────────────────────────
// Entrada → Recolección → Entrega → Seguimiento, con hechos del servidor: UP en Escaneo/Recepción, recolecciones
// registradas, UP listas y despachos en curso. Sin GPS: la ETA = salida registrada (o ventana) + tránsito por zona de la
// configuración `logistica.transito`; el riesgo compara la ETA con la fecha compromiso de la orden.

const TRK_ESTADO = {
  listo: { label: 'Listo para salir', tone: 'slate' },
  en_ruta: { label: 'En ruta', tone: 'blue' },
  parcial: { label: 'Entrega parcial', tone: 'violet' },
  incidencia: { label: 'Incidencia', tone: 'red' },
};

const Stage = ({ icon: Icon, label, count, sub, tone = 'sky', last }) => (
  <>
    <div className={cn('flex min-w-[150px] flex-1 items-center gap-3 rounded-xl border bg-card px-3.5 py-3', TONE[tone].border)}>
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border', TONE[tone].bg, TONE[tone].border, TONE[tone].text)}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
        <p className="font-mono text-xl font-semibold leading-tight tabular-nums">{count}</p>
        <p className="truncate text-[10px] text-muted-foreground">{sub}</p>
      </div>
    </div>
    {!last && <ArrowRight className="hidden h-4 w-4 shrink-0 text-muted-foreground md:block" aria-hidden="true" />}
  </>
);

const riesgo = (t) => (t.vencida ? 'incumplido' : t.impacto ? 'en-riesgo' : t.impacto === false ? 'ok' : null);

// Nota de configuración del flujo. El tránsito y el umbral de riesgo son configuración del laboratorio; que la semilla trae
// valores de ejemplo solo se dice en desarrollo: una instalación real no tiene semilla (R11 de la revisión de la etapa 3).
export function NotaFlujoLogistico() {
  const entorno = useEntorno();
  return (
    <FlowNote>
      <NoDisponible>Rastreo GPS y mapas: no disponibles en este entorno</NoDisponible>{' '}
      El tránsito y el umbral de riesgo son configuración del laboratorio (logistica.transito, logistica.alertas
      {entorno === 'desarrollo' && '; valores de ejemplo en la semilla'}).
    </FlowNote>
  );
}

const FlujoLogistico = () => {
  const { today, navegar } = useLogistica();
  const [fecha, setFecha] = useState(today ?? '');
  const query = useApiQuery(`/logistica/flujo${fecha ? `?fecha=${fecha}` : ''}`);

  return (
    <VistaApi query={query} label="Cargando flujo y entregas…" restrictedTitle="Flujo logístico restringido">
      {(d) => (
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <SectionHeader title="Flujo logístico y entregas"
              description="Entrada → Recolección → Entrega → Seguimiento · Unidades de Producción y envíos registrados en el servidor" />
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Recolecciones del
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-8 w-[150px] text-xs" aria-label="Fecha" data-testid="flujo-fecha" />
            </label>
          </div>

          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <Stage icon={Inbox} label="Entrada" count={d.kpis.en_entrada} sub="UP en Escaneo / Recepción" tone="sky" />
            <Stage icon={Truck} label="Recolección" count={d.kpis.recolecciones_pendientes} sub={`${d.recolecciones.length} programadas el ${d.fecha}`} tone="violet" />
            <Stage icon={PackageCheck} label="Entrega" count={d.listas_para_entrega} sub={`${d.entregadas.total} UP entregadas (${d.entregadas.logistica} por Logística)`} tone="emerald" />
            <Stage icon={Radar} label="Seguimiento" count={d.kpis.en_ruta} sub="envíos en ruta ahora" tone={d.kpis.con_riesgo > 0 ? 'amber' : 'slate'} last />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <FlowKpi label="En entrada" value={d.kpis.en_entrada} sub="casos físicos por digitalizar" icon={Inbox} />
            <FlowKpi label="Pendientes de recolección" value={d.kpis.recolecciones_pendientes} sub={`${d.kpis.casos_esperados} casos esperados`} icon={Truck} />
            <FlowKpi label="En ruta" value={d.kpis.en_ruta} sub={`${d.kpis.con_seguimiento} con seguimiento`} icon={Radar} />
            <FlowKpi label="Tiempo tránsito prom." value={d.kpis.transito_promedio_min == null ? '—' : fmtMin(d.kpis.transito_promedio_min)}
              sub={d.transito_configurado ? 'estimado por zona (configuración)' : 'tránsito sin configurar'} icon={Clock} />
            <FlowKpi label="Entregas con riesgo de entrega" value={d.kpis.con_riesgo}
              sub={d.riesgo_configurado ? `ETA a menos de ${d.umbral_riesgo_horas} h del compromiso` : 'umbral sin configurar'} icon={AlertTriangle} tone={d.kpis.con_riesgo > 0 ? 'red' : 'emerald'} />
          </div>

          <div className="grid gap-3 xl:grid-cols-5">
            <div className="rounded-xl border bg-card xl:col-span-2">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div>
                  <p className="text-[12px] font-semibold">Recolección · ventanas programadas</p>
                  <p className="text-[11px] text-muted-foreground">Impresiones y modelos que entran al laboratorio</p>
                </div>
                <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => navegar('recepcion')}>Gestionar <ArrowRight className="ml-1 h-3 w-3" /></Button>
              </div>
              {d.recolecciones.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">Sin recolecciones programadas para esta fecha.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-[11px]">Clínica</TableHead>
                      <TableHead className="text-[11px]">Ventana</TableHead>
                      <TableHead className="text-[11px]">Mensajero</TableHead>
                      <TableHead className="text-right text-[11px]">Casos</TableHead>
                      <TableHead className="text-[11px]">Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.recolecciones.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="py-2 text-[12px]">
                          <p className="font-medium leading-tight">{r.origin_name}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">{r.code}</p>
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px]">{r.window_start ? `${r.window_start}–${r.window_end}` : '—'}</TableCell>
                        <TableCell className="py-2 text-[11px]">{r.courier || <span className="text-amber-700">Por confirmar</span>}</TableCell>
                        <TableCell className="py-2 text-right font-mono text-[12px] tabular-nums">{r.received_cases ?? r.collected_cases ?? r.expected_cases ?? '—'}</TableCell>
                        <TableCell className="py-2"><DotBadge tone={RECOLECCION_ESTADOS[r.status]?.tone}>{RECOLECCION_ESTADOS[r.status]?.label ?? r.status}</DotBadge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            <div className="rounded-xl border bg-card xl:col-span-3">
              <div className="border-b px-4 py-3">
                <p className="text-[12px] font-semibold">Seguimiento · envíos en rutas publicadas o en curso</p>
                <p className="text-[11px] text-muted-foreground">Salida registrada, tránsito estimado por zona, ETA y riesgo sobre la fecha compromiso</p>
              </div>
              {d.seguimiento.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">No hay envíos en rutas publicadas ni en curso.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-[11px]">Seguimiento</TableHead>
                      <TableHead className="text-[11px]">UP · Orden</TableHead>
                      <TableHead className="text-[11px]">Mensajero · Zona</TableHead>
                      <TableHead className="text-[11px]">Estado</TableHead>
                      <TableHead className="text-right text-[11px]">Tránsito</TableHead>
                      <TableHead className="text-right text-[11px]">ETA</TableHead>
                      <TableHead className="text-[11px]">Riesgo de Entrega</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.seguimiento.map((t) => (
                      <TableRow key={t.shipment_id} className={cn(t.impacto && 'bg-amber-50/40')}>
                        <TableCell className="py-2 font-mono text-[11px] font-semibold">
                          {t.dispatch_code ?? t.shipment_code}
                          <p className="font-sans text-[10px] font-normal text-muted-foreground">{t.route_code}</p>
                        </TableCell>
                        <TableCell className="py-2">
                          {(t.units ?? []).map((u) => (
                            <p key={u.unit_code} className="text-[11px] leading-tight"><span className="font-mono font-semibold">{u.unit_code}</span> · {u.work_name}<span className="block font-mono text-[10px] text-muted-foreground">{u.folio}</span></p>
                          ))}
                          <p className="text-[10px] text-muted-foreground">{t.destination_name}</p>
                        </TableCell>
                        <TableCell className="py-2 text-[11px]"><p>{t.courier}</p><p className="text-muted-foreground">{t.zone_code ? `Zona ${t.zone_code}` : 'Sin zona'}</p></TableCell>
                        <TableCell className="py-2"><DotBadge tone={TRK_ESTADO[t.estado].tone}>{TRK_ESTADO[t.estado].label}</DotBadge></TableCell>
                        <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums">{t.transito_min == null ? '—' : fmtMin(t.transito_min)}</TableCell>
                        <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums">{t.eta ? hora(t.eta) : '—'}</TableCell>
                        <TableCell className="py-2">
                          <div className="flex flex-col items-start gap-1">
                            {riesgo(t) && <SlaChip sla={riesgo(t)} />}
                            {t.buffer_h != null && (
                              <span className={cn('font-mono text-[10px]', t.buffer_h < 0 ? 'text-red-700' : 'text-muted-foreground')}>
                                buffer {t.buffer_h < 0 ? '−' : ''}{fmtHours(Math.abs(t.buffer_h))}
                              </span>
                            )}
                            {t.due_date ? <span className="text-[10px] text-muted-foreground">Fecha compromiso {t.due_date}</span> : <span className="text-[10px] text-muted-foreground">Sin fecha compromiso</span>}
                            {t.impacto && !t.vencida && <Badge tone="amber">Tránsito consume buffer</Badge>}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>

          <div className="rounded-xl border bg-card">
            <div className="border-b px-4 py-3">
              <p className="text-[12px] font-semibold">Entrada · casos físicos en Escaneo / Recepción</p>
              <p className="text-[11px] text-muted-foreground">Lo que ya llegó al laboratorio y aún no entra a Diseño</p>
            </div>
            <div className="flex flex-wrap gap-2 px-4 py-3">
              {d.entrada.length === 0 && <p className="text-xs text-muted-foreground">Sin casos en entrada.</p>}
              {d.entrada.map((u) => (
                <span key={u.unit_id} className="inline-flex items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-[11px]">
                  <span className="font-mono font-semibold">{u.unit_code}</span>
                  <span className="text-muted-foreground">{u.work_name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{u.folio} · {u.station_label}</span>
                  {u.vencida && <SlaChip sla="incumplido" />}
                </span>
              ))}
            </div>
          </div>

          <NotaFlujoLogistico />
        </div>
      )}
    </VistaApi>
  );
};

export default FlujoLogistico;
