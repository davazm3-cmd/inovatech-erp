import { useState } from 'react';
import { MapPin, Plus, ArrowUp, ArrowDown, Pencil, Power, Factory, Users, Rows3, Gauge, Route as RouteIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { TIPOS_ESTACION } from './constantes';
import { AvisoSoloLectura, Chip, SubHeader, estadoConsulta, useAccion, useConfirmacion, usePermisosRutas } from './comun';

const VACIA = { label: '', code: '', description: '', kind: 'operativa', responsible_user_id: '', site_id: '', on_board: true };

// Formulario de estación (alta o edición). El servidor valida unicidad de Calidad/Entrega, responsable interno activo,
// sede activa y largo de los textos; los mensajes del rechazo se muestran tal cual.
function DialogoEstacion({ abierta, estacion, users, sites, onClose, onSaved }) {
  const { ejecutar, busy } = useAccion();
  const [f, setF] = useState(VACIA);
  const [inicial, setInicial] = useState(null);
  if (abierta && inicial !== (estacion?.id ?? 'nueva')) {
    setInicial(estacion?.id ?? 'nueva');
    setF(estacion ? {
      label: estacion.label, code: estacion.code, description: estacion.description ?? '', kind: estacion.kind,
      responsible_user_id: estacion.responsible?.id ?? '', site_id: estacion.site?.id ?? '', on_board: estacion.on_board,
    } : VACIA);
  }
  const cerrar = () => { setInicial(null); onClose(); };
  const guardar = async () => {
    if (!f.label.trim()) { toast.error('Indica el nombre de la estación'); return; }
    const comunes = { label: f.label, description: f.description || null, kind: f.kind, on_board: f.on_board,
      responsible_user_id: f.responsible_user_id || null, site_id: f.site_id || null };
    const res = estacion
      ? await ejecutar(`/produccion/estaciones/${estacion.id}`, { expected_revision: estacion.revision, ...comunes }, { success: 'Estación guardada', onConflict: onSaved })
      : await ejecutar('/produccion/estaciones', { ...comunes, code: f.code.trim() || null }, { success: (r) => `Estación ${r.station_code} creada` });
    if (res) { onSaved(); cerrar(); }
  };
  return (
    <Dialog open={abierta} onOpenChange={(o) => { if (!o) cerrar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{estacion ? `Editar estación · ${estacion.code}` : 'Nueva estación física'}</DialogTitle>
          <DialogDescription>Puesto de trabajo real del laboratorio. Solo puede haber una estación activa de Calidad y una de Entrega.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label className="text-xs" htmlFor="est-nombre">Nombre</Label>
            <Input id="est-nombre" value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} className="h-8 text-xs" />
          </div>
          {!estacion && (
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="est-codigo">Código (opcional)</Label>
              <Input id="est-codigo" value={f.code} maxLength={31} placeholder="se genera del nombre" onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} className="h-8 font-mono text-xs" />
            </div>
          )}
          <div className="grid min-w-0 gap-1.5">
            <Label className="text-xs">Tipo</Label>
            <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v })}>
              <SelectTrigger className="h-8 text-xs" aria-label="Tipo de estación"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(TIPOS_ESTACION).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label className="text-xs" htmlFor="est-desc">Descripción breve</Label>
            <Input id="est-desc" value={f.description} maxLength={200} placeholder="Ej. Digitalización de modelos" onChange={(e) => setF({ ...f, description: e.target.value })} className="h-8 text-xs" />
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label className="text-xs">Responsable</Label>
            <Select value={f.responsible_user_id || 'none'} onValueChange={(v) => setF({ ...f, responsible_user_id: v === 'none' ? '' : v })}>
              <SelectTrigger className="h-8 min-w-0 text-xs" aria-label="Responsable"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sin responsable</SelectItem>
                {users.map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name}{u.position ? ` · ${u.position}` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label className="text-xs">Sede</Label>
            <Select value={f.site_id || 'none'} onValueChange={(v) => setF({ ...f, site_id: v === 'none' ? '' : v })}>
              <SelectTrigger className="h-8 min-w-0 text-xs" aria-label="Sede"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sin sede</SelectItem>
                {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <Switch checked={f.on_board} onCheckedChange={(v) => setF({ ...f, on_board: v })} aria-label="Mostrar en el tablero" />
            Mostrar como columna en el Tablero de Flujo
          </label>
          {estacion && !f.on_board && estacion.on_board && estacion.units_here > 0 && (
            <p className="text-[11px] text-amber-700 sm:col-span-2">La estación tiene {estacion.units_here} UP en curso: dejará de mostrarse como columna del tablero, pero las UP siguen en ella.</p>
          )}
          {estacion && f.kind !== estacion.kind && (
            <p className="text-[11px] text-amber-700 sm:col-span-2">El tipo define las compuertas de Calidad y Entrega: no se cambia si la estación se usa en una versión publicada o tiene UP en curso.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={cerrar}>Cancelar</Button>
          <Button size="sm" disabled={busy} onClick={guardar}>{estacion ? 'Guardar estación' : 'Crear estación'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoLinea({ abierta, linea, onClose, onSaved }) {
  const { ejecutar, busy } = useAccion();
  const [f, setF] = useState({ label: '', code: '' });
  const [inicial, setInicial] = useState(null);
  if (abierta && inicial !== (linea?.id ?? 'nueva')) {
    setInicial(linea?.id ?? 'nueva');
    setF({ label: linea?.label ?? '', code: '' });
  }
  const cerrar = () => { setInicial(null); onClose(); };
  const guardar = async () => {
    if (!f.label.trim()) { toast.error('Indica el nombre de la línea'); return; }
    const res = linea
      ? await ejecutar(`/produccion/lineas/${linea.id}`, { expected_revision: linea.revision, label: f.label }, { success: 'Línea guardada', onConflict: onSaved })
      : await ejecutar('/produccion/lineas', { label: f.label, code: f.code.trim() || null }, { success: (r) => `Línea ${r.line_code} creada` });
    if (res) { onSaved(); cerrar(); }
  };
  return (
    <Dialog open={abierta} onOpenChange={(o) => { if (!o) cerrar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{linea ? `Editar línea · ${linea.code}` : 'Nueva línea de producción'}</DialogTitle>
          <DialogDescription>La línea organiza quién produce (por ejemplo Fija, Removible, Implanto). Cada ruta pertenece a una línea.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="lin-nombre">Nombre</Label>
            <Input id="lin-nombre" value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} className="h-8 text-xs" />
          </div>
          {!linea && (
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="lin-codigo">Código (opcional)</Label>
              <Input id="lin-codigo" value={f.code} maxLength={31} placeholder="se genera del nombre" onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} className="h-8 font-mono text-xs" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={cerrar}>Cancelar</Button>
          <Button size="sm" disabled={busy} onClick={guardar}>{linea ? 'Guardar línea' : 'Crear línea'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Estaciones físicas y líneas de producción: alta, edición, orden, responsable y activación. La capacidad por estación
// (produccion.capacidad) y los plazos por línea (produccion.plazos) se muestran como referencia: son configuración
// versionada que se edita en Configuración.
const EstacionesLineas = ({ onChanged }) => {
  const { puedeEditar } = usePermisosRutas();
  const estaciones = useApiQuery('/produccion/estaciones');
  const lineas = useApiQuery('/produccion/lineas');
  const { ejecutar, busy } = useAccion();
  const { confirmar, dialogo } = useConfirmacion();
  const [editEst, setEditEst] = useState(null); // {estacion|null}
  const [editLin, setEditLin] = useState(null);

  const estado = estadoConsulta(estaciones, { cargando: 'Cargando estaciones…' }) || estadoConsulta(lineas, { cargando: 'Cargando líneas…' });
  if (estado) return estado;
  const { stations, users, sites, capacity_configured: capacidadConfigurada } = estaciones.data;
  const recargar = () => { estaciones.reload(); lineas.reload(); onChanged?.(); };

  const mover = async (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= stations.length) return;
    const orden = [...stations];
    [orden[i], orden[j]] = [orden[j], orden[i]];
    const res = await ejecutar('/produccion/estaciones/orden', { items: orden.map((s) => ({ id: s.id, expected_revision: s.revision })) }, {
      success: 'Orden de estaciones guardado', onConflict: recargar,
    });
    if (res) recargar();
  };
  const activarEstacion = async (s) => {
    const ok = await confirmar({
      titulo: s.active ? `Desactivar ${s.label}` : `Activar ${s.label}`,
      descripcion: s.active
        ? <p>Una estación inactiva no se puede usar en borradores nuevos ni publicar. Se rechaza si tiene UP en curso o si una versión publicada la usa.</p>
        : <p>La estación volverá a estar disponible para las rutas{s.kind !== 'operativa' ? ` (solo puede haber una estación activa de ${TIPOS_ESTACION[s.kind].label})` : ''}.</p>,
      accion: s.active ? 'Desactivar' : 'Activar', peligro: s.active,
    });
    if (!ok) return;
    const res = await ejecutar(`/produccion/estaciones/${s.id}`, { expected_revision: s.revision, active: !s.active }, {
      success: s.active ? `${s.label} desactivada` : `${s.label} activada`, onConflict: recargar,
    });
    if (res) recargar();
  };
  const activarLinea = async (l) => {
    const ok = await confirmar({
      titulo: l.active ? `Desactivar la línea ${l.label}` : `Activar la línea ${l.label}`,
      descripcion: l.active
        ? <p>Se rechaza si la línea tiene rutas activas o variantes del catálogo asignadas. Las UP en curso conservan su línea.</p>
        : <p>La línea volverá a estar disponible para rutas nuevas y para el ruteo del catálogo.</p>,
      accion: l.active ? 'Desactivar' : 'Activar', peligro: l.active,
    });
    if (!ok) return;
    const res = await ejecutar(`/produccion/lineas/${l.id}`, { expected_revision: l.revision, active: !l.active }, {
      success: l.active ? `Línea ${l.label} desactivada` : `Línea ${l.label} activada`, onConflict: recargar,
    });
    if (res) recargar();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={MapPin} title="Estaciones físicas y líneas de producción" count={stations.length}>
        {puedeEditar && (
          <>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => setEditLin({ linea: null })}><Plus className="h-3.5 w-3.5" /> Nueva línea</Button>
            <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setEditEst({ estacion: null })}><Plus className="h-3.5 w-3.5" /> Nueva estación</Button>
          </>
        )}
      </SubHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {!puedeEditar && <div className="mb-3"><AvisoSoloLectura /></div>}
        <p className="text-[11px] text-muted-foreground">
          El orden define las columnas del Tablero de Flujo. Desactivar una estación con UP en curso o usada por una versión publicada se rechaza.
          {!capacidadConfigurada && ' La capacidad por estación aún no está configurada (produccion.capacidad).'}
        </p>
        <ol className="mt-3 space-y-2">
          {stations.map((s, i) => (
            <li key={s.id} data-estacion={s.code} className={cn('flex flex-wrap items-start gap-3 rounded-lg border bg-card px-3 py-2.5', !s.active && 'opacity-70')}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 font-mono text-[11px] font-semibold text-primary">{String(i + 1).padStart(2, '0')}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[13px] font-medium text-foreground">{s.label}</p>
                  <span className="font-mono text-[10px] text-muted-foreground">{s.code}</span>
                  <Chip tone={TIPOS_ESTACION[s.kind].tone}>{TIPOS_ESTACION[s.kind].label}</Chip>
                  {!s.active && <Chip tone="slate">Inactiva</Chip>}
                  {!s.on_board && <Chip tone="slate">Fuera del tablero</Chip>}
                </div>
                <p className="text-[11px] text-muted-foreground">{s.description || 'Sin descripción.'}</p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" /> {s.responsible?.display_name ?? 'Sin responsable'}</span>
                  {s.site && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {s.site.display_name}</span>}
                  <span className="inline-flex items-center gap-1" title="UP en la estación + UP en curso con un nodo pendiente en ella">
                    <Factory className="h-3 w-3" /> {s.units_here} UP aquí · {s.units_pending} por llegar
                  </span>
                  <span className="inline-flex items-center gap-1" title={s.published_routes.join(', ')}>
                    <RouteIcon className="h-3 w-3" /> {s.published_routes.length ? `En ${s.published_routes.length} versión(es) publicada(s)` : 'Sin rutas publicadas'}
                  </span>
                  <span className="inline-flex items-center gap-1" title="produccion.capacidad (configuración versionada)">
                    <Gauge className="h-3 w-3" /> {s.capacity ? `${s.capacity.capacidad_dia} UP/día · ${s.capacity.minutos_estandar} min estándar · ${s.capacity.turno}` : 'Sin capacidad configurada'}
                  </span>
                </div>
              </div>
              {puedeEditar && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" disabled={i === 0 || busy} onClick={() => mover(i, -1)} aria-label={`Subir ${s.label}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" disabled={i === stations.length - 1 || busy} onClick={() => mover(i, 1)} aria-label={`Bajar ${s.label}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => setEditEst({ estacion: s })} aria-label={`Editar ${s.label}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                  <button type="button" disabled={busy} onClick={() => activarEstacion(s)} aria-label={`${s.active ? 'Desactivar' : 'Activar'} ${s.label}`}
                    className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-muted', s.active ? 'text-muted-foreground hover:text-red-600' : 'text-emerald-600')}><Power className="h-3.5 w-3.5" /></button>
                </div>
              )}
            </li>
          ))}
        </ol>

        <h3 className="mt-6 flex items-center gap-1.5 text-sm font-semibold"><Rows3 className="h-4 w-4 text-muted-foreground" /> Líneas de producción</h3>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Organizan quién produce. El plazo sugerido por línea es configuración versionada (produccion.plazos).</p>
        <div className="mt-3 overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Línea</th>
                <th className="px-3 py-2 text-left font-medium">Código</th>
                <th className="px-3 py-2 text-right font-medium">Rutas activas / total</th>
                <th className="px-3 py-2 text-right font-medium">Variantes</th>
                <th className="px-3 py-2 text-right font-medium">UP en curso</th>
                <th className="px-3 py-2 text-left font-medium">Plazo sugerido</th>
                <th className="px-3 py-2 text-left font-medium">Estado</th>
                {puedeEditar && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {lineas.data.lines.map((l) => (
                <tr key={l.id} data-linea={l.code}>
                  <td className="px-3 py-2 font-medium">{l.label}</td>
                  <td className="px-3 py-2 font-mono text-muted-foreground">{l.code}</td>
                  <td className="px-3 py-2 text-right font-mono">{l.routes_active} / {l.routes_total}</td>
                  <td className="px-3 py-2 text-right font-mono">{l.catalog_items}</td>
                  <td className="px-3 py-2 text-right font-mono">{l.units_in_progress}</td>
                  <td className="px-3 py-2 text-muted-foreground">{l.plazo_dias ? `${l.plazo_dias} días` : 'Sin plazo configurado'}</td>
                  <td className="px-3 py-2">{l.active ? <Chip tone="emerald">Activa</Chip> : <Chip tone="slate">Inactiva</Chip>}</td>
                  {puedeEditar && (
                    <td className="px-3 py-2 text-right">
                      <span className="inline-flex gap-0.5">
                        <button type="button" onClick={() => setEditLin({ linea: l })} aria-label={`Editar línea ${l.label}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" disabled={busy} onClick={() => activarLinea(l)} aria-label={`${l.active ? 'Desactivar' : 'Activar'} línea ${l.label}`}
                          className={cn('flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted', l.active ? 'text-muted-foreground hover:text-red-600' : 'text-emerald-600')}><Power className="h-3.5 w-3.5" /></button>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <DialogoEstacion abierta={!!editEst} estacion={editEst?.estacion ?? null} users={users} sites={sites} onClose={() => setEditEst(null)} onSaved={recargar} />
      <DialogoLinea abierta={!!editLin} linea={editLin?.linea ?? null} onClose={() => setEditLin(null)} onSaved={recargar} />
      {dialogo}
    </div>
  );
};

export default EstacionesLineas;
