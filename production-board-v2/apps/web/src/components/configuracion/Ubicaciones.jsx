import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { AvisoTotalParcial } from '@/components/inventarios/ui';
import { Aviso, Campo, Consulta, EstadoPill, avisarCambio, mensajeError, useRecargaAlCambiar } from './shared';

// Ubicaciones de la Bodega (bodega única, David 2026-12-15): el laboratorio tiene un solo almacén, la Bodega que crea la
// instalación; aquí solo se administran sus lugares internos (estante, refrigerador…). API: /inventario/almacenes/:id/ubicaciones
// y /inventario/ubicaciones/:id. Leer: inventario.leer o configuracion.leer; editar: inventario.configurar o
// configuracion.gestionar (el servidor lo vuelve a autorizar). Ubicar un lote es informativo: no mueve existencia.
const CODIGO_UBICACION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;

function FilaUbicacion({ u, puedeEditar }) {
  const { enviarComando } = useCommand();
  const [label, setLabel] = useState(u.label);
  // H-111: la fila se conserva al recargar (clave por id): lo escrito no se pierde tras un 409; si no se había tocado, toma el
  // nombre vigente.
  const guardado = useRef(u.label);
  useEffect(() => { setLabel((l) => (l === guardado.current ? u.label : l)); guardado.current = u.label; }, [u.label]);
  const [ocupado, setOcupado] = useState(false);
  const guardar = async (cambios) => {
    setOcupado(true);
    try {
      await enviarComando(`/inventario/ubicaciones/${u.id}`, { expected_revision: u.revision, label: (cambios.label ?? u.label).trim(), active: cambios.active ?? u.active });
      toast.success('Ubicación actualizada', { description: u.code });
      avisarCambio();
    } catch (e) {
      // H-111: con un 409 de revisión se conserva lo escrito y se vuelve a leer la lista (trae la revisión vigente): basta con
      // volver a guardar. Otro rechazo regresa al nombre guardado.
      if (e.status === 409 && e.code === 'REVISION_CAMBIO') {
        toast.warning('Otra persona cambió esta ubicación', { description: 'Se conservó lo que escribiste y se actualizó la lista; revisa y vuelve a guardar.' });
        avisarCambio();
      } else {
        toast.error('No se actualizó la ubicación', { description: mensajeError(e) });
        setLabel(u.label);
      }
    } finally { setOcupado(false); }
  };
  return (
    <tr className={cn(!u.active && 'opacity-60')}>
      <td className="px-2 py-1.5 font-mono text-xs text-muted-foreground">{u.code}</td>
      <td className="px-2 py-1.5">
        {puedeEditar ? (
          <div className="flex items-center gap-1.5">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label={`Nombre de la ubicación ${u.code}`} className="h-7 text-xs" disabled={ocupado} />
            {label.trim() !== u.label && (
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={ocupado || !label.trim()} onClick={() => guardar({ label })}>Guardar</Button>
            )}
          </div>
        ) : <span className="text-foreground">{u.label}</span>}
      </td>
      <td className="px-2 py-1.5 text-xs text-muted-foreground">{u.positions}</td>
      <td className="px-2 py-1.5">
        {puedeEditar
          ? <Switch checked={u.active} disabled={ocupado} onCheckedChange={(v) => guardar({ active: v })} aria-label={`Ubicación ${u.code} activa`} />
          : <EstadoPill estado={u.active ? 'activa' : 'baja'} />}
      </td>
    </tr>
  );
}

function ListaUbicaciones({ bodega, puedeEditar }) {
  const { enviarComando } = useCommand();
  const query = useApiQuery(`/inventario/almacenes/${bodega.id}/ubicaciones`);
  useRecargaAlCambiar(query.reload);
  const [nueva, setNueva] = useState({ code: '', label: '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const codigoOk = CODIGO_UBICACION.test(nueva.code.trim());
  const agregar = async () => {
    setOcupado(true); setError('');
    try {
      const r = await enviarComando(`/inventario/almacenes/${bodega.id}/ubicaciones`, { code: nueva.code.trim(), label: nueva.label.trim() });
      toast.success('Ubicación agregada', { description: r.location_code });
      setNueva({ code: '', label: '' });
      avisarCambio();
    } catch (e) { setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <div className="space-y-3 pb-3 pt-2" data-testid="cfg-ubicaciones">
      <p className="px-1 text-xs text-muted-foreground">{bodega.name} <span className="font-mono">· {bodega.code}</span></p>
      <Consulta query={query} label="Cargando ubicaciones…" restricted="Tu perfil no puede consultar las ubicaciones.">
        {(data) => (
          <div className="overflow-x-auto">
            <AvisoTotalParcial parcial={data.partial_total} />
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-2 py-1.5 font-semibold">Código</th><th className="px-2 py-1.5 font-semibold">Nombre</th>
                  <th className="px-2 py-1.5 font-semibold">Lotes</th><th className="px-2 py-1.5 font-semibold">Activa</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((u) => <FilaUbicacion key={u.id} u={u} puedeEditar={puedeEditar} />)}
              </tbody>
            </table>
            {!data.items.length && <p className="py-3 text-center text-xs text-muted-foreground">Sin ubicaciones.</p>}
          </div>
        )}
      </Consulta>
      {puedeEditar ? (
        <div className="space-y-2 rounded-md border bg-muted/20 p-2.5">
          <p className="text-xs font-medium text-foreground">Agregar ubicación</p>
          {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
          <div className="flex flex-wrap items-end gap-2">
            <Campo label="Código" htmlFor="ubi-code" error={nueva.code && !codigoOk ? 'Código no válido.' : null}>
              <Input id="ubi-code" value={nueva.code} onChange={(e) => setNueva((n) => ({ ...n, code: e.target.value }))} maxLength={30} className="h-8 w-32 font-mono text-xs" />
            </Campo>
            <Campo label="Nombre" htmlFor="ubi-label" className="min-w-[180px] flex-1">
              <Input id="ubi-label" value={nueva.label} onChange={(e) => setNueva((n) => ({ ...n, label: e.target.value }))} maxLength={120} className="h-8 text-xs" />
            </Campo>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado || !codigoOk || !nueva.label.trim()} onClick={agregar}>
              <Plus className="h-3.5 w-3.5" /> Agregar ubicación
            </Button>
          </div>
        </div>
      ) : <p className="px-1 text-xs text-muted-foreground">Solo lectura: administrar las ubicaciones requiere configurar Inventarios.</p>}
    </div>
  );
}

export function UbicacionesView() {
  const { can } = useSession();
  const puedeEditar = can('inventario.configurar', 'configuracion.gestionar');
  const query = useApiQuery('/inventario/almacenes?estado=activos');
  return (
    <Consulta query={query} label="Cargando la Bodega…" restricted="Tu perfil no puede consultar la Bodega.">
      {(data) => {
        const bodega = data.items.find((a) => a.is_default) ?? data.items[0];
        return bodega ? <ListaUbicaciones bodega={bodega} puedeEditar={puedeEditar} />
          : <Aviso tono="ambar">No hay Bodega activa: la crea la instalación.</Aviso>;
      }}
    </Consulta>
  );
}
