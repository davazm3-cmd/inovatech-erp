import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Bell, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { MotivoDialog, OrdenDialog } from './dialogos';
import { EmptyState, EquipoIcon, EstadoConsulta, IncompleteState, StatusBadge } from './shared';

import { fecha as fechaLab } from '@/lib/fechas';
// Urgencia: «ahora» = vencido, de hoy, fallas, bloqueos y umbral de uso alcanzado; «semana» = en los próximos 7 días
// o uso cerca del límite; «proximo» = lo demás.
const GRUPOS = [
  { id: 'ahora', label: 'Ahora' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'proximo', label: 'Próximo' },
];
const QUE = { falla: 'Fallas', bloqueo: 'Bloqueos', calendario: 'Mantenimiento', uso: 'Uso' };
const PASTILLA = {
  // B3 (David, 2026-12-05): rojo solo para el bloqueo; falla, vencido y hoy van en naranja.
  rojo: 'bg-red-50 text-red-800 border-red-200',
  naranja: 'bg-orange-50 text-orange-800 border-orange-200',
  ambar: 'bg-amber-50 text-amber-800 border-amber-200',
  gris: 'bg-slate-100 text-slate-700 border-slate-200',
};

const diasHasta = (iso, hoy) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86400000);
const fechaLarga = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' }) : '—');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function clasifica(a, hoy) {
  const dias = a.date ? diasHasta(a.date, hoy) : 0;
  if (a.origin === 'bloqueo') return { grupo: 'ahora', pastilla: dias === 0 ? 'Hoy' : 'Vigente', tono: 'rojo', dias };
  if (a.origin === 'falla') return { grupo: 'ahora', pastilla: dias === 0 ? 'Hoy' : 'Abierta', tono: 'naranja', dias };
  if (a.origin === 'uso') {
    return a.kind === 'umbral'
      ? { grupo: 'ahora', pastilla: 'Límite', tono: 'naranja', dias }
      : { grupo: 'semana', pastilla: 'Esta semana', tono: 'ambar', dias };
  }
  if (dias < 0) return { grupo: 'ahora', pastilla: 'Vencido', tono: 'naranja', dias };
  if (dias === 0) return { grupo: 'ahora', pastilla: 'Hoy', tono: 'naranja', dias };
  if (dias <= 7) return { grupo: 'semana', pastilla: 'Esta semana', tono: 'ambar', dias };
  return { grupo: 'proximo', pastilla: 'Próximo', tono: 'gris', dias };
}

const PorAtender = ({ onOpenFicha }) => {
  const { lista, puedeGestionar } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const q = useConsultaEquipos('/equipos/alertas');
  const qb = useConsultaEquipos('/equipos/bloqueos');
  const [que, setQue] = useState('all');
  const [cuando, setCuando] = useState('all');
  const [programar, setProgramar] = useState(null);
  const [liberar, setLiberar] = useState(null);
  const [trabajando, setTrabajando] = useState(null);
  // La urgencia se decide con la fecha del laboratorio que da el servidor, no con el reloj del navegador (SPEC-EQUIPOS RE-20).
  const hoy = q.data?.today;
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const bloqueos = useMemo(() => new Map((qb.data?.items ?? []).map((b) => [b.id, b])), [qb.data]);
  const estadoDe = (id) => lista.find((e) => e.id === id)?.status;

  const filas = useMemo(() => (hoy ? items : []).map((a) => ({ a, ...clasifica(a, hoy) })), [items, hoy]);
  const filtradas = filas.filter((f) => (que === 'all' || f.a.origin === que) && (cuando === 'all' || f.grupo === cuando));
  const hasFilters = que !== 'all' || cuando !== 'all';
  const clear = () => { setQue('all'); setCuando('all'); };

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

  // «Iniciar reparación»: pone en proceso la orden de la falla; si ya está en proceso, abre el apartado de mantenimiento.
  const iniciarReparacion = async (a) => {
    setTrabajando(a.key);
    try {
      const r = await api(`/equipos/ordenes?equipo_id=${a.equipment_id}&estado=abiertas`);
      const w = r.items.find((x) => x.id === a.work_order_id);
      if (w && w.status === 'abierta') {
        await ejecutar(`/equipos/ordenes/${w.id}/inicio`, { expected_revision: w.revision }, { success: `Orden ${w.code} en proceso` });
      } else {
        onOpenFicha(a.equipment_id, 'mantenimiento');
      }
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setTrabajando(null);
    }
  };

  const accion = (a) => {
    if (!puedeGestionar) return null;
    if (a.origin === 'falla') {
      return (
        <Button size="sm" className="h-9 gap-1.5" onClick={() => iniciarReparacion(a)} disabled={busy || trabajando === a.key}>
          {trabajando === a.key && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Iniciar reparación
        </Button>
      );
    }
    if (a.origin === 'bloqueo') {
      const b = bloqueos.get(a.block_id);
      return <Button size="sm" className="h-9" onClick={() => setLiberar(b)} disabled={!b}>Liberar bloqueo</Button>;
    }
    return <Button size="sm" className="h-9" onClick={() => setProgramar(a)}>Programar</Button>;
  };

  const seccion = (a) => (a.origin === 'bloqueo' ? 'bloqueos' : 'mantenimiento');

  // Frase corta y dato clave por origen.
  const detalle = (f) => {
    const { a, dias } = f;
    if (a.origin === 'bloqueo') {
      const b = bloqueos.get(a.block_id);
      const piezas = b?.unidades_afectadas;
      return {
        frase: a.text,
        clave: [b?.station_label ? `${b.station_block_stops === false ? 'Estación' : 'Detiene la estación'} ${b.station_label}` : null,
          piezas ? `${plural(piezas, 'pieza esperando', 'piezas esperando')}` : null].filter(Boolean).join(' · '),
      };
    }
    if (a.origin === 'falla') return { frase: a.text, clave: dias === 0 ? 'Abierta hoy' : dias === -1 ? 'Abierta ayer' : `Abierta desde ${fechaLab(a.date)}` };
    if (a.origin === 'uso') return { frase: a.text, clave: a.uso_pct != null ? `${Math.round(Number(a.uso_pct))} % del límite de uso` : '' };
    if (dias < 0) return { frase: a.text, clave: `Vencido hace ${plural(-dias, 'día', 'días')}` };
    return { frase: a.text, clave: dias === 0 ? 'Hoy' : fechaLarga(a.date) };
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Qué:
          <Select value={que} onValueChange={setQue}>
            <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por qué"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todo</SelectItem>
              {Object.entries(QUE).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Cuándo:
          <Select value={cuando} onValueChange={setCuando}>
            <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por cuándo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todo</SelectItem>
              {GRUPOS.map((g) => <SelectItem key={g.id} value={g.id}>{g.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
        )}
        <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
          <span>Mostrando {filtradas.length} de {items.length}</span>
          {puedeGestionar && pendientes > 0 && !configPendiente && (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={notificar} disabled={busy}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />} Avisar al panel
            </Button>
          )}
        </div>
      </div>

      <EstadoConsulta query={q} loadingLabel="Buscando lo que hay por atender…">
        {configPendiente && (
          <div className="px-4 pt-3 sm:px-6">
            <IncompleteState description="El laboratorio no ha configurado «Mantenimiento preventivo y alertas de equipos»: solo se muestran vencimientos, fallas y bloqueos." />
          </div>
        )}
        {filtradas.length === 0 ? (
          <EmptyState icon={Bell} title="Nada por atender"
            description={items.length ? 'Ningún pendiente coincide con los filtros.' : 'No hay mantenimientos, fallas ni bloqueos pendientes.'}
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-5">
              {GRUPOS.map((g) => {
                const del = filtradas.filter((f) => f.grupo === g.id);
                if (!del.length) return null;
                return (
                  <section key={g.id} aria-label={g.label}>
                    <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-foreground">
                      {g.label}
                      <span className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{del.length}</span>
                    </h2>
                    <div className="space-y-2">
                      {del.map((f) => {
                        const { a } = f;
                        const d = detalle(f);
                        return (
                          <div key={a.key} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3.5">
                            <EquipoIcon tipo={a.type_code} size="sm" />
                            <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', PASTILLA[f.tono])}>{f.pastilla}</span>
                            <div className="min-w-[220px] flex-1">
                              <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
                                <span className="font-mono text-xs text-muted-foreground">{a.equipment_code}</span>
                                {a.equipment_name}
                                <StatusBadge status={estadoDe(a.equipment_id)} />
                              </p>
                              <p className="mt-0.5 text-[12px] text-foreground/80">{d.frase}</p>
                              {d.clave && <p className="mt-0.5 text-xs text-muted-foreground">{d.clave}</p>}
                            </div>
                            <div className="ml-auto flex items-center gap-3">
                              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => onOpenFicha(a.equipment_id, seccion(a))}>Ver ficha</button>
                              {accion(a)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}
      </EstadoConsulta>
      <OrdenDialog open={Boolean(programar)} onOpenChange={(o) => !o && setProgramar(null)} equipoId={programar?.equipment_id} planId={programar?.plan_id ?? null} />
      <MotivoDialog open={Boolean(liberar)} onOpenChange={(o) => !o && setLiberar(null)} title={`Liberar bloqueo ${liberar?.code ?? ''}`} busy={busy}
        description={liberar ? `${liberar.equipment_code} · ${liberar.reason}` : ''} label="Resolución" confirmLabel="Liberar"
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${liberar.id}/liberacion`, { expected_revision: liberar.revision, note }, { success: `Bloqueo ${liberar.code} liberado` })} />
    </div>
  );
};

export default PorAtender;
