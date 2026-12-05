import BarraPestanas from '@/components/ui/barra-pestanas';


// Barra de vistas de Finanzas (SPEC-FINANZAS RF-01 y RF-02, maqueta aprobada por David 2026-12-03): cinco vistas principales y
// las demás en «Más». La vista de «Más» abierta se muestra también en la barra. Quien solo abre vistas de «Más» (p. ej. «Pagos y
// costos», que solo ve Nómina productiva) las ve directo en la barra, sin «Más». Cada vista lleva `data-testid="fin-tab-<clave>"`
// y `data-tab`; la marcada lleva `aria-current="page"`.
export const PRINCIPALES = ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad'];

export default function BarraFinanzas({ tabs, value, onChange, counts = {}, left, right }) {
  const hayPrincipales = tabs.some((t) => PRINCIPALES.includes(t.id));
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], testid: `fin-tab-${t.id}`, dataTab: t.id, tab: true, activo: value === t.id, onSelect: () => onChange(t.id) });
  return (
    <BarraPestanas testid="barra-pestanas-finanzas" role="tablist" etiqueta="Pestañas de Finanzas" masTestid="finanzas-mas" left={left} right={right}
      principales={(hayPrincipales ? tabs.filter((t) => PRINCIPALES.includes(t.id)) : tabs).map(elemento)}
      siempreMas={(hayPrincipales ? tabs.filter((t) => !PRINCIPALES.includes(t.id)) : []).map(elemento)} />
  );
}
