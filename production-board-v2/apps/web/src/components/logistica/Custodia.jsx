import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Boxes,
  Package,
  Warehouse,
  Route as RouteIcon,
  Smartphone,
  ClipboardCheck,
  Search,
  RotateCcw,
  Info,
  Link2,
  ArrowRight,
  History,
  CalendarClock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { VistaApi, EmptyState, ReglasAviso, PrioridadBadge, fechaHora } from './shared';

// Pasos de la cadena (orden lógico). Logística custodia el producto terminado; NO modifica saldos de Inventarios.
const PASOS = [
  { key: 'liberacion', label: 'Liberación técnica', icon: ShieldCheck, tone: 'slate' },
  { key: 'consolidacion', label: 'Consolidación', icon: Boxes, tone: 'blue' },
  { key: 'empaque', label: 'Empaque', icon: Package, tone: 'violet' },
  { key: 'almacen', label: 'Almacén · celda', icon: Warehouse, tone: 'amber' },
  { key: 'despacho', label: 'Despacho · ruta', icon: RouteIcon, tone: 'sky' },
  { key: 'mensajero', label: 'Mensajero', icon: Smartphone, tone: 'sky' },
  { key: 'acuse', label: 'Acuse de entrega', icon: ClipboardCheck, tone: 'emerald' },
];
const TONE_TILE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-600',
  blue: 'border-blue-200 bg-blue-50 text-blue-600',
  violet: 'border-violet-200 bg-violet-50 text-violet-600',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
};
const ESTADO_STEP = {
  ok: { label: 'Completado', tone: 'emerald' },
  parcial: { label: 'Parcial', tone: 'violet' },
  pendiente: { label: 'Pendiente', tone: 'amber' },
  excepcion: { label: 'Excepción', tone: 'red' },
  devuelto: { label: 'Devuelto', tone: 'orange' },
};
const EVENTO = {
  creado: 'Bulto creado', unidad_agregada: 'Partida agregada', unidad_retirada: 'Partida retirada', sellado: 'Sellado', reabierto: 'Reabierto',
  ubicado: 'Ubicado en celda', reubicado: 'Reubicado', retirado_celda: 'Sale de la celda', cargado: 'Cargado (custodia del mensajero)',
  entregado: 'Entregado al cliente', devuelto: 'Devuelto al laboratorio', incidencia: 'Incidencia en ruta', cancelado: 'Cancelado',
};
const CUSTODIO = { laboratorio: 'Laboratorio (empaque)', almacen: 'Almacén de salida', mensajero: 'Mensajero', cliente: 'Cliente', ninguno: 'Sin custodia (cancelado)' };

function Linea({ bulto }) {
  const q = useApiQuery(`/logistica/custodia/bultos/${bulto.id}/eventos`);
  if (q.loading && !q.data) return <p className="text-[11px] text-muted-foreground">Cargando historial…</p>;
  if (q.error) return <p className="text-[11px] text-red-700">No se pudo cargar el historial.</p>;
  return (
    <ol className="mt-2 space-y-1.5 border-l pl-3" data-testid={`historial-${bulto.code}`}>
      {(q.data?.items ?? []).map((e) => (
        <li key={e.seq} className="text-[11px]">
          <span className="font-medium text-foreground">{EVENTO[e.type] ?? e.type}</span>
          <span className="text-muted-foreground"> · {fechaHora(e.at)} · {e.actor}</span>
          <p className="text-[10px] text-muted-foreground">
            Custodio: {CUSTODIO[e.custodian_kind]}{e.custodian_staff ? ` · ${e.custodian_staff}` : ''}{e.cell_code ? ` · celda ${e.cell_code}` : ''}
            {e.route_code ? ` · ruta ${e.route_code}` : ''}{e.received_by ? ` · recibe ${e.received_by}` : ''}{e.detail ? ` · ${e.detail}` : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}

const CadenaCard = ({ cadena }) => {
  const [abierto, setAbierto] = useState(null);
  return (
    <div className="rounded-xl border bg-card p-4" data-testid={`cadena-${cadena.folio}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[13px] font-bold text-foreground">{cadena.folio}</span>
            <PrioridadBadge prioridad={cadena.priority} />
            {cadena.atrasada && <span className="inline-flex items-center gap-1 text-[10px] text-red-700"><CalendarClock className="h-3 w-3" /> fecha compromiso {cadena.committed_due_date} vencido</span>}
          </div>
          <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{cadena.concepto || '—'} · {cadena.customer_name || '—'}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {cadena.bultos.map((b) => (
            <button key={b.id} type="button" onClick={() => setAbierto((x) => (x === b.id ? null : b.id))}
              className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px]', abierto === b.id ? 'border-primary bg-primary/5 text-primary' : 'bg-muted/30 text-foreground/80')}>
              <Link2 className="h-3 w-3 text-primary" />{b.code} · {b.shipment_code}
              <History className="h-3 w-3" />
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-stretch gap-1.5">
        {cadena.pasos.map((p, i) => {
          const meta = PASOS.find((x) => x.key === p.key);
          const Icon = meta.icon;
          const est = ESTADO_STEP[p.estado] || ESTADO_STEP.pendiente;
          return (
            <div key={p.key} className="flex items-center gap-1.5">
              <div className={cn('flex min-w-[120px] max-w-[220px] flex-col gap-1 rounded-lg border p-2.5', TONE_TILE[meta.tone])}>
                <div className="flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" /><span className="text-[10px] font-semibold uppercase tracking-wide">{meta.label}</span></div>
                <span className={cn('w-fit rounded-full border px-1.5 py-0.5 text-[10px] font-medium', TONE_TILE[est.tone])}>{est.label}</span>
                <span className="line-clamp-3 text-[10px] text-foreground/70" title={p.detalle}>{p.detalle}</span>
              </div>
              {i < cadena.pasos.length - 1 && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </div>
          );
        })}
      </div>

      {abierto && (
        <div className="mt-3 border-t pt-3">
          <p className="text-[11px] font-semibold">Cadena de custodia de {cadena.bultos.find((b) => b.id === abierto)?.code} (append-only)</p>
          <Linea bulto={cadena.bultos.find((b) => b.id === abierto)} />
        </div>
      )}
      {cadena.devuelto && (
        <p className="mt-3 inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-700">
          Devolución: regresó al laboratorio sin stock falso; pendiente de nueva salida
        </p>
      )}
    </div>
  );
};

// Cadena de custodia por folio: pasos derivados de hechos registrados + historial inmutable de cada bulto.
const Custodia = () => {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const query = useApiQuery(`/logistica/custodia${q ? `?q=${encodeURIComponent(q)}` : ''}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio o cliente…" className="h-8 pl-8 text-xs" data-testid="custodia-buscar" />
        </div>
        {search && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>

      <ReglasAviso reglas={['Custodia ≠ modificación de saldos', 'Historial append-only por bulto', 'Acuse de entrega ≠ recepción de compras']} />

      <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
        <p className="text-[11px] text-muted-foreground">
          La cadena traza el producto terminado desde la liberación técnica hasta el acuse de entrega. Cada bulto registra quién lo tuvo (laboratorio, almacén,
          mensajero o cliente), cuándo y por qué; los eventos no se editan ni se borran. <span className="font-medium">No modifica saldos de Inventarios.</span>
        </p>
      </div>

      <VistaApi query={query} label="Cargando cadena de custodia…" restrictedTitle="Cadena de custodia restringida">
        {(d) => (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {d.items.length === 0 ? (
              <EmptyState icon={ShieldCheck} title={q ? 'Ningún folio coincide con la búsqueda' : 'Sin folios en custodia logística'}
                description="Aparecen las órdenes con UP liberadas o consolidadas en los últimos 30 días." />
            ) : (
              <div className="space-y-3">{d.items.map((c) => <CadenaCard key={c.order_id} cadena={c} />)}</div>
            )}
            <p className="mt-4 text-center text-[11px] text-muted-foreground">{d.items.length} folio(s) con actividad logística</p>
          </div>
        )}
      </VistaApi>
    </div>
  );
};

export default Custodia;
