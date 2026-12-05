import BarraPestanas from '@/components/ui/barra-pestanas';


// Barra de vistas de Dentistas (SPEC-DENTISTAS RD-01, maqueta aprobada por David 2026-12-04): tres vistas principales y
// Notas internas y Archivos en «Más». La vista de «Más» abierta se muestra también en la barra. Cada vista lleva
// `data-testid="dent-tab-<clave>"` y `data-tab`; la marcada lleva `aria-current="page"`.
export const PRINCIPALES = ['clinicas', 'doctores', 'historial'];

export default function BarraDentistas({ tabs, value, onChange, counts = {}, left, right }) {
  const hayPrincipales = tabs.some((t) => PRINCIPALES.includes(t.id));
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], testid: `dent-tab-${t.id}`, dataTab: t.id, tab: true, activo: value === t.id, onSelect: () => onChange(t.id) });
  return (
    <BarraPestanas testid="barra-pestanas-dentistas" role="tablist" etiqueta="Pestañas de Dentistas" masTestid="dentistas-mas" left={left} right={right}
      principales={(hayPrincipales ? tabs.filter((t) => PRINCIPALES.includes(t.id)) : tabs).map(elemento)}
      siempreMas={(hayPrincipales ? tabs.filter((t) => !PRINCIPALES.includes(t.id)) : []).map(elemento)} />
  );
}
