import { useMemo, useState } from 'react';
import { Search, RotateCcw, Activity, Plus, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEquipos, useConsultaEquipos } from './datos';
import { UsoDialog } from './dialogos';
import { fechaCorta } from './meta';
import {
  EmptyState,
  StatusBadge,
  EquipoIcon,
  EstadoConsulta,
} from './shared';

// Suma exacta de horas con 2 decimales (centésimas enteras; sin acumular error de flotantes).
const centesimas = (s) => {
  const neg = String(s).startsWith('-');
  const [i, d = ''] = String(s).replace('-', '').split('.');
  return (neg ? -1 : 1) * (Number(i) * 100 + Number(`${d}00`.slice(0, 2)));
};
const horasTexto = (c) => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100).toLocaleString('es-MX')}.${String(Math.abs(c) % 100).padStart(2, '0')}`;

const UsoReal = () => {
  const { tipos, puedeGestionar } = useEquipos();
  const uso = useConsultaEquipos('/equipos/uso');
  const [search, setSearch] = useState('');
  const [tipo, setTipo] = useState('all');
  const [registrar, setRegistrar] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const items = useMemo(() => uso.data?.items ?? [], [uso.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((e) => {
      if (tipo !== 'all' && e.type_code !== tipo) return false;
      if (q) return [e.code, e.name, e.last_operator, e.ultimo_tecnico].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [items, search, tipo]);

  const hasFilters = search.trim() !== '' || tipo !== 'all';
  const clear = () => { setSearch(''); setTipo('all'); };
  const totales = useMemo(() => ({
    trabajos: filtered.reduce((a, e) => a + (e.salidas_total ?? 0), 0),
    ciclos: filtered.reduce((a, e) => a + e.cycles_total, 0),
    horas: horasTexto(filtered.reduce((a, e) => a + centesimas(e.hours_total), 0)),
  }), [filtered]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar equipo u operador…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {puedeGestionar && <Button size="sm" className="h-8 gap-1.5" onClick={() => setRegistrar(true)}><Plus className="h-3.5 w-3.5" /> Registrar uso</Button>}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Activity className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Uso real: ciclos y horas del registro de uso; trabajos = salidas de unidades de producción de la estación asignada.
        </p>
        <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
          <Info className="h-3 w-3" /> Trabajos: fuente Producción (por estación, no por máquina)
        </span>
      </div>

      <EstadoConsulta query={uso} loadingLabel="Cargando uso…">
        <div className="grid shrink-0 grid-cols-3 gap-3 border-b bg-card px-4 py-3 sm:px-6">
          <Totales label="Trabajos en sus estaciones" value={totales.trabajos.toLocaleString('es')} />
          <Totales label="Ciclos registrados" value={totales.ciclos.toLocaleString('es')} />
          <Totales label="Horas registradas" value={`${totales.horas} h`} />
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon={Activity} title="Ningún equipo coincide con los filtros" description="Ajusta la búsqueda para ver el uso real de los equipos."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="overflow-hidden rounded-xl border">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Equipo</th>
                    <th className="px-3 py-2 font-medium">Estado</th>
                    <th className="hidden px-3 py-2 font-medium sm:table-cell">Estación</th>
                    <th className="px-3 py-2 text-right font-medium" title="Salidas de UP de la estación (total / últimos 30 días)">Trabajos</th>
                    <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Ciclos</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Horas</th>
                    <th className="hidden px-3 py-2 font-medium lg:table-cell">Operador</th>
                    <th className="px-3 py-2 font-medium">Última actividad</th>
                  </tr>
                </thead>
                <tbody className="divide-y bg-card">
                  {filtered.map((e) => (
                    <tr key={e.id} className="cursor-pointer hover:bg-muted/20" onClick={() => setDetalle(e)}>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <EquipoIcon tipo={e.type_code} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{e.name}</p>
                            <p className="font-mono text-[10px] text-muted-foreground">{e.code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={e.status} /></td>
                      <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{e.station_label ?? '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{e.station_id ? <>{e.salidas_total}<span className="text-muted-foreground"> / {e.salidas_30d}</span></> : '—'}</td>
                      <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums sm:table-cell">{e.cycles_total.toLocaleString('es')}</td>
                      <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums md:table-cell">{e.hours_total}</td>
                      <td className="hidden px-3 py-2.5 text-muted-foreground lg:table-cell">{e.last_operator ?? e.ultimo_tecnico ?? '—'}</td>
                      <td className="px-3 py-2.5 text-[11px] text-muted-foreground">
                        {e.last_used_on ? <>Uso {e.last_used_on}</> : '—'}
                        {e.ultima_salida_at && <span className="block text-[10px]">Salida UP {fechaCorta(e.ultima_salida_at)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </EstadoConsulta>
      <UsoDialog open={registrar} onOpenChange={setRegistrar} />
      <RegistrosSheet equipo={detalle} onOpenChange={(o) => !o && setDetalle(null)} />
    </div>
  );
};

const RegistrosSheet = ({ equipo, onOpenChange }) => {
  const q = useConsultaEquipos(equipo ? `/equipos/uso/registros?equipo_id=${equipo.id}` : null);
  return (
    <Sheet open={Boolean(equipo)} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Registros de uso · {equipo?.code}</SheetTitle>
          <SheetDescription className="text-xs">Append-only: los ajustes corrigen con signo y motivo. En la estación hay {equipo?.en_estacion ?? 0} UP en proceso.</SheetDescription>
        </SheetHeader>
        <div className="mt-4">
          <EstadoConsulta query={q} loadingLabel="Cargando registros…">
            {(q.data?.items ?? []).length === 0 ? <p className="text-[12px] text-muted-foreground">Sin registros de uso.</p> : (
              <div className="divide-y rounded-lg border">
                {q.data.items.map((r) => (
                  <div key={r.id} className="px-3 py-2 text-[12px]">
                    <div className="flex justify-between">
                      <span className="font-medium">{r.used_on}{r.kind === 'ajuste' && <span className="ml-1 text-amber-700">(ajuste)</span>}</span>
                      <span className="font-mono tabular-nums">{r.hours} h · {r.cycles} ciclos</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">{r.operator ? `Operador: ${r.operator} · ` : ''}registró {r.recorded_by}{r.note ? ` · ${r.note}` : ''}</p>
                  </div>
                ))}
              </div>
            )}
          </EstadoConsulta>
        </div>
      </SheetContent>
    </Sheet>
  );
};

const Totales = ({ label, value }) => (
  <div className="rounded-lg border bg-muted/20 px-3 py-2">
    <p className="text-lg font-bold tabular-nums tracking-tight">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
  </div>
);

export default UsoReal;
