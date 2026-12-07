import { useMemo, useState } from 'react';
import { Search, RotateCcw, Activity, Plus, ListChecks } from 'lucide-react';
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
import { fecha as fechaLab } from '@/lib/fechas';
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

const UsoReal = ({ onOpenFicha }) => {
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
    trabajos: filtered.reduce((a, e) => a + (e.salidas_30d ?? 0), 0),
    ciclos: filtered.reduce((a, e) => a + e.cycles_total, 0),
    horas: horasTexto(filtered.reduce((a, e) => a + centesimas(e.hours_total), 0)),
  }), [filtered]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar equipo u operador…" className="h-9 pl-8 text-xs" aria-label="Buscar equipo u operador" />
        </div>
        {tipos.length > 1 && (
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger className="h-9 w-[180px] text-xs" aria-label="Tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tipo: Todos</SelectItem>
              {tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
        )}
        {puedeGestionar && <Button size="sm" className="h-9 gap-1.5" onClick={() => setRegistrar(true)}><Plus className="h-3.5 w-3.5" /> Registrar uso</Button>}
      </div>

      <EstadoConsulta query={uso} loadingLabel="Cargando uso…">
        <div className="grid shrink-0 grid-cols-3 gap-3 border-b bg-card px-4 py-3 sm:px-6">
          <Totales label="Trabajos de sus estaciones (30 días)" value={totales.trabajos.toLocaleString('es')} />
          <Totales label="Ciclos registrados" value={totales.ciclos.toLocaleString('es')} />
          <Totales label="Horas registradas" value={`${totales.horas} h`} />
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon={Activity} title="Ningún equipo coincide con los filtros" description="Quita los filtros para ver todos los equipos."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <p className="mb-2 text-xs text-muted-foreground">Mostrando {filtered.length} de {items.length}</p>
            <div className="overflow-hidden rounded-xl border">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Equipo</th>
                    <th className="px-3 py-2 font-medium">Estado</th>
                    <th className="hidden px-3 py-2 font-medium sm:table-cell">Estación</th>
                    <th className="min-w-[9rem] whitespace-normal px-3 py-2 text-right font-medium">Trabajos de la estación (30 días)</th>
                    <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Ciclos</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Horas</th>
                    <th className="hidden px-3 py-2 font-medium lg:table-cell">Operador</th>
                    <th className="px-3 py-2 font-medium">Última actividad</th>
                    <th className="px-3 py-2"><span className="sr-only">Registros</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y bg-card">
                  {filtered.map((e) => (
                    <tr key={e.id} className="hover:bg-muted/20">
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <EquipoIcon tipo={e.type_code} size="sm" />
                          <div className="min-w-0">
                            <button type="button" className="block max-w-[200px] truncate text-left font-medium text-foreground hover:underline" onClick={() => onOpenFicha?.(e.id, 'uso')}>{e.name}</button>
                            <p className="font-mono text-xs text-muted-foreground">{e.code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={e.status} /></td>
                      <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{e.station_label ?? '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {e.station_id ? (<>{e.salidas_30d}<span className="block text-xs font-normal text-muted-foreground">{e.salidas_total} en total</span></>) : '—'}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums sm:table-cell">{e.cycles_total.toLocaleString('es')}</td>
                      <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums md:table-cell">{e.hours_total}</td>
                      <td className="hidden px-3 py-2.5 text-muted-foreground lg:table-cell">{e.last_operator ?? e.ultimo_tecnico ?? '—'}</td>
                      <td className="min-w-[10rem] px-3 py-2.5 text-xs text-muted-foreground">
                        {e.last_used_on ? <>Uso {fechaLab(e.last_used_on)}</> : '—'}
                        {e.ultima_salida_at && <span className="block text-xs">Último trabajo {fechaCorta(e.ultima_salida_at)}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button variant="outline" size="sm" className="h-9 gap-1 text-xs" onClick={() => setDetalle(e)}><ListChecks className="h-3 w-3" /> Ver registros</Button>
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
          <SheetDescription className="text-xs">Horas y ciclos que se han anotado de este equipo.</SheetDescription>
        </SheetHeader>
        <div className="mt-4">
          <ListaRegistros q={q} />
        </div>
      </SheetContent>
    </Sheet>
  );
};

const ListaRegistros = ({ q }) => (
  <EstadoConsulta query={q} loadingLabel="Cargando registros…">
    {(q.data?.items ?? []).length === 0 ? <p className="text-[12px] text-muted-foreground">Sin registros de uso.</p> : (
      <div className="divide-y rounded-lg border">
        {q.data.items.map((r) => (
          <div key={r.id} className="px-3 py-2 text-[12px]">
            <div className="flex justify-between">
              <span className="font-medium">{fechaLab(r.used_on)}{r.kind === 'ajuste' && <span className="ml-1 text-amber-700">(ajuste)</span>}</span>
              <span className="font-mono tabular-nums">{r.hours} h · {r.cycles} ciclos</span>
            </div>
            <p className="text-xs text-muted-foreground">{r.operator ? `Operador: ${r.operator} · ` : ''}registró {r.recorded_by}{r.note ? ` · ${r.note}` : ''}</p>
          </div>
        ))}
      </div>
    )}
  </EstadoConsulta>
);

// Uso de un equipo (apartado de la ficha): cifras de 30 días y acumuladas, registrar uso y últimos registros.
export const UsoEquipo = ({ equipo }) => {
  const { puedeGestionar } = useEquipos();
  const uso = useConsultaEquipos('/equipos/uso');
  const registros = useConsultaEquipos(`/equipos/uso/registros?equipo_id=${equipo.id}&limit=10`);
  const [registrar, setRegistrar] = useState(false);
  const fila = (uso.data?.items ?? []).find((e) => e.id === equipo.id);
  return (
    <div className="space-y-4 px-4 py-4 sm:px-5">
      <EstadoConsulta query={uso} loadingLabel="Cargando uso…">
        {fila && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Totales label="Horas (30 días)" value={`${fila.hours_30d} h`} />
            <Totales label="Horas acumuladas" value={`${fila.hours_total} h`} />
            {(fila.cycles_total > 0 || fila.cycles_30d > 0) && <Totales label="Ciclos (30 días)" value={fila.cycles_30d.toLocaleString('es')} />}
            {(fila.cycles_total > 0 || fila.cycles_30d > 0) && <Totales label="Ciclos acumulados" value={fila.cycles_total.toLocaleString('es')} />}
            {fila.station_id && <Totales label="Trabajos de su estación (30 días)" value={String(fila.salidas_30d)} />}
            {fila.station_id && <Totales label="Trabajos de su estación acumulados" value={String(fila.salidas_total)} />}
          </div>
        )}
      </EstadoConsulta>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Últimos registros</h3>
        {puedeGestionar && equipo.status !== 'retirado' && <Button size="sm" className="h-9 gap-1.5" onClick={() => setRegistrar(true)}><Plus className="h-3.5 w-3.5" /> Registrar uso</Button>}
      </div>
      <ListaRegistros q={registros} />
      <UsoDialog open={registrar} onOpenChange={setRegistrar} equipoId={equipo.id} />
    </div>
  );
};

const Totales = ({ label, value }) => (
  <div className="rounded-lg border bg-muted/20 px-3 py-2">
    <p className="text-lg font-bold tabular-nums tracking-tight">{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </div>
);

export default UsoReal;
