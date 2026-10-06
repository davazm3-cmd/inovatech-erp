import { useState } from 'react';
import {
  GitBranch, FileCheck2, CheckCircle2, XCircle, AlertTriangle, Archive, Trash2, Copy, FilePlus2, Workflow, ChevronRight, Factory,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { EmptyState } from '../StateViews';
import { ESTADO_VERSION, TIPOS_NODO, fechaHora } from './constantes';
import { Chip, SubHeader, estadoConsulta, useAccion, useConfirmacion, usePermisosRutas } from './comun';

// Versiones publicadas, borradores y archivadas de una ruta, con la validación del servidor y los comandos de ciclo de
// vida: crear borrador (desde la publicada o vacío), publicar (archiva la anterior), archivar y descartar borrador.
const VersionesRuta = ({ routes, routeId, onSelect, onEditar, onChanged }) => {
  const { puedeEditar, zona } = usePermisosRutas();
  const seleccion = routeId ?? routes[0]?.id ?? null;
  const detalle = useApiQuery(seleccion ? `/produccion/rutas/${seleccion}` : null);
  const { ejecutar, busy } = useAccion();
  const { confirmar, dialogo } = useConfirmacion();
  const [abiertas, setAbiertas] = useState({});

  if (!routes.length) return <EmptyState icon={GitBranch} title="Aún no hay rutas" description="Crea una ruta desde el editor para versionarla." />;
  const estado = estadoConsulta(detalle, { cargando: 'Cargando versiones…' });

  const data = detalle.data;
  const versiones = data?.versions ?? [];
  const borrador = versiones.find((v) => v.status === 'borrador');
  const publicada = versiones.find((v) => v.status === 'publicada');
  const validacion = data?.validation;
  const pendientes = validacion ? validacion.reglas.filter((r) => !r.ok) : [];
  const bloqueos = pendientes.filter((r) => r.severidad === 'bloqueante');

  const despues = (res) => { if (res) { detalle.reload(); onChanged?.(); } };
  const conflicto = () => { detalle.reload(); onChanged?.(); };

  const publicar = async () => {
    const ok = await confirmar({
      titulo: `Publicar ${data.route.code} · v${borrador.version}`,
      descripcion: (
        <>
          <p>La versión v{borrador.version} pasará a ser la versión activa de la ruta para nuevas incorporaciones.</p>
          {publicada && <p>La versión v{publicada.version} se archivará. Las {publicada.units_in_progress} UP en curso con v{publicada.version} la conservan hasta terminar.</p>}
          {pendientes.length > 0 && <p className="text-amber-700">Advertencias: {pendientes.map((r) => r.label).join('; ')}.</p>}
        </>
      ),
      accion: 'Publicar versión',
    });
    if (!ok) return;
    despues(await ejecutar(`/produccion/rutas/${data.route.id}/versiones/${borrador.version}/publicacion`, { expected_revision: data.route.revision }, {
      success: (r) => `v${r.version} publicada${r.archived_version ? ` · v${r.archived_version} archivada` : ''}`, onConflict: conflicto,
    }));
  };
  const archivar = async (v) => {
    const ok = await confirmar({
      titulo: `Archivar v${v.version} de ${data.route.code}`,
      descripcion: <p>La ruta quedará sin versión publicada: no podrá asignarse en el catálogo ni usarse en incorporaciones nuevas hasta publicar otra. Las UP en curso conservan su versión.</p>,
      accion: 'Archivar', peligro: true,
    });
    if (!ok) return;
    despues(await ejecutar(`/produccion/rutas/${data.route.id}/versiones/${v.version}/archivo`, { expected_revision: data.route.revision }, {
      success: `v${v.version} archivada`, onConflict: conflicto,
    }));
  };
  const descartar = async (v) => {
    const ok = await confirmar({
      titulo: `Descartar el borrador v${v.version}`,
      descripcion: <p>Se eliminan el borrador y sus {v.nodes.length} nodos. Las versiones publicadas y archivadas no cambian.</p>,
      accion: 'Descartar borrador', peligro: true,
    });
    if (!ok) return;
    despues(await ejecutar(`/produccion/rutas/${data.route.id}/versiones/${v.version}/descarte`, { expected_revision: data.route.revision }, {
      success: `Borrador v${v.version} descartado`, onConflict: conflicto,
    }));
  };
  const crearBorrador = async (origen) => {
    const res = await ejecutar(`/produccion/rutas/${data.route.id}/versiones`, { expected_revision: data.route.revision, origen }, {
      success: (r) => `Borrador v${r.version} creado`, onConflict: conflicto,
    });
    despues(res);
    if (res) onEditar(data.route.id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={GitBranch} title="Versiones publicadas y borradores">
        <Select value={seleccion ?? ''} onValueChange={onSelect}>
          <SelectTrigger className="h-7 w-[260px] text-[11px]" aria-label="Ruta"><SelectValue /></SelectTrigger>
          <SelectContent>
            {routes.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.code} · {r.name} · {r.published_version !== null ? `v${r.published_version}` : r.draft_version !== null ? `v${r.draft_version}-borrador` : 'sin versión'}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SubHeader>

      {estado || (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            {/* Historial de versiones */}
            <div>
              <h3 className="text-sm font-semibold">Historial de versiones · {data.route.name}</h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Solo una versión puede estar publicada (activa) a la vez; las archivadas son consultables y las UP en curso conservan la versión con la que se incorporaron.
              </p>
              <ol className="mt-3 space-y-2">
                {versiones.map((v) => (
                  <li key={v.version} data-version={v.version} className={cn('rounded-lg border bg-card p-3',
                    v.status === 'publicada' ? 'border-emerald-200' : v.status === 'borrador' ? 'border-amber-200' : 'border-border')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold">v{v.version}</span>
                        <Chip tone={ESTADO_VERSION[v.status].tone}>{ESTADO_VERSION[v.status].label}</Chip>
                        <span className="text-[10px] text-muted-foreground">{v.nodes.length} nodos</span>
                        {v.units_in_progress > 0 && <span className="inline-flex items-center gap-1 text-[10px] text-blue-700"><Factory className="h-3 w-3" /> {v.units_in_progress} UP en curso</span>}
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {v.status === 'publicada' ? `Publicada ${fechaHora(v.published_at, zona)}` : v.status === 'archivada' ? `Archivada ${fechaHora(v.archived_at, zona)}` : `Creada ${fechaHora(v.created_at, zona)}`}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">{v.notes || 'Sin notas.'}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground/70">
                      Creó {v.created_by}{v.published_by ? ` · publicó ${v.published_by}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button type="button" className="text-[10px] text-primary underline-offset-2 hover:underline" onClick={() => setAbiertas((p) => ({ ...p, [v.version]: !p[v.version] }))}>
                        {abiertas[v.version] ? 'Ocultar nodos' : 'Ver nodos'}
                      </button>
                      {puedeEditar && v.status === 'borrador' && (
                        <>
                          <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-[10px]" onClick={() => onEditar(data.route.id)}><Workflow className="h-3 w-3" /> Editar borrador</Button>
                          <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-[10px] text-red-600" disabled={busy} onClick={() => descartar(v)}><Trash2 className="h-3 w-3" /> Descartar</Button>
                        </>
                      )}
                      {puedeEditar && v.status === 'publicada' && (
                        <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-[10px] text-muted-foreground" disabled={busy} onClick={() => archivar(v)}><Archive className="h-3 w-3" /> Archivar</Button>
                      )}
                    </div>
                    {abiertas[v.version] && (
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {v.nodes.map((n, i) => (
                          <span key={n.ordinal} className="inline-flex items-center gap-1">
                            <span className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-muted/40 px-2 text-[10px] text-muted-foreground" title={`${TIPOS_NODO[n.node_type]?.label} · ${n.station_label} · ${n.estimated_minutes ?? '—'} min`}>
                              {n.label}
                            </span>
                            {i < v.nodes.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground/40" />}
                          </span>
                        ))}
                        {!v.nodes.length && <span className="text-[10px] text-muted-foreground">Sin nodos.</span>}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {!versiones.length && <p className="mt-3 text-[11px] text-muted-foreground">La ruta no tiene versiones.</p>}
            </div>

            {/* Validación antes de publicar */}
            <div className="h-fit rounded-lg border bg-card p-3.5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold"><FileCheck2 className="h-4 w-4 text-primary" /> Validación antes de publicar</h3>
              {borrador ? (
                <>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Verificaciones del borrador v{borrador.version} (calculadas en el servidor) antes de convertirlo en la versión activa.</p>
                  <ul className="mt-3 space-y-2">
                    {validacion.reglas.map((r) => (
                      <li key={r.id} data-regla={r.id} className="flex items-start gap-2 text-[12px]">
                        {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                          : r.severidad === 'bloqueante' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                            : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
                        <span>
                          <span className={cn(r.ok ? 'text-foreground' : r.severidad === 'bloqueante' ? 'text-red-700' : 'text-amber-700')}>{r.label}</span>
                          {!r.ok && <span className="block text-[11px] text-muted-foreground">{r.detalle}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className={cn('mt-3 flex items-center gap-2 rounded-md px-3 py-2 text-[11px] font-medium',
                    validacion.publicable ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
                    {validacion.publicable ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    {validacion.publicable
                      ? `Listo para publicar${pendientes.length ? ` (${pendientes.length} advertencia${pendientes.length === 1 ? '' : 's'})` : ''}.`
                      : `${bloqueos.length} verificación(es) pendiente(s).`}
                  </div>
                  {puedeEditar && (
                    <Button size="sm" className="mt-3 w-full gap-1.5" disabled={!validacion.publicable || busy} onClick={publicar}>
                      <FileCheck2 className="h-4 w-4" /> Publicar versión
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {publicada ? `La versión publicada v${publicada.version} ya superó la validación. Para cambiarla crea un borrador nuevo.` : 'La ruta no tiene borrador ni versión publicada.'}
                  </p>
                  {puedeEditar && (
                    <div className="mt-3 grid gap-2">
                      {publicada && (
                        <Button size="sm" className="gap-1.5" disabled={busy} onClick={() => crearBorrador('publicada')}>
                          <Copy className="h-4 w-4" /> Crear borrador desde v{publicada.version}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => crearBorrador('vacia')}>
                        <FilePlus2 className="h-4 w-4" /> Crear borrador vacío
                      </Button>
                    </div>
                  )}
                </>
              )}
              {data.catalog_items.length > 0 && (
                <p className="mt-3 text-[10px] text-muted-foreground">
                  Variantes del catálogo con esta ruta: {data.catalog_items.map((i) => i.display_name).join(', ')}.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {dialogo}
    </div>
  );
};

export default VersionesRuta;
