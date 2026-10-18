import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ActualizadoHace from '@/components/layout/ActualizadoHace';
import { useLecturaConFoto } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { KpiGrid, Section, SevBadge, VistaConsulta, pct, tiempoRelativo, instante } from './shared.jsx';

const ESTADO_COB = {
  ok: { dot: 'bg-emerald-500', label: 'Cumple' },
  advertencia: { dot: 'bg-amber-500', label: 'Bajo el mínimo' },
  sin_umbral: { dot: 'bg-slate-400', label: 'Sin umbral configurado' },
  sin_datos: { dot: 'bg-slate-300', label: 'Sin registros' },
  restringida: { dot: 'bg-slate-300', label: 'Restringida' },
};

// Confianza de la capa BI: BI lee en línea (no sincroniza), así que la frescura es la antigüedad del último hecho de
// cada fuente; la cobertura se MIDE (registros completos ÷ total) y las conciliaciones se calculan con consultas.
const SaludDato = ({ onDrilldown }) => {
  const consulta = useLecturaConFoto('/inteligencia/salud');
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => (
        <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
          <Section title="Salud del dato" action={(
            <div className="flex items-center gap-2">
              <ActualizadoHace iso={data.calculado_en} className="text-[11px] text-muted-foreground" />
              <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={consulta.actualizar} data-testid="salud-actualizar">
                <RefreshCw className={cn('h-3.5 w-3.5', consulta.loading && 'animate-spin')} /> Actualizar
              </Button>
            </div>
          )} description={`Confianza de la capa BI · al corte ${instante(data.corte)}${data.cobertura_minima_pct != null ? ` · cobertura mínima configurada ${data.cobertura_minima_pct}%` : ''}`}>
            <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
          </Section>

          <Section title="Fuentes autorizadas" description="De dónde derivan los hechos · último hecho registrado por fuente">
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="grid grid-cols-12 gap-2 border-b bg-muted/40 px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                <span className="col-span-4">Fuente</span>
                <span className="col-span-3">Último hecho</span>
                <span className="col-span-5">Estado</span>
              </div>
              <div className="divide-y">
                {Object.entries(data.fuentes).map(([id, f]) => (
                  <div key={id} className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-[12px]" data-fuente={id}>
                    <span className="col-span-4 font-medium text-foreground">{f.label}</span>
                    <span className="col-span-3 tabular-nums text-muted-foreground">{f.conectada && !f.restringida ? (tiempoRelativo(f.ultimo_hecho) ?? 'sin registros') : '—'}</span>
                    <span className="col-span-5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', f.conectada ? (f.restringida ? 'bg-slate-300' : 'bg-emerald-500') : 'bg-sky-400')} />
                      {f.conectada ? (f.restringida ? 'Conectada · sin permiso de lectura económica' : 'Conectada (lectura en línea)') : `Pendiente: ${f.pendiente}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Section>

          <Section title="Coberturas medidas" description="Registros completos ÷ total, por regla · el semáforo usa la cobertura mínima configurada">
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="divide-y">
                {data.coberturas.map((c) => {
                  const e = ESTADO_COB[c.estado] || ESTADO_COB.sin_datos;
                  return (
                    <div key={c.id} className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-[12px]" data-cobertura={c.id}>
                      <div className="col-span-6 min-w-0">
                        <p className="font-medium text-foreground">{c.titulo}</p>
                        <p className="text-[10px] text-muted-foreground">Afecta a: {c.afecta}</p>
                      </div>
                      <span className="col-span-2 text-right tabular-nums text-muted-foreground">{c.restringida ? '—' : `${c.num}/${c.den}`}</span>
                      <div className="col-span-2 flex items-center justify-end gap-2">
                        <div className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                          <div className={cn('h-full rounded-full', e.dot)} style={{ width: `${Number(c.pct ?? 0)}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums text-foreground">{c.restringida ? '—' : pct(c.pct)}</span>
                      </div>
                      <span className="col-span-2 flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground"><span className={cn('h-2 w-2 rounded-full', e.dot)} />{e.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </Section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Section title="Conflictos de dato" description="Registros que se contradicen entre módulos · BI no corrige: se revisan en el módulo fuente">
              <div className="space-y-2 rounded-xl border bg-card p-4">
                {data.conflictos.map((c) => (
                  <div key={c.id} className={cn('flex items-start gap-3 rounded-lg border p-3', !c.conteo && 'opacity-60')} data-conflicto={c.id}>
                    <SevBadge severidad={c.severidad} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] text-foreground">{c.descripcion}</p>
                      <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">{c.fuentes}{c.ejemplos.length ? ` · ej.: ${c.ejemplos.join(', ')}` : ''}</p>
                    </div>
                    <span className="font-mono text-sm font-semibold tabular-nums">{c.conteo}</span>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Brechas de captura" description="Registros incompletos en los módulos fuente que limitan un indicador">
              <div className="space-y-2 rounded-xl border bg-card p-4">
                {data.brechas.map((b) => (
                  <div key={b.id} className={cn('flex items-center justify-between gap-3 rounded-lg border p-3', !b.conteo && 'opacity-60')} data-brecha={b.id}>
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-foreground">{b.modulo}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{b.detalle} · afecta: {b.afecta}{b.ejemplos.length ? ` · ej.: ${b.ejemplos.join(', ')}` : ''}</p>
                    </div>
                    <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium', b.conteo ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>
                      {b.conteo} registro(s)
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          </div>
        </div>
      )}
    </VistaConsulta>
  );
};

export default SaludDato;
