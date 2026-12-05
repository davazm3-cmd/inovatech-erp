import { cn } from '@/lib/utils';
import BarraPestanas from '@/components/ui/barra-pestanas';

// Barra de vistas de Producción (SPEC-PRODUCCION RP-01 y RP-02, David 2026-11-28): cuatro vistas visibles (Tablero de flujo,
// Capacidad, Riesgo de entrega y Calidad) y las demás en «Más». Calidad agrupa Inspección, No conformidades y Retrabajos en
// pestañas internas (SubpestanasCalidad). La vista de «Más» que está abierta se muestra también en la barra.
// `tabs`: las pestañas que la sesión puede abrir, en el orden de TABS de ProduccionPage. Cada pestaña lleva su `data-tab` una
// sola vez (el menú «Más» queda en el documento, oculto mientras está cerrado); Calidad lleva el de Inspección, su primera
// pestaña interna.
export const PRINCIPALES = ['tablero', 'capacidad', 'riesgo-sla'];
export const CALIDAD = ['inspeccion', 'no-conformidades', 'retrabajos'];

const Conteo = ({ n }) => (n ? <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">{n}</span> : null);

// Orden de las principales: las de PRINCIPALES, luego Calidad (que agrupa sus tres pestañas internas).
export default function BarraProduccion({ tabs, value, onChange, counts = {}, left, right }) {
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], icono: t.icon, dataTab: t.id, activo: value === t.id, onSelect: () => onChange(t.id) });
  const calidad = tabs.filter((t) => CALIDAD.includes(t.id));
  const principales = tabs.filter((t) => PRINCIPALES.includes(t.id)).map(elemento);
  if (calidad.length > 0) {
    principales.push({ id: 'calidad', label: 'Calidad', conteo: counts.inspeccion, dataTab: calidad[0].id, activo: CALIDAD.includes(value), onSelect: () => onChange(calidad[0].id) });
  }
  return (
    <BarraPestanas etiqueta="Vistas de Producción" masTestid="produccion-mas" left={left} right={right} principales={principales}
      siempreMas={tabs.filter((t) => !PRINCIPALES.includes(t.id) && !CALIDAD.includes(t.id)).map(elemento)} />
  );
}

// Pestañas internas de Calidad (RP-02), cada una con su conteo.
export function SubpestanasCalidad({ tabs, value, onChange, counts = {} }) {
  const calidad = tabs.filter((t) => CALIDAD.includes(t.id));
  if (!CALIDAD.includes(value) || calidad.length < 2) return null;
  return (
    <div role="tablist" aria-label="Calidad" className="flex shrink-0 gap-1 px-3 pt-3 sm:px-5">
      {calidad.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} data-subtab={t.id} onClick={() => onChange(t.id)}
          className={cn('flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors',
            value === t.id ? 'border-primary bg-primary/5 font-semibold text-primary' : 'bg-card text-muted-foreground hover:text-foreground')}>
          {t.label} <Conteo n={counts[t.id]} />
        </button>
      ))}
    </div>
  );
}
