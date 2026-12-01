import { Building2, Stethoscope, TrendingUp, AlertTriangle, UserPlus, PauseCircle, Wallet, Activity, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CLINICA_ESTADO, ESPECIALIDADES, NOTA_GOBIERNO } from './catalogos';
import { QueryState, ClinicaEstadoBadge, SegmentoBadge, EspecialidadBadge, money, Restringido } from './shared';
import { severidadMeta } from './Secciones';

const TONE_TILE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-600',
  blue: 'border-blue-200 bg-blue-50 text-blue-600',
  red: 'border-red-200 bg-red-50 text-red-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-600',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
};

const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate', onClick }) => (
  <button type="button" onClick={onClick} className="group flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40">
    <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', TONE_TILE[tone] || TONE_TILE.slate)}>
      <Icon className="h-4 w-4" strokeWidth={1.8} />
    </span>
    <p className="mt-3 text-xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>}
  </button>
);

const Resumen = ({ query, onNavigateTab, onOpenDoctor, onOpenClinica }) => (
  <QueryState query={query} loadingLabel="Cargando resumen…">
    {(m) => {
      const porEstado = m.clinicas.por_estado;
      const esp = m.especialidades.filter((x) => x.n > 0);
      const maxEsp = Math.max(...esp.map((x) => x.n), 1);
      const alertasRiesgo = m.riesgo.doctores.length + m.riesgo.clientes.length;
      return (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-blue-800">
            <Activity className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Gobierno del módulo Dentistas</p>
              <p className="mt-0.5 text-blue-800/80">
                Dentistas gobierna identidad comercial, relación, preferencias e historial visible. Los saldos, pagos y estados de cuenta los gobierna
                Finanzas; la creación y detalle operativo de órdenes, Órdenes de trabajo; el avance productivo, Producción. Cifras al {m.today}.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={Building2} label="Clínicas registradas" value={m.clinicas.total} tone="blue" sub={`${porEstado.activo.n} activas`} onClick={() => onNavigateTab?.('clinicas')} />
            <StatCard icon={Stethoscope} label="Doctores registrados" value={m.doctores.total} tone="violet" sub={`${m.doctores.en_clinicas_activas} en clínicas activas · ${m.doctores.independientes} independientes`} onClick={() => onNavigateTab?.('doctores')} />
            {m.laboratorios > 0 && <StatCard icon={Building2} label="Laboratorios" value={m.laboratorios} tone="blue" sub="Solo etiqueta del cliente, sin portal" onClick={() => onNavigateTab?.('clinicas')} />}
            <StatCard icon={UserPlus} label="Prospectos" value={porEstado.prospecto.n} tone="teal" sub="Clínicas en prospección" onClick={() => onNavigateTab?.('clinicas')} />
            <StatCard icon={PauseCircle} label="Suspendidas" value={porEstado.suspendido.n} tone="red" sub="Estado comercial suspendido" onClick={() => onNavigateTab?.('clinicas')} />
            <StatCard icon={Activity} label="Órdenes activas" value={m.ordenes.activas} tone="amber" sub={`${m.ordenes.activas_clinicas} de clínicas · ${m.ordenes.activas_independientes} de independientes`} onClick={() => onNavigateTab?.('historial')} />
            {/* AUD-25: cargos y notas de crédito del año, cada uno en su fecha; las canceladas del año, aparte: las de antes de producción
                fuera y las de en producción dentro, por su neto (AUD-37). */}
            <StatCard icon={TrendingUp} label="Facturación del año" value={m.economia.visible ? money(m.economia.facturado_anio) : <Restringido className="text-sm" />} tone="emerald"
              sub={m.economia.visible ? `Cargos menos notas de crédito, cada uno en su fecha · fuera: ${m.economia.canceladas_anio.ordenes} cancelada(s) antes de producción, ${money(m.economia.canceladas_anio.importe)}`
                + ` · dentro: ${m.economia.canceladas_en_produccion_anio.ordenes} cancelada(s) en producción, ${money(m.economia.canceladas_en_produccion_anio.neto)} neto`
                : 'Cargos de CxC menos notas de crédito'} onClick={() => onNavigateTab?.('estadisticas')} />
            {/* AUD-73: el vencido no cuenta lo por decidir (orden cancelada antes de producción con saldo); su parte vencida va aparte,
                como en el Resumen de Finanzas. */}
            <StatCard icon={Wallet} label="Saldo por cobrar" value={m.economia.visible ? money(m.economia.saldo) : <Restringido className="text-sm" />} tone="amber"
              sub={m.economia.visible ? `Vencido ${money(m.economia.vencido)}${m.economia.vencido_por_decidir?.cargos > 0
                ? ` · aparte, ${m.economia.vencido_por_decidir.etiqueta.toLowerCase()}: ${money(m.economia.vencido_por_decidir.monto)} vencido` : ''}`
                : 'Requiere permiso de economía'} onClick={() => onNavigateTab?.('cuenta')} />
            <StatCard icon={AlertTriangle} label="Doctores en riesgo" value={m.doctores.en_riesgo} tone="red" sub={`${m.conteos.alertas_abiertas} alertas abiertas`} onClick={() => onNavigateTab?.('doctores')} />
          </div>

          <div className="mt-5 flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 sm:flex-row sm:items-center">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700"><Building2 className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-sky-900">Clínica como cuenta matriz</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-sky-800/80">
                Una clínica es cliente responsable de las órdenes de los dentistas que trabajan para ella. Su portal se ofrece por ahora como vista previa
                interna del laboratorio (sin acceso externo); la clínica nunca ve costos internos, márgenes, pagos internos ni notas privadas.
              </p>
            </div>
            <button type="button" onClick={() => onNavigateTab?.('clinicas')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-300 bg-card px-3 py-2 text-[12px] font-medium text-sky-700 transition-colors hover:bg-sky-100">
              Gestionar clínicas <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-card">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div className="flex items-center gap-2"><Stethoscope className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Doctores por especialidad</h2></div>
              </div>
              <div className="space-y-2.5 p-4">
                {esp.length === 0 && <p className="text-[11px] text-muted-foreground">Sin doctores registrados.</p>}
                {esp.map((x) => (
                  <div key={x.especialidad} className="flex items-center gap-2.5">
                    <span className="w-40 shrink-0 truncate text-[12px] text-muted-foreground">{ESPECIALIDADES[x.especialidad] ?? 'Sin especialidad'}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(10, (x.n / maxEsp) * 100)}%` }} />
                    </div>
                    <span className="w-5 shrink-0 text-right font-mono text-[12px] font-semibold">{x.n}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-card">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">{m.economia.visible ? 'Top doctores por facturación (año)' : 'Top doctores por órdenes (año)'}</h2></div>
                <button type="button" onClick={() => onNavigateTab?.('estadisticas')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver estadísticas <ArrowRight className="h-3 w-3" /></button>
              </div>
              <div className="divide-y">
                {m.top_doctores.map((d, i) => (
                  <button key={d.id} type="button" onClick={() => onOpenDoctor?.(d.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/20">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[11px] font-semibold text-muted-foreground">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">{d.nombre}</p>
                      <div className="mt-0.5 flex items-center gap-1.5"><EspecialidadBadge especialidad={d.especialidad} /></div>
                    </div>
                    <div className="shrink-0 text-right">
                      {m.economia.visible && <p className="font-mono text-[12px] font-semibold tabular-nums">{money(d.facturado_anio)}</p>}
                      <p className="text-[10px] text-muted-foreground">{d.ordenes_anio} órdenes</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Clínicas por estado</h2></div>
              <button type="button" onClick={() => onNavigateTab?.('clinicas')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver directorio <ArrowRight className="h-3 w-3" /></button>
            </div>
            <div className="grid gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-2 lg:grid-cols-4">
              {Object.keys(CLINICA_ESTADO).map((key) => (
                <div key={key} className="bg-card p-4">
                  <div className="flex items-center justify-between"><ClinicaEstadoBadge estado={key} /><span className="font-mono text-lg font-bold tabular-nums">{porEstado[key].n}</span></div>
                  <ul className="mt-3 space-y-1.5">
                    {porEstado[key].nombres.map((n) => <li key={n} className="truncate text-[11px] text-muted-foreground">{n}</li>)}
                    {porEstado[key].n === 0 && <li className="text-[11px] text-muted-foreground">Sin clínicas</li>}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-red-700" /><h2 className="text-sm font-semibold">En riesgo o con alertas abiertas</h2></div>
              <button type="button" onClick={() => onNavigateTab?.('notas')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver notas y alertas <ArrowRight className="h-3 w-3" /></button>
            </div>
            <div className="divide-y">
              {alertasRiesgo === 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">Sin doctores en riesgo ni alertas abiertas.</p>}
              {m.riesgo.doctores.map((d) => (
                <button key={d.id} type="button" onClick={() => onOpenDoctor?.(d.id)} className="block w-full px-4 py-3 text-left hover:bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-medium text-foreground"><Stethoscope className="mr-1 inline h-3.5 w-3.5 text-violet-600" />{d.nombre}</p>
                    <SegmentoBadge segmento={d.segmento} />
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {d.alertas.map((a) => (
                      <li key={a.id} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                        <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', severidadMeta(a.severidad).dot)} /><span>{a.texto}</span>
                      </li>
                    ))}
                    {d.alertas.length === 0 && <li className="text-[11px] text-muted-foreground">Clasificado «en riesgo» (sin alertas abiertas).</li>}
                  </ul>
                </button>
              ))}
              {m.riesgo.clientes.map((c) => (
                <button key={c.id} type="button" onClick={() => onOpenClinica?.(c.id)} className="block w-full px-4 py-3 text-left hover:bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-medium text-foreground"><Building2 className="mr-1 inline h-3.5 w-3.5 text-sky-700" />{c.nombre}</p>
                    <ClinicaEstadoBadge estado={c.estado} />
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {c.alertas.map((a) => (
                      <li key={a.id} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                        <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', severidadMeta(a.severidad).dot)} /><span>{a.texto}</span>
                      </li>
                    ))}
                  </ul>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-4 text-center text-[11px] text-muted-foreground">{NOTA_GOBIERNO}</p>
        </div>
      );
    }}
  </QueryState>
);

export default Resumen;
