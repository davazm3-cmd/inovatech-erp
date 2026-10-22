import { Wrench, CheckCircle2, Coins, Hourglass, Target, Repeat } from 'lucide-react';
import { FLOW_COSTS } from '@/data/flow';
import { ORIGEN_RETRABAJO } from '@/lib/calidad';
import { fmtMXN, fmtHours } from '@/lib/flow';
import { FlowKpi, FlowNote } from '@/components/flow/shared';

// Resumen de Retrabajos: abiertos, cerrados, origen predominante, costo de referencia y tiempo en retrabajo. Lee
// la misma lista que la pestaña Retrabajos. El tiempo es real: de la creación al cierre (o hasta ahora si sigue abierto).
const RetrabajosResumen = ({ resumen, repeticiones, model }) => {
  const base = resumen ?? {abiertos: 0, cerrados: 0, total: 0, porCausa: [], horas: 0, promedioCierre: null};
  const causaTop = base.porCausa[0];
  const m = {...base,
    causaTop: causaTop ? {label: ORIGEN_RETRABAJO[causaTop[0]] || causaTop[0], n: causaTop[1]} : null,
    costo: FLOW_COSTS.disponible ? base.abiertos * FLOW_COSTS.costoRetrabajoPU : null,
    costoTotal: FLOW_COSTS.disponible ? base.total * FLOW_COSTS.costoRetrabajoPU : null};

  return (
    <div className="shrink-0 space-y-2 border-b bg-background px-4 py-3 sm:px-6">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <FlowKpi label="Unidades en retrabajo" value={model?.calidad?.retrabajosActivos ?? m.abiertos} sub={`${m.abiertos} registros abiertos`} tone={(model?.calidad?.retrabajosActivos ?? m.abiertos) > 0 ? 'amber' : undefined} icon={Wrench} />
        <FlowKpi label="Retrabajos cerrados" value={m.cerrados} sub={m.promedioCierre == null ? 'completados' : `cierre medio ${fmtHours(m.promedioCierre)}`} icon={CheckCircle2} />
        <FlowKpi
          label="Origen principal"
          value={m.causaTop ? m.causaTop.label : '—'}
          sub={m.causaTop ? `${m.causaTop.n} de ${base.total} · ${m.porCausa.map(([k, n]) => `${ORIGEN_RETRABAJO[k] || k} ${n}`).join(' · ')}` : 'sin registros'}
          icon={Target}
          className="[&>p:nth-child(2)]:text-base"
        />
        <FlowKpi label="Costo del retrabajo" value={fmtMXN(m.costo)} sub={m.costo == null ? 'sin permiso o sin costos configurados' : `abiertos · ${fmtMXN(m.costoTotal)} acumulado`} tone={m.costo > 0 ? 'red' : undefined} icon={Coins} />
        <FlowKpi label="Repeticiones" value={repeticiones?.total ?? 0} sub={repeticiones?.porMotivo?.length ? repeticiones.porMotivo.map((r) => `${r.reason_label} ${r.total}`).join(' · ') : 'órdenes de repetición; no suman a retrabajos'} icon={Repeat} />
        <FlowKpi label="Tiempo en retrabajo" value={fmtHours(m.horas)} sub="acumulado de los abiertos (real)" icon={Hourglass} />
      </div>
      <FlowNote>
        El costo usa el costo de referencia por retrabajo configurado por el laboratorio ({FLOW_COSTS.disponible ? fmtMXN(FLOW_COSTS.costoRetrabajoPU) : '—'}); el tiempo se mide con las fechas registradas.
        «Unidades en retrabajo» es el número de UP con un retrabajo abierto; el KPI global de Retrabajo usa el mismo conteo.
      </FlowNote>
      {/* decisión de David, 2026-10-21 (43): repeticiones por mes y por motivo; el trato de cobro no pesa el conteo. */}
      {repeticiones?.porMes?.length > 0 && (
        <FlowNote>
          Repeticiones por mes: {repeticiones.porMes.map((m) => `${m.mes} · ${m.total} (${m.porMotivo.map((r) => `${r.reason_label} ${r.total}`).join(', ')})`).join(' — ')}.
        </FlowNote>
      )}
    </div>
  );
};

export default RetrabajosResumen;
