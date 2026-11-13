import SelectorBusqueda from '@/components/shared/SelectorBusqueda';
import { api } from '@/lib/api';

// ARR-06 · selector de doctores del módulo Dentistas: busca en /dentistas/buscar (q y límite en el servidor).
// `sinCliente`: solo doctores sin cliente activo (DP30), los únicos que se pueden vincular a una clínica.
export default function SelectorDentista({ soloActivos = false, sinCliente = false, excluirCliente = '', excluir = [], ...props }) {
  const base = () => { const p = new URLSearchParams({ limit: '20' }); if (soloActivos) p.set('solo_activos', 'true'); if (sinCliente) p.set('sin_cliente', 'true'); if (excluirCliente) p.set('excluir_cliente', excluirCliente); return p; };
  const buscar = async (q) => { const p = base(); if (q) p.set('q', q); return ((await api(`/dentistas/buscar?${p}`)).items ?? []).filter((d) => !excluir.includes(d.id)); };
  const resolver = async (id) => (await api(`/dentistas/buscar?${new URLSearchParams({ ids: id })}`)).items?.[0] ?? null;
  return <SelectorBusqueda buscar={buscar} resolver={resolver} etiqueta={(d) => d.nombre} detalle={(d) => d.codigo ?? ''} clave={`${soloActivos}|${sinCliente}|${excluirCliente}|${excluir.join(',')}`} {...props} />;
}
