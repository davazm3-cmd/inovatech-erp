import { useMemo, useState } from 'react';
import {
  Bell,
  AlertTriangle,
  Info,
  ShieldAlert,
  ArrowRight,
  Search,
  RotateCcw,
  BellRing,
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
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { cn } from '@/lib/utils';
import { NOMBRE_VISTA } from './constantes';
import { EmptyState, VistaApi, fechaHora, useLogistica, useAccion } from './shared';

// El servidor aún manda las claves viejas de pestaña en `accion.tab`; aquí se pasan a las nuevas de la vista.
const TAB_NUEVA = { centro: 'tablero', flujo: 'tablero', consolidador: 'envios', empaque: 'envios', despacho: 'rutas', mensajero: 'entregas', recepcion: 'acuses' };
const SEVERIDAD = {
  critica: { label: 'Crítica', tone: 'border-red-200 bg-red-50 text-red-700', icon: ShieldAlert, iconClass: 'text-red-700' },
  advertencia: { label: 'Advertencia', tone: 'border-amber-200 bg-amber-50 text-amber-700', icon: AlertTriangle, iconClass: 'text-amber-700' },
  info: { label: 'Info', tone: 'border-sky-200 bg-sky-50 text-sky-700', icon: Info, iconClass: 'text-sky-700' },
};

// Alertas calculadas en el servidor con hechos y umbrales de `logistica.alertas` (entregas atrasadas, bultos sin custodio
// formal o en ruta sin acuse, efectivo sin entregar, incidencias, recolecciones sin vincular…). «Revisar ahora»
// convierte las de umbral en avisos (una vez por día y entidad); no hay planificador automático en este entorno.
const Alertas = () => {
  // Las de recolecciones (sin vincular o incidencia) llevan a Recolecciones; el resto de «recepcion» va a Acuses.
  const destino = (a) => (['logistica.recoleccion_sin_vincular', 'logistica.incidencia'].includes(a.kind) && a.accion.tab === 'recepcion' ? 'recolecciones' : TAB_NUEVA[a.accion.tab] ?? a.accion.tab);
  const { navegar } = useLogistica();
  const { can } = useSession();
  const query = useApiQuery('/logistica/alertas');
  const { ejecutar, busy } = useAccion(query.reload);
  const [search, setSearch] = useState('');
  const [sevFiltro, setSevFiltro] = useState('all');

  const alertas = useMemo(() => query.data?.alertas ?? [], [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alertas.filter((a) => {
      if (sevFiltro !== 'all' && a.severidad !== sevFiltro) return false;
      if (q) return [a.titulo, a.detalle].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [alertas, search, sevFiltro]);
  const hasFilters = search.trim() !== '' || sevFiltro !== 'all';
  const clear = () => { setSearch(''); setSevFiltro('all'); };
  const counts = useMemo(() => ({
    critica: alertas.filter((a) => a.severidad === 'critica').length,
    advertencia: alertas.filter((a) => a.severidad === 'advertencia').length,
    info: alertas.filter((a) => a.severidad === 'info').length,
  }), [alertas]);

  return (
    <VistaApi query={query} label="Calculando alertas…" restrictedTitle="Alertas restringidas">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="grid shrink-0 grid-cols-3 gap-3 border-b bg-card px-4 py-3 sm:px-6">
            {['critica', 'advertencia', 'info'].map((sev) => {
              const meta = SEVERIDAD[sev];
              const Icon = meta.icon;
              return (
                <div key={sev} className={cn('rounded-lg border p-3', meta.tone)}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide"><Icon className={cn('h-3.5 w-3.5', meta.iconClass)} /> {meta.label}</span>
                    <span className="font-mono text-lg font-bold tabular-nums" data-testid={`alertas-${sev}`}>{counts[sev]}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar alerta…" aria-label="Buscar alerta" className="h-8 pl-8 text-xs" />
            </div>
            <Select value={sevFiltro} onValueChange={setSevFiltro}>
              <SelectTrigger aria-label="Filtrar por severidad" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toda severidad</SelectItem>
                <SelectItem value="critica">Crítica</SelectItem>
                <SelectItem value="advertencia">Advertencia</SelectItem>
                <SelectItem value="info">Info</SelectItem>
              </SelectContent>
            </Select>
            {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
            <Button size="sm" className="h-9 gap-1.5 text-xs" disabled={!d.puede_evaluar || busy || !d.configurado} data-testid="evaluar-alertas"
              title={!d.puede_evaluar ? 'Requiere permiso de operar en Logística' : !d.configurado ? 'Falta configurar las alertas de Logística' : undefined}
              onClick={() => ejecutar('/logistica/alertas/evaluacion', {}, { success: (x) => `${x.notificadas} aviso(s) nuevo(s) de ${x.evaluadas} alerta(s) revisadas` })}>
              <BellRing className="h-3.5 w-3.5" /> Revisar ahora
            </Button>
          </div>
          {d.aviso_resguardo && !d.aviso_resguardo.activo && (
            <p role="status" data-testid="aviso-resguardo-apagado" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[12px] text-amber-800 sm:px-5">
              {d.aviso_resguardo.motivo}
            </p>
          )}
          <p className="shrink-0 border-b bg-muted/20 px-4 py-1.5 text-[11px] text-muted-foreground sm:px-5">
            Última revisión: {d.ultima_evaluacion ? fechaHora(d.ultima_evaluacion) : 'nunca'}
          </p>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {filtered.length === 0 ? (
              <EmptyState icon={Bell} title={hasFilters ? 'Ninguna alerta coincide con los filtros' : 'Sin alertas logísticas'}
                description={hasFilters ? 'Ajusta la búsqueda o quita los filtros.' : 'No hay condiciones de atraso, custodia, caja o incidencias pendientes.'}
                action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
            ) : (
              <div className="space-y-2.5">
                {filtered.map((a) => {
                  const meta = SEVERIDAD[a.severidad];
                  const Icon = meta.icon;
                  return (
                    <div key={a.id} className={cn('rounded-xl border p-3.5', meta.tone)} data-testid={`alerta-${a.kind}`}>
                      <div className="flex items-start gap-3">
                        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-current/20 bg-card', meta.iconClass)}><Icon className="h-4 w-4" /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-muted-foreground">{a.kind.replace('logistica.', '').replace(/_/g, ' ')}</span>
                            <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-semibold', meta.tone)}>{meta.label}</span>
                            {a.notificable && <span className="text-[10px] text-muted-foreground">con aviso</span>}
                          </div>
                          <p className="mt-1 text-[13px] font-semibold text-foreground">{a.titulo}</p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-foreground/80">{a.detalle}</p>
                          {/* AUD-65: la acción lleva a una pestaña de Logística; solo si la sesión puede abrirla (p. ej. Caja). */}
                          {a.accion && puedeAbrir('logistica', destino(a), can) && (
                            <div className="mt-2.5 flex items-center gap-2">
                              <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card text-[11px]" onClick={() => navegar(destino(a))}>
                                Ir a {NOMBRE_VISTA[destino(a)] ?? 'la vista'} <ArrowRight className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-4 text-center text-[11px] text-muted-foreground">Mostrando {filtered.length} de {alertas.length} alertas</p>
          </div>
        </div>
      )}
    </VistaApi>
  );
};

export default Alertas;
