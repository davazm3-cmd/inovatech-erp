import { useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserCheck,
  UserPlus,
  Clock,
  Package,
  ShieldAlert,
  Calculator,
  Info,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Lock,
  Paperclip,
  History as HistoryIcon,
  Pencil,
  Ban,
  RotateCcw,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { api, describeError } from '@/lib/api';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { COMPLETITUD_LABEL } from '@/data/nomina';
import { UP_ESTADOS } from '@/lib/flow';
import { TONE } from '@/components/flow/shared';
import ParticipacionDialog from '@/components/destajo/ParticipacionDialog';
import EvidenciaDialog from '@/components/destajo/EvidenciaDialog';
import HistorialDialog from '@/components/destajo/HistorialDialog';
import {
  dinero, cantidad, porcentaje, fecha, toneBadge, toneDot, COMPLEJIDAD_LABEL, MARCA_LABEL, MOTIVO_LABEL,
} from '@/components/destajo/formato';
import { EmptyState, LoadingState, ErrorState, RestrictedState } from './StateViews';

// Producción → Destajo. La evidencia de participación vive en el servidor (una participación por visita de la UP a
// una estación, materializada al completar la estación en el tablero o registrada después con motivo). La estimación
// la calcula el servidor con la configuración versionada vigente a la fecha de cada trabajo; no es pago aprobado.

// ── Banner de propiedad del módulo ──
// DEC-5 (David, 2026-10-05): los montos del destajo (estimado, reparto, tarifas) los ve solo quien tiene «Pagos y costos»; quien
// solo registra ve la participación y si genera pago.
const SinMontosBanner = () => (
  <div className="flex shrink-0 items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 sm:px-5" data-testid="destajo-sin-montos">
    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
    <p className="text-[11px] leading-relaxed text-amber-900">
      Registras quién participó en cada estación. Los montos (estimado, reparto por persona y tarifas) solo los ve quien tiene el rol
      «Pagos y costos». De fábrica, el permiso de ver esos montos lo trae Dirección; el administrador del laboratorio decide quién más lo tiene.
    </p>
  </div>
);

const OwnershipBanner = () => (
  <div className="flex shrink-0 items-start gap-2 border-b bg-muted/30 px-4 py-2.5 sm:px-5">
    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
    <p className="text-[11px] leading-relaxed text-muted-foreground">
      <span className="font-semibold text-foreground">Producción registra la evidencia.</span>{' '}
      Aquí se documenta quién participó en cada estación completada por cada Unidad de Producción, con unidades,
      tiempo de trabajo y completitud. La participación es un hecho de la visita de la UP. La <span className="font-medium">estimación</span> es solo referencia;
      el pago se aprueba en <span className="font-medium">Finanzas → Nómina productiva</span>. Las
      tarifas y reglas las define <span className="font-medium">Configuración → Nómina por destajo</span>.
    </p>
  </div>
);

const Chip = ({ tone = 'slate', children, title }) => (
  <span title={title} className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(tone))}>
    <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(tone))} />
    {children}
  </span>
);

// ── Línea de participante (responsable o colaborador) ──
const ParticipanteLinea = ({ persona, rol, canEdit, onRemove }) => (
  <div className="flex items-center gap-2 py-1.5">
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium',
        toneBadge(rol === 'responsable' ? 'blue' : 'violet'),
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(rol === 'responsable' ? 'blue' : 'violet'))} />
      {rol === 'responsable' ? 'Responsable' : 'Colaborador'}
    </span>
    <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground">
      {persona.nombre}{!persona.activo && <span className="text-muted-foreground"> (inactivo)</span>}
    </span>
    {rol === 'colaborador' && persona.porcentaje != null && (
      <span className="font-mono text-[10px] text-muted-foreground">{porcentaje(persona.porcentaje)}</span>
    )}
    {rol === 'colaborador' && canEdit && (
      <button
        type="button"
        onClick={onRemove}
        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-700"
        aria-label={`Quitar colaborador ${persona.nombre}`}
      >
        <XCircle className="h-3.5 w-3.5" />
      </button>
    )}
  </div>
);

// ── Tarjeta de una participación (la visita de la UP a una estación) ──
const ParticipacionCard = ({ visita, canEdit, onAccion }) => {
  const p = visita.participacion;
  const calc = p.calculo;
  const pagable = calc?.resultado === 'pagable';
  const conMontos = !pagable || calc.lineas.some((l) => l.monto !== null);
  const editable = canEdit && !p.liquidada;
  const completitud = COMPLETITUD_LABEL[p.completitud] ?? COMPLETITUD_LABEL.pendiente;
  return (
    <div className={cn('rounded-lg border bg-card p-3', p.anulada ? 'border-slate-200 bg-slate-50/60 opacity-80' : !pagable && 'border-amber-200 bg-amber-50/30')}
      data-testid={`participacion-${p.participation_code}`}>
      {/* Cabecera de la estación */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{visita.estacion.label}</span>
          <span className="text-[11px] text-muted-foreground">{visita.nodo.label} · {p.linea.label}</span>
          {/* decisión de David, 2026-10-21: «Reproceso» (R-131 reserva «repetición» para la orden de repetición) */}{visita.reproceso && <Chip tone="orange" title="La UP volvió a pasar por este nodo">Reproceso {visita.visita_numero}</Chip>}
          {p.complejidad && p.complejidad !== 'simple' && (
            <span className="rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">
              Complejidad {COMPLEJIDAD_LABEL[p.complejidad].toLowerCase()}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {p.anulada && <Chip tone="slate">Anulada</Chip>}
          {p.liquidada && <Chip tone="emerald" title={p.liquidada.label}>Liquidada · {p.liquidada.code}</Chip>}
          <Chip tone={completitud.tone}>{completitud.label}</Chip>
        </div>
      </div>
      <p className="mt-1 font-mono text-[10px] text-muted-foreground">{p.participation_code} · versión {p.revision} · salida {fecha(visita.fecha)}</p>

      {/* Participantes */}
      <div className="mt-2 divide-y">
        <ParticipanteLinea persona={p.responsable} rol="responsable" canEdit={editable} />
        {p.colaboradores.map((c) => (
          <ParticipanteLinea key={c.staff_id} persona={c} rol="colaborador" canEdit={editable && !p.anulada}
            onRemove={() => onAccion('corregir', p, { quitar: c.staff_id })} />
        ))}
        {editable && !p.anulada && (
          <button
            type="button"
            onClick={() => onAccion('corregir', p, { agregar: true })}
            className="flex w-full items-center gap-1.5 py-1.5 text-[11px] text-primary transition-colors hover:text-primary/80"
          >
            <UserPlus className="h-3.5 w-3.5" /> Agregar colaborador
          </button>
        )}
      </div>

      {/* Métricas operativas */}
      <div className="mt-2 grid grid-cols-3 gap-2 border-t pt-2 text-center">
        <div>
          <p className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <Package className="h-3 w-3" /> Unidades
          </p>
          <p className="font-mono text-[13px] font-semibold text-foreground">{cantidad(p.unidades)}</p>
        </div>
        <div>
          <p className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <Clock className="h-3 w-3" /> Tiempo trabajo
          </p>
          <p className="font-mono text-[13px] font-semibold text-foreground">{p.tiempo_min ?? '—'} min</p>
        </div>
        <div>
          <p className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            {p.evidencia || p.archivos > 0 ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />} Evidencia
          </p>
          <p className={cn('text-[12px] font-semibold', p.evidencia || p.archivos > 0 ? 'text-emerald-700' : 'text-amber-700')}>
            {p.evidencia ? 'Sí' : 'No'}{p.archivos > 0 ? ` · ${p.archivos} archivo(s)` : ''}
          </p>
        </div>
      </div>

      {p.marcas.length > 0 && (
        <p className="mt-2 text-[10px] text-muted-foreground">Marcas: {p.marcas.map((m) => MARCA_LABEL[m]).join(', ')}</p>
      )}
      {pagable ? (
        <p className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-700">
          <Calculator className="h-3 w-3 shrink-0" />
          {conMontos ? `Estimado: ${calc.lineas.map((l) => `${l.nombre} ${dinero(l.monto)}`).join(' · ')}` : `Genera pago: ${calc.lineas.map((l) => l.nombre).join(' · ')}`}
        </p>
      ) : (
        <p className={cn('mt-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[10px]', calc?.resultado === 'incidencia' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700')}>
          <ShieldAlert className="h-3 w-3 shrink-0" />
          {calc?.resultado === 'incidencia' ? 'Incidencia: ' : 'No genera pago: '}
          {calc?.detalle || MOTIVO_LABEL[calc?.motivo] || 'sin cálculo'}
        </p>
      )}
      {p.advertencias.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {p.advertencias.map((a, i) => (
            <li key={i} className="flex items-center gap-1 text-[10px] text-amber-700"><AlertCircle className="h-3 w-3 shrink-0" /> {a.mensaje}</li>
          ))}
        </ul>
      )}

      {/* Acciones */}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t pt-2">
        {editable && !p.anulada && (
          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onAccion('corregir', p)}>
            <Pencil className="h-3.5 w-3.5" /> Corregir
          </Button>
        )}
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onAccion('evidencia', p)}>
          <Paperclip className="h-3.5 w-3.5" /> Evidencia
        </Button>
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onAccion('historial', p)}>
          <HistoryIcon className="h-3.5 w-3.5" /> Historial
        </Button>
        {editable && (
          p.anulada ? (
            <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-[11px]" onClick={() => onAccion('restaurar', p)}>
              <RotateCcw className="h-3.5 w-3.5" /> Restaurar
            </Button>
          ) : (
            <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-[11px] text-red-700 hover:text-red-700" onClick={() => onAccion('anular', p)}>
              <Ban className="h-3.5 w-3.5" /> Anular
            </Button>
          )
        )}
      </div>
    </div>
  );
};

// ── Estación completada sin registro de participación ──
const EstacionSinRegistro = ({ visita, canEdit, onRegistrar }) => (
  <div className="flex flex-col gap-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/40 p-3" data-testid={`sin-registro-${visita.seq}`}>
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-amber-800">{visita.estacion.label} · {visita.nodo.label}</p>
        <p className="text-[10px] text-amber-700">Estación completada el {fecha(visita.fecha)} sin participación registrada.</p>
      </div>
      {canEdit && (
        <button
          type="button"
          onClick={() => onRegistrar(visita)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-card px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
        >
          <UserPlus className="h-3.5 w-3.5" /> Registrar
        </button>
      )}
    </div>
    {visita.cuarentena && (
      <p className="flex items-start gap-1 text-[10px] text-red-700">
        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> La participación enviada desde el tablero quedó en cuarentena: {visita.cuarentena}
      </p>
    )}
  </div>
);

// ── Estación cuya visita nace de un adelanto o de una corrección de ubicación: no genera destajo (AUD-08, 062) ──
const EstacionSinDestajo = ({ visita }) => (
  <div className="flex flex-col gap-1 rounded-lg border border-dashed bg-muted/30 p-3" data-testid={`sin-destajo-${visita.seq}`}>
    <p className="text-[11px] font-semibold text-muted-foreground">{visita.estacion.label} · {visita.nodo.label}</p>
    <p className="text-[10px] text-muted-foreground">Salida del {fecha(visita.fecha)}. {visita.sin_destajo.texto}.</p>
  </div>
);

const ESTADO_API = {
  entregada: { label: 'Entregada', tone: 'slate' },
  lista: { label: 'Lista para entrega', tone: 'emerald' },
  rechazada: { label: 'Rechazada en calidad', tone: 'red' },
  en_flujo: { label: 'En flujo', tone: 'blue' },
  cancelada: { label: 'Cancelada con su orden', tone: 'slate' },
};
const EstadoChip = ({ unidad, flowUnit }) => {
  if (flowUnit?.estadoCodigo && UP_ESTADOS[flowUnit.estadoCodigo]) {
    const meta = UP_ESTADOS[flowUnit.estadoCodigo];
    const t = TONE[meta.tone] || TONE.slate;
    return (
      <span className={cn('inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold', t.border, t.bg, t.text)}>
        {flowUnit.estado || meta.label}
      </span>
    );
  }
  const key = unidad.estado === 'en_flujo' && unidad.calidad === 'rechazada' ? 'rechazada' : unidad.estado;
  const meta = ESTADO_API[key] || ESTADO_API.en_flujo;
  return <Chip tone={meta.tone}>{meta.label}</Chip>;
};

// ── Detalle de una Unidad de Producción (participaciones por visita + estimación) ──
const UnidadDestajoDetalle = ({ unitId, flowUnit, onBack, canEdit, onOpenTimeline, personal, onChanged }) => {
  const { data, loading, error, reload } = useApiQuery(`/destajo/unidades/${unitId}`);
  const [dialogo, setDialogo] = useState(null); // {tipo, participacion?, visita?, ajuste?}
  const cerrar = () => setDialogo(null);
  const recargar = () => { reload(); onChanged?.(); };

  if (error && !data) {
    if (error.status === 403) return <RestrictedState title="Destajo restringido" description="Tu perfil no tiene permiso para consultar el destajo." />;
    return <ErrorState description={describeError(error)} onRetry={reload} />;
  }
  if (!data) return <LoadingState label="Cargando participaciones de la unidad…" />;

  const u = data.unidad;
  const d = data.destajo;
  const registrables = canEdit && data.puede_registrar;
  const onAccion = (tipo, participacion, ajuste) => setDialogo({ tipo, participacion, ajuste });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <button
          onClick={onBack}
          className="mb-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground lg:hidden"
        >
          ← Volver a la lista
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => flowUnit && onOpenTimeline?.(flowUnit)}
            disabled={!flowUnit}
            className="font-mono text-base font-bold text-foreground enabled:hover:text-primary enabled:hover:underline disabled:cursor-default"
            title={flowUnit ? 'Abrir línea de tiempo' : 'La línea de tiempo se abre desde el tablero'}
          >
            {u.unit_code}
          </button>
          <EstadoChip unidad={u} flowUnit={flowUnit} />
          <Badge variant="outline" className="text-[10px]">{d.registros} registro(s) · {u.visitas} estación(es) completadas</Badge>
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {u.trabajo} · {u.linea.label} · Orden <span className="font-mono">{u.folio}</span>
          {u.paciente ? ` · ${u.paciente}` : ''}{u.dentista ? ` · ${u.dentista}` : ''}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <h3 className="text-sm font-semibold">Participantes por estación</h3>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Estación actual: <span className="font-medium text-foreground">{u.estado === 'entregada' ? 'Entregada' : `${u.estacion_actual.label} · ${u.estacion_actual.nodo}`}</span>.
          Solo las estaciones ya completadas (con salida registrada) generan evidencia pagable.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {data.visitas.map((v) => (v.participacion
            ? <ParticipacionCard key={v.visita_id} visita={v} canEdit={registrables} onAccion={onAccion} />
            : v.sin_destajo
              ? <EstacionSinDestajo key={v.visita_id} visita={v} />
              : <EstacionSinRegistro key={v.visita_id} visita={v} canEdit={registrables} onRegistrar={(visita) => setDialogo({ tipo: 'registrar', visita })} />))}
          {data.visitas.length === 0 && (
            <p className="col-span-full rounded-lg border border-dashed p-4 text-center text-[11px] text-muted-foreground">
              La unidad aún no ha completado ninguna estación; no hay trabajo que registrar.
            </p>
          )}
        </div>

        {/* Estimación por unidad */}
        <div className="mt-5 rounded-lg border bg-muted/30 p-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">Estimación de destajo de la unidad</h3>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Cálculo referencial del servidor con la configuración vigente a la fecha de cada trabajo. No es pago aprobado.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md border bg-card p-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Estaciones pagables</p>
              <p className="font-mono text-[15px] font-semibold text-foreground">{d.pagables}/{d.registros}</p>
            </div>
            <div className="rounded-md border bg-card p-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">No pagables · sin registro</p>
              <p className="font-mono text-[15px] font-semibold text-amber-700">{d.no_pagables + d.incidencias} · {u.visitas_sin_registro}</p>
            </div>
            <div className="rounded-md border bg-card p-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Estimado</p>
              <p className="font-mono text-[15px] font-semibold text-emerald-700">{dinero(d.estimado)}</p>
            </div>
          </div>
          {d.por_persona.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-medium text-foreground">Reparto estimado por persona</p>
              <ul className="space-y-1">
                {d.por_persona.map((e) => (
                  <li key={e.staff_id} className="flex items-center justify-between text-[12px]">
                    <span className="text-foreground/80">{e.nombre} <span className="text-muted-foreground">· {e.trabajos} trabajo(s)</span></span>
                    <span className="font-mono font-semibold text-foreground">{dinero(e.monto)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(d.no_pagables > 0 || d.incidencias > 0 || u.visitas_sin_registro > 0) && (
            <p className="mt-3 flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-700">
              <AlertCircle className="h-3 w-3 shrink-0" />
              {d.no_pagables} registro(s) no pagables, {d.incidencias} con incidencia (sin tarifa o configuración) y {u.visitas_sin_registro} estación(es) sin registro no entran en la estimación.
            </p>
          )}
        </div>
      </div>

      <ParticipacionDialog
        open={['registrar', 'corregir', 'anular', 'restaurar'].includes(dialogo?.tipo)}
        onOpenChange={(o) => { if (!o) cerrar(); }}
        modo={dialogo?.tipo ?? 'registrar'}
        visita={dialogo?.visita}
        participacion={dialogo?.participacion}
        ajuste={dialogo?.ajuste}
        personal={personal}
        onSaved={recargar}
        onConflict={reload}
      />
      <EvidenciaDialog
        open={dialogo?.tipo === 'evidencia'}
        onOpenChange={(o) => { if (!o) cerrar(); }}
        participacion={dialogo?.participacion}
        puedeEditar={registrables}
        onChanged={recargar}
      />
      <HistorialDialog
        open={dialogo?.tipo === 'historial'}
        onOpenChange={(o) => { if (!o) cerrar(); }}
        participacionId={dialogo?.participacion?.id}
      />
    </div>
  );
};

// ── Tarjeta de unidad en la lista ──
const UnidadCard = ({ unidad, flowUnit, active, onClick }) => {
  const d = unidad.destajo;
  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full rounded-lg border bg-card p-3 text-left transition-colors',
        active ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40',
      )}
      data-testid={`unidad-${unidad.unit_code}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-semibold text-foreground">{unidad.unit_code}</span>
          <EstadoChip unidad={unidad} flowUnit={flowUnit} />
        </span>
        <span className="font-mono text-[11px] font-semibold text-emerald-700">{dinero(d.estimado)}</span>
      </div>
      <p className="mt-1 truncate text-[11px] text-foreground/80">{unidad.trabajo} · <span className="font-mono">{unidad.folio}</span></p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {d.registros} registro(s) · {d.pagables} pagables · {unidad.visitas} estación(es) completadas
      </p>
      {d.responsables.length > 0 && (
        <p className="mt-1.5 line-clamp-1 text-[11px] text-foreground/80">
          <Users className="mr-1 inline h-3 w-3 text-muted-foreground" />
          {d.responsables.join(', ')}
        </p>
      )}
      {(d.no_pagables > 0 || d.incidencias > 0 || unidad.visitas_sin_registro > 0) && (
        <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-amber-700">
          <AlertCircle className="h-3 w-3" /> {d.no_pagables} no pagable(s) · {unidad.visitas_sin_registro} sin registro
          {d.incidencias > 0 ? ` · ${d.incidencias} incidencia(s)` : ''}
        </p>
      )}
    </button>
  );
};

// ── Vista principal: Destajo por Unidad de Producción ──
// Props del núcleo: canInspect (= puede registrar destajo, presentación), model (modelo de flujo: solo para abrir la
// línea de tiempo de la UP), onOpenTimeline. Los datos vienen del API; el servidor vuelve a autorizar cada acción.
const ProduccionDestajo = ({ canInspect, model, onOpenTimeline }) => {
  const { can } = useSession();
  const [selectedId, setSelectedId] = useState(null);
  const [filtro, setFiltro] = useState('todas'); // todas | pagables | no_pagables | sin_registro | incidencias
  const { data, loading, error, reload } = useApiQuery(`/destajo/unidades?filtro=${filtro}`);
  const [extra, setExtra] = useState({ items: [], cursor: null });
  const [cargandoMas, setCargandoMas] = useState(false);
  const canEdit = canInspect !== false && can('destajo.registrar');
  const personalQ = useApiQuery(canEdit ? '/destajo/personal' : null);

  useEffect(() => { setExtra({ items: [], cursor: null }); }, [data]);
  const unidades = useMemo(() => [...(data?.items ?? []), ...extra.items], [data, extra]);
  const nextCursor = extra.cursor ?? data?.next_cursor ?? null;
  const unidadDetalle = useApiQuery(selectedId ? `/produccion/tablero/unidades/${selectedId}` : null);
  const flowUnitDe = (u) => unidadDetalle.data?.unit?.uuid === u.unit_id ? unidadDetalle.data.unit : (model?.units || []).find((x) => (x.uuid && x.uuid === u.unit_id) || (!x.uuid && x.id === u.unit_code)) || null;

  const cargarMas = async () => {
    if (!nextCursor) return;
    setCargandoMas(true);
    try {
      const r = await api(`/destajo/unidades?filtro=${filtro}&cursor=${encodeURIComponent(nextCursor)}`);
      setExtra((prev) => ({ items: [...prev.items, ...r.items], cursor: r.next_cursor ?? '' }));
    } finally {
      setCargandoMas(false);
    }
  };

  if (error && !data) {
    if (error.status === 403) {
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <OwnershipBanner />
          <RestrictedState title="Destajo restringido" description="Tu perfil no tiene permiso para consultar la evidencia de destajo. Solicita el acceso al responsable del laboratorio." />
        </div>
      );
    }
    return <ErrorState description={describeError(error)} onRetry={reload} />;
  }
  if (!data) return <LoadingState label="Cargando destajo por unidad…" />;

  const agg = data.resumen;
  const selected = unidades.find((u) => u.unit_id === selectedId) || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <OwnershipBanner />
      {data.montos_visibles === false && <SinMontosBanner />}

      {/* Barra superior */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Destajo · Participantes por Unidad de Producción</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {agg.unidades} unidades
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Select value={filtro} onValueChange={(v) => { setFiltro(v); setSelectedId(null); }}>
            <SelectTrigger className="h-8 w-[230px] text-xs" aria-label="Filtro de unidades"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas las unidades</SelectItem>
              <SelectItem value="pagables">Con trabajo pagable</SelectItem>
              <SelectItem value="no_pagables">Con trabajo no pagable (sin evidencia)</SelectItem>
              <SelectItem value="sin_registro">Con estaciones sin registro</SelectItem>
              <SelectItem value="incidencias">Con incidencias (sin tarifa)</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={reload} aria-label="Actualizar" title="Actualizar">
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* KPIs de evidencia (calculados en el servidor) */}
      <div className="grid shrink-0 grid-cols-2 gap-2 border-b bg-muted/20 px-4 py-2.5 sm:grid-cols-4 sm:px-5">
        <div className="rounded-md border bg-card px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <Calculator className="h-3 w-3" /> Estimado total
          </p>
          <p className="font-mono text-[15px] font-semibold text-emerald-700">{dinero(agg.estimado_total)}</p>
        </div>
        <div className="rounded-md border bg-card px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <CheckCircle2 className="h-3 w-3" /> Trabajos pagables
          </p>
          <p className="font-mono text-[15px] font-semibold text-foreground">{agg.pagables}/{agg.registros}</p>
        </div>
        <div className="rounded-md border bg-card px-3 py-2" title="Registros que la regla vigente no paga (sin evidencia o parciales) y con incidencia (sin tarifa)">
          <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <AlertCircle className="h-3 w-3" /> Sin evidencia
          </p>
          <p className="font-mono text-[15px] font-semibold text-amber-700">
            {agg.no_pagables}{agg.incidencias > 0 && <span className="text-[11px] font-normal text-red-700"> · {agg.incidencias} incidencia(s)</span>}
          </p>
        </div>
        <div className="rounded-md border bg-card px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <ShieldAlert className="h-3 w-3" /> Estaciones sin registro
          </p>
          <p className="font-mono text-[15px] font-semibold text-amber-700">{agg.visitas_sin_registro} <span className="text-[11px] font-normal text-muted-foreground">en {agg.unidades_sin_registro} UP sin ningún registro</span></p>
        </div>
      </div>

      {unidades.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Ninguna unidad para este filtro"
          description="Ajusta el filtro o completa estaciones de una unidad desde el Tablero de Flujo."
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className={cn(
            'min-h-0 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex w-full lg:w-80',
            selected ? 'hidden lg:flex' : 'flex',
          )}>
            {unidades.map((u) => (
              <UnidadCard key={u.unit_id} unidad={u} flowUnit={flowUnitDe(u)} active={u.unit_id === selectedId} onClick={() => setSelectedId(u.unit_id)} />
            ))}
            {nextCursor && (
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={cargarMas} disabled={cargandoMas}>
                {cargandoMas ? 'Cargando…' : `Cargar más (${unidades.length} de ${data.filtrados})`}
              </Button>
            )}
          </div>

          <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <UnidadDestajoDetalle
                key={selected.unit_id}
                unitId={selected.unit_id}
                flowUnit={flowUnitDe(selected)}
                onBack={() => setSelectedId(null)}
                canEdit={canEdit}
                onOpenTimeline={onOpenTimeline}
                personal={personalQ.data?.items ?? []}
                onChanged={reload}
              />
            ) : (
              <EmptyState
                icon={UserCheck}
                title="Selecciona una unidad"
                description="Elige una Unidad de Producción para registrar y revisar los participantes por estación y ver su estimación de destajo."
              />
            )}
          </div>
        </div>
      )}

      {!canEdit && (
        <div className="flex shrink-0 items-center gap-1.5 border-t bg-amber-50/60 px-4 py-2 text-[11px] text-amber-700 sm:px-5">
          <Lock className="h-3 w-3" /> Modo solo lectura: puedes consultar la evidencia pero no registrar participantes.
        </div>
      )}
    </div>
  );
};

export default ProduccionDestajo;
