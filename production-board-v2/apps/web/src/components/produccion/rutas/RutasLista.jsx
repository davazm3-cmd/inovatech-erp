import { useMemo, useState } from 'react';
import { Route as RouteIcon, Workflow, ChevronRight, Layers, Plus, Power, Package, Factory } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { cn } from '@/lib/utils';
import { EmptyState } from '../StateViews';
import { TIPOS_NODO, categoriaDeLinea, toneDot } from './constantes';
import { Chip, SubHeader, useAccion, useConfirmacion } from './comun';
import { useEntorno } from '@/lib/session';

// Listado de rutas por línea (tipo de trabajo). Cada tarjeta resume la versión vigente (publicada o, si no hay, el
// borrador), sus variantes del catálogo y las UP en curso. Activar/desactivar es un comando con revisión.
const RutasLista = ({ data, reload, puedeEditar, onEdit, onNueva }) => {
  const entorno = useEntorno();
  const [filtroLinea, setFiltroLinea] = useState('all');
  const [mostrarInactivas, setMostrarInactivas] = useState(true);
  const { ejecutar, busy } = useAccion();
  const { confirmar, dialogo } = useConfirmacion();
  const routes = data.routes;

  const filtradas = useMemo(
    () => routes.filter((r) => (filtroLinea === 'all' || r.line.id === filtroLinea) && (mostrarInactivas || r.active)),
    [routes, filtroLinea, mostrarInactivas],
  );

  const cambiarActiva = async (r) => {
    const ok = await confirmar({
      titulo: r.active ? `Desactivar ${r.code}` : `Activar ${r.code}`,
      descripcion: r.active
        ? <p>Una ruta inactiva no se usa para incorporar trabajos nuevos. Las UP en curso conservan su versión. No se puede desactivar si alguna variante del catálogo la propone.</p>
        : <p>La ruta volverá a estar disponible para el ruteo del catálogo y la incorporación (si tiene versión publicada).</p>,
      accion: r.active ? 'Desactivar' : 'Activar',
      peligro: r.active,
    });
    if (!ok) return;
    const res = await ejecutar(`/produccion/rutas/${r.id}`, { expected_revision: r.revision, active: !r.active }, {
      success: r.active ? `Ruta ${r.code} desactivada` : `Ruta ${r.code} activada`, onConflict: reload,
    });
    if (res) reload();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={RouteIcon} title="Rutas de producción" count={routes.length}>
        <span className="hidden text-[11px] text-muted-foreground sm:inline">Tipo de trabajo:</span>
        <Select value={filtroLinea} onValueChange={setFiltroLinea}>
          <SelectTrigger className="h-7 w-[150px] text-[11px]" aria-label="Tipo de trabajo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            {data.lines.map((l) => (
              <SelectItem key={l.id} value={l.id}>{l.label}{l.active ? '' : ' (inactiva)'}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input type="checkbox" className="h-3.5 w-3.5" checked={mostrarInactivas} onChange={(e) => setMostrarInactivas(e.target.checked)} />
          Mostrar inactivas
        </label>
        {puedeEditar && (
          <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={onNueva}>
            <Plus className="h-3.5 w-3.5" /> Nueva ruta
          </Button>
        )}
      </SubHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <p className="mb-3 text-[11px] text-muted-foreground">
          Cada ruta define la secuencia de nodos de una variante de trabajo y termina en Calidad → Entrega. Una estación física puede aparecer en varias rutas.
          {entorno === 'desarrollo' && ' Las rutas y versiones de la semilla son ejemplos, no rutas aprobadas por el laboratorio.'}
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtradas.map((r) => {
            const nodos = r.current?.nodes ?? [];
            return (
              <div key={r.id} data-ruta={r.code} className={cn('flex flex-col rounded-lg border bg-card p-3.5 transition-colors hover:border-primary/40', !r.active && 'opacity-70')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] text-muted-foreground">{r.code}</p>
                    <h3 className="mt-0.5 text-sm font-semibold text-foreground">{r.name}</h3>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{r.variant || 'Sin descripción de variante'}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {r.published_version !== null
                      ? <Chip tone="emerald">Publicada</Chip>
                      : <Chip tone="orange">Sin publicar</Chip>}
                    {r.draft_version !== null && <Chip tone="amber">Borrador v{r.draft_version}</Chip>}
                    {!r.active && <Chip tone="slate">Inactiva</Chip>}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px]">
                  <SpecialtyBadge category={categoriaDeLinea(r.line.code)} label={r.line.label} />
                  {r.current && (
                    <span className="rounded-full border border-border bg-muted/50 px-1.5 py-0.5 font-medium text-muted-foreground">
                      v{r.current.version}{r.current.status === 'borrador' ? '-borrador' : ''}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-muted-foreground"><Layers className="h-3 w-3" /> {nodos.length} nodos</span>
                </div>

                {/* Mini secuencia de nodos (color por tipo de nodo) */}
                <div className="mt-3 flex flex-wrap items-center gap-1" aria-label="Secuencia de nodos">
                  {nodos.slice(0, 5).map((n, i) => (
                    <span key={n.ordinal} className="inline-flex items-center gap-1" title={`${n.ordinal}. ${n.label} · ${TIPOS_NODO[n.node_type]?.label}`}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(TIPOS_NODO[n.node_type]?.tone))} />
                      {i < Math.min(nodos.length, 5) - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground/40" />}
                    </span>
                  ))}
                  {nodos.length > 5 && <span className="text-[10px] text-muted-foreground">+{nodos.length - 5}</span>}
                  {!nodos.length && <span className="text-[10px] text-muted-foreground">{r.current ? 'Sin nodos' : r.versions_count ? 'Solo versiones archivadas' : 'Sin versiones'}</span>}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1" title="Variantes del catálogo que proponen esta ruta"><Package className="h-3 w-3" /> {r.catalog_items} variantes</span>
                  <span className="inline-flex items-center gap-1" title="Unidades de producción en curso con alguna versión de esta ruta"><Factory className="h-3 w-3" /> {r.units_in_progress} UP en curso</span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
                  {puedeEditar ? (
                    <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground" disabled={busy} onClick={() => cambiarActiva(r)}>
                      <Power className="h-3.5 w-3.5" /> {r.active ? 'Desactivar' : 'Activar'}
                    </Button>
                  ) : <span />}
                  <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => onEdit(r)}>
                    <Workflow className="h-3.5 w-3.5" /> {puedeEditar ? 'Abrir editor' : 'Ver ruta'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {filtradas.length === 0 && (
          <EmptyState
            icon={RouteIcon}
            title={routes.length ? 'No hay rutas para este tipo de trabajo' : 'Aún no hay rutas de producción'}
            description={puedeEditar ? 'Cambia el filtro o crea una nueva ruta desde el editor.' : 'Cambia el filtro o pide a coordinación que configure las rutas.'}
          />
        )}
      </div>
      {dialogo}
    </div>
  );
};

export default RutasLista;
