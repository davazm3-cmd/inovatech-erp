import { useMemo } from 'react';
import { Wrench, CheckCircle2, Coins, Hourglass, Target } from 'lucide-react';
import { FLOW_COSTS } from '@/data/flow';
import { ORIGEN_RETRABAJO } from '@/lib/calidad';
import { fmtMXN, fmtHours } from '@/lib/flow';
import { FlowKpi, FlowNote } from '@/components/flow/shared';

// Resumen de Retrabajos: abiertos, cerrados, origen predominante, costo de referencia y tiempo en retrabajo. Lee
// la misma lista que la pestaña Retrabajos. El tiempo es real: de la creación al cierre (o hasta ahora si sigue abierto).
const RetrabajosResumen = ({ reworkList = [], model }) => {
  const m = useMemo(() => {
    const abiertos = reworkList.filter((r) => r.status !== 'completado');
    const cerrados = reworkList.filter((r) => r.status === 'completado');
    const porCausa = Object.entries(reworkList.reduce((acc, r) => { acc[r.origin] = (acc[r.origin] || 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]);
    const causaTop = porCausa[0];
    const ahora = Date.now();
    const horasAbiertos = abiertos.reduce((a, r) => a + (ahora - new Date(r.created_at).getTime()) / 3600000, 0);
    const horasCerrados = cerrados.reduce((a, r) => a + (new Date(r.completed_at).getTime() - new Date(r.created_at).getTime()) / 3600000, 0);
    const costos = FLOW_COSTS.disponible;
    return {
      abiertos: abiertos.length,
      cerrados: cerrados.length,
      causaTop: causaTop ? { label: ORIGEN_RETRABAJO[causaTop[0]] || causaTop[0], n: causaTop[1] } : null,
      porCausa,
      costo: costos ? abiertos.length * FLOW_COSTS.costoRetrabajoPU : null,
      costoTotal: costos ? reworkList.length * FLOW_COSTS.costoRetrabajoPU : null,
      horas: horasAbiertos,
      promedioCierre: cerrados.length ? horasCerrados / cerrados.length : null,
    };
  }, [reworkList]);

  return (
    <div className="shrink-0 space-y-2 border-b bg-background px-4 py-3 sm:px-6">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <FlowKpi label="Unidades en retrabajo" value={model?.calidad?.retrabajosActivos ?? m.abiertos} sub={`${m.abiertos} registros abiertos`} tone={(model?.calidad?.retrabajosActivos ?? m.abiertos) > 0 ? 'amber' : undefined} icon={Wrench} />
        <FlowKpi label="Retrabajos cerrados" value={m.cerrados} sub={m.promedioCierre == null ? 'completados' : `cierre medio ${fmtHours(m.promedioCierre)}`} icon={CheckCircle2} />
        <FlowKpi
          label="Origen principal"
          value={m.causaTop ? m.causaTop.label : '—'}
          sub={m.causaTop ? `${m.causaTop.n} de ${reworkList.length} · ${m.porCausa.map(([k, n]) => `${ORIGEN_RETRABAJO[k] || k} ${n}`).join(' · ')}` : 'sin registros'}
          icon={Target}
          className="[&>p:nth-child(2)]:text-base"
        />
        <FlowKpi label="Costo del retrabajo" value={fmtMXN(m.costo)} sub={m.costo == null ? 'sin permiso o sin costos configurados' : `abiertos · ${fmtMXN(m.costoTotal)} acumulado`} tone={m.costo > 0 ? 'red' : undefined} icon={Coins} />
        <FlowKpi label="Tiempo en retrabajo" value={fmtHours(m.horas)} sub="acumulado de los abiertos (real)" icon={Hourglass} />
      </div>
      <FlowNote>
        El costo usa el costo de referencia por retrabajo configurado por el laboratorio ({FLOW_COSTS.disponible ? fmtMXN(FLOW_COSTS.costoRetrabajoPU) : '—'}); el tiempo se mide con las fechas registradas.
        «Unidades en retrabajo» es el número de UP con un retrabajo abierto; el KPI global de Retrabajo usa el mismo conteo.
      </FlowNote>
    </div>
  );
};

export default RetrabajosResumen;
