import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Bell, AlertTriangle, RotateCcw, Wrench, BellRing, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { ALERT_LEVEL, ALERT_ORIGEN, LEVEL_ORDER, fechaCorta } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { OrdenDialog } from './dialogos';
import {
  EmptyState,
  StatusBadge,
  EquipoIcon,
  toneBadge,
  EstadoConsulta,
  IncompleteState,
} from './shared';

const Alertas = ({ onOpenFicha, onOpenMantenimiento }) => {
  const { lista, puedeGestionar } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const q = useConsultaEquipos('/equipos/alertas');
  const [level, setLevel] = useState('all');
  const [origen, setOrigen] = useState('all');
  const [programar, setProgramar] = useState(null);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const estadoDe = (id) => lista.find((e) => e.id === id)?.status;

  const filtered = useMemo(() => items.filter((a) => (level === 'all' || a.level === level) && (origen === 'all' || a.origin === origen))
    .sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level)), [items, level, origen]);
  const hasFilters = level !== 'all' || origen !== 'all';
  const clear = () => { setLevel('all'); setOrigen('all'); };
  const counts = { alta: items.filter((a) => a.level === 'alta').length, media: items.filter((a) => a.level === 'media').length, baja: items.filter((a) => a.level === 'baja').length };

  // Sin tareas programadas en este entorno: quien gestiona equipos emite los avisos pendientes al abrir esta vista
  // (una vez por alerta; el servidor deduplica). También puede hacerlo manualmente.
  const notificar = () => ejecutar('/equipos/alertas/avisos', {}, { success: (r) => (Number(r.nuevas) ? `${r.nuevas} aviso(s) enviados al panel` : 'No había avisos pendientes') });
  const auto = useRef(false);
  const pendientes = q.data?.avisos?.pendientes ?? 0;
  const configPendiente = q.data?.configuracion_pendiente;
  useEffect(() => {
    if (auto.current || !puedeGestionar || !q.data || configPendiente || pendientes === 0) return;
    auto.current = true;
    ejecutar('/equipos/alertas/avisos', {}).then((r) => {
      if (r && Number(r.nuevas)) toast.success(`${r.nuevas} aviso(s) de mantenimiento enviados al panel`);
    });
  }, [puedeGestionar, q.data, configPendiente, pendientes, ejecutar]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Select value={level} onValueChange={setLevel}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrar por severidad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las severidades</SelectItem>
            {LEVEL_ORDER.map((l) => <SelectItem key={l} value={l}>{ALERT_LEVEL[l].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={origen} onValueChange={setOrigen}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrar por origen"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los orígenes</SelectItem>
            {Object.entries(ALERT_ORIGEN).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
          {q.data && (
            <span className="inline-flex items-center gap-1">
              <BellRing className="h-3.5 w-3.5" />
              {pendientes ? `${pendientes} aviso(s) sin enviar al panel` : 'Avisos al día'}{q.data.avisos.ultimo_at && ` · último ${fechaCorta(q.data.avisos.ultimo_at)}`}
            </span>
          )}
          {puedeGestionar && (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={notificar} disabled={busy || configPendiente}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />} Notificar al panel
            </Button>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Bell className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Alertas calculadas con los planes, el uso registrado, las fallas abiertas y los bloqueos · {counts.alta} crítica(s), {counts.media} advertencia(s), {counts.baja} informativa(s).
          {q.data?.dias_recordatorio !== null && q.data?.dias_recordatorio !== undefined && ` Aviso «próximo»: ${q.data.dias_recordatorio} día(s) antes.`}
        </p>
      </div>

      <EstadoConsulta query={q} loadingLabel="Calculando alertas…">
        {configPendiente && (
          <div className="px-4 pt-3 sm:px-6">
            <IncompleteState description="El laboratorio no ha configurado «Mantenimiento preventivo y alertas de equipos»: solo se muestran vencimientos, fallas y bloqueos." />
          </div>
        )}
        {filtered.length === 0 ? (
          <EmptyState icon={Bell} title={items.length ? 'Ninguna alerta coincide con los filtros' : 'Sin alertas activas'}
            description={items.length ? 'Ajusta los filtros para ver las alertas de mantenimiento.' : 'No hay mantenimientos vencidos o próximos, umbrales de uso, fallas abiertas ni bloqueos vigentes.'}
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-2.5">
              {filtered.map((a) => {
                const lmeta = ALERT_LEVEL[a.level];
                const ometa = ALERT_ORIGEN[a.origin];
                const planificable = a.origin === 'calendario' || a.origin === 'uso';
                return (
                  <div key={a.key} className={cn('rounded-xl border bg-card p-4', a.level === 'alta' ? 'border-red-200' : a.level === 'media' ? 'border-amber-200' : 'border-border')}>
                    <div className="flex items-start gap-3">
                      <EquipoIcon tipo={a.type_code} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground">{a.equipment_code}</span>
                          <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(lmeta.tone))}>{lmeta.label}</span>
                          <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(ometa.tone))}>{ometa.label}</span>
                          <StatusBadge status={estadoDe(a.equipment_id)} />
                        </div>
                        <p className="mt-1.5 text-[13px] font-medium text-foreground">{a.equipment_name}</p>
                        <p className="mt-1 flex items-center gap-1.5 text-[12px] text-foreground/80">
                          <AlertTriangle className={cn('h-3.5 w-3.5 shrink-0', a.level === 'alta' ? 'text-red-600' : a.level === 'media' ? 'text-amber-600' : 'text-muted-foreground')} />
                          {a.text}
                        </p>
                        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          {a.date} · {ometa.label}
                          {planificable && (a.notified
                            ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> aviso enviado</span>
                            : <span className="text-amber-700">aviso pendiente</span>)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2 border-t pt-3">
                      {puedeGestionar && (
                        <Button size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => (planificable ? setProgramar(a) : onOpenMantenimiento(a.equipment_id))}>
                          <Wrench className="h-3 w-3" /> {planificable ? 'Programar servicio' : 'Atender en Mantenimiento'}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => onOpenFicha(a.equipment_id)}>Ver ficha</Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </EstadoConsulta>
      <OrdenDialog open={Boolean(programar)} onOpenChange={(o) => !o && setProgramar(null)} equipoId={programar?.equipment_id} planId={programar?.plan_id ?? null} />
    </div>
  );
};

export default Alertas;
