import BarraPestanas from '@/components/ui/barra-pestanas';


// Barra de vistas de Inteligencia de negocios (SPEC-INTELIGENCIA, maqueta aprobada por David 2026-12-03): cinco vistas en la barra
// y las demás en «Más». La vista de «Más» abierta se repite en la barra. Cada vista lleva `data-testid="bi-tab-<clave>"` y
// `data-tab`; la marcada lleva `aria-current="page"`.
export const PRINCIPALES = ['hoy', 'produccion', 'calidad', 'ventas', 'metas'];

export default function BarraInteligencia({ tabs, value, onChange, left, right }) {
  const hayPrincipales = tabs.some((t) => PRINCIPALES.includes(t.id));
  const elemento = (t) => ({ id: t.id, label: t.label, testid: `bi-tab-${t.id}`, dataTab: t.id, tab: true, activo: value === t.id, onSelect: () => onChange(t.id) });
  return (
    <BarraPestanas testid="barra-pestanas-inteligencia" role="tablist" etiqueta="Vistas de Inteligencia" masTestid="inteligencia-mas" left={left} right={right}
      principales={(hayPrincipales ? tabs.filter((t) => PRINCIPALES.includes(t.id)) : tabs).map(elemento)}
      siempreMas={(hayPrincipales ? tabs.filter((t) => !PRINCIPALES.includes(t.id)) : []).map(elemento)} />
  );
}
