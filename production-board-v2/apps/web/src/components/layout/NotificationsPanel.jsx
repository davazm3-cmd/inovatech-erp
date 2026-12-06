import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ClipboardList,
  ShieldCheck,
  Truck,
  Boxes,
  CircleDollarSign,
  Info,
  CheckCheck,
  Dot,
  Factory,
  Wrench,
  Stethoscope,
  Loader2,
  Wallet,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { toast } from 'sonner';
import { fecha, conFechas } from '@/lib/fechas';
import { tonoDeSeveridad } from '@/components/ui/tono-estado';

// Tipo visual por módulo emisor del aviso (los avisos los generan los comandos del servidor).
const TYPES = {
  ordenes: { label: 'Orden', Icon: ClipboardList, tone: 'border-sky-200 bg-sky-50 text-sky-700' },
  orden: { label: 'Orden', Icon: ClipboardList, tone: 'border-sky-200 bg-sky-50 text-sky-700' },
  produccion: { label: 'Producción', Icon: Factory, tone: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
  calidad: { label: 'Calidad', Icon: ShieldCheck, tone: 'border-violet-200 bg-violet-50 text-violet-600' },
  logistica: { label: 'Logística', Icon: Truck, tone: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  inventario: { label: 'Inventario', Icon: Boxes, tone: 'border-amber-200 bg-amber-50 text-amber-700' },
  inventarios: { label: 'Inventario', Icon: Boxes, tone: 'border-amber-200 bg-amber-50 text-amber-700' },
  finanzas: { label: 'Finanzas', Icon: CircleDollarSign, tone: 'border-teal-200 bg-teal-50 text-teal-700' },
  equipos: { label: 'Equipos', Icon: Wrench, tone: 'border-orange-200 bg-orange-50 text-orange-700' },
  dentistas: { label: 'Dentistas', Icon: Stethoscope, tone: 'border-pink-200 bg-pink-50 text-pink-600' },
  nomina: { label: 'Nómina', Icon: Wallet, tone: 'border-teal-200 bg-teal-50 text-teal-700' },
  sistema: { label: 'Sistema', Icon: Info, tone: 'border-slate-200 bg-slate-50 text-slate-600' },
};
const typeOf = (module) => TYPES[module] || TYPES.sistema;
const relTime = (iso) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return fecha(iso, { tabla: true });
};

// B3: crítica en rojo, advertencia en naranja e informativa en gris (`tono-estado`).
const SEVERITY = {
  critica: { label: 'Crítica', dot: tonoDeSeveridad('critica').punto },
  advertencia: { label: 'Advertencia', dot: tonoDeSeveridad('advertencia').punto },
  info: { label: 'Info', dot: tonoDeSeveridad('info').punto },
};

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'unread', label: 'No leídas' },
  { id: 'critica', label: 'Críticas' },
];

const NotificationsPanel = () => {
  const { enviarComando } = useCommand();
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(false);
  const { data, loading, error, reload } = useApiQuery('/avisos?limit=50');
  // Actualiza el contador periódicamente (los avisos los generan otros usuarios).
  useEffect(() => {
    const t = setInterval(reload, 60000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => { if (open) reload(); }, [open, reload]);
  const notifications = useMemo(() => data?.items ?? [], [data]);
  const unreadCount = Number(data?.counts?.no_leidos ?? 0);
  const criticosSinLeer = Number(data?.counts?.criticos ?? 0);

  const visible = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    if (filter === 'critica') return notifications.filter((n) => n.severity === 'critica');
    return notifications;
  }, [notifications, filter]);

  const mark = async (body) => {
    try {
      await enviarComando('/avisos/lectura', body);
      reload();
    } catch (e) {
      toast.error(describeError(e));
    }
  };
  const markAllRead = () => mark({ todos: true, leido: true });
  const toggleRead = (n) => mark({ ids: [n.id], leido: !n.read });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Notificaciones"
        >
          <Bell className="h-[18px] w-[18px]" />
          {unreadCount > 0 && (
            <span
              data-tono={criticosSinLeer > 0 ? 'bloqueo' : 'riesgo'}
              className={cn('absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white',
                // B3: rojo solo si hay un aviso crítico sin leer; si no, naranja.
                tonoDeSeveridad(criticosSinLeer > 0 ? 'critica' : 'advertencia').punto)}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(92vw,26rem)] p-0"
        sideOffset={8}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <p className="text-sm font-semibold">Notificaciones</p>
            {unreadCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {unreadCount}
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
            onClick={markAllRead}
            disabled={unreadCount === 0}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Marcar todas
          </Button>
        </div>

        <div className="flex items-center gap-1 border-b px-3 py-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                filter === f.id
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <ScrollArea className="max-h-[24rem]">
          {error ? (
            <div className="px-6 py-8 text-center text-xs text-destructive">{describeError(error)}</div>
          ) : loading && !data ? (
            <div className="flex items-center justify-center gap-2 px-6 py-10 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando avisos…</div>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border bg-card text-muted-foreground">
                <Bell className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium">No hay notificaciones</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Estás al día con el laboratorio.
              </p>
            </div>
          ) : (
            <ul className="divide-y">
              {visible.map((n) => {
                const type = typeOf(n.module);
                const Icon = type.Icon;
                const sev = SEVERITY[n.severity] || SEVERITY.info;
                return (
                  <li key={n.id}>
                    <button
                      onClick={() => toggleRead(n)}
                      title={n.read ? 'Marcar como no leído' : 'Marcar como leído'}
                      className={cn(
                        'flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60',
                        !n.read && 'bg-primary/[0.03]'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                          type.tone
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <span className={cn('h-1.5 w-1.5 rounded-full', sev.dot)} />
                            {type.label}
                          </span>
                          {/* AUD-23: aviso dirigido solo a esta persona (p. ej., ajustes suyos que una cancelación descartó). */}
                          {n.dirigido && (
                            <span className="rounded-full border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary">Para ti</span>
                          )}
                          <span className="ms-auto text-[11px] text-muted-foreground">
                            {relTime(n.created_at)}
                          </span>
                        </span>
                        <span className="mt-1 block text-[13px] font-semibold leading-snug text-foreground">
                          {n.title}
                        </span>
                        {n.body && (
                          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                            {conFechas(n.body)}
                          </span>
                        )}
                        <span className="mt-1.5 block text-[11px] font-medium text-muted-foreground">
                          {sev.label}
                        </span>
                      </span>

                      {!n.read && (
                        <Dot className="mt-1 h-5 w-5 shrink-0 fill-primary text-primary" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>

        <div className="border-t px-4 py-2.5 text-center text-[11px] text-muted-foreground">
          {/* B3: el pie usa el mismo «sin leer» que la campana. */}
          {data?.counts ? `${data.counts.total} avisos · ${data.counts.no_leidos} sin leer` : '—'} · sin correo ni push en este entorno
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default NotificationsPanel;
