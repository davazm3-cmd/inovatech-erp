import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { useSession } from '@/lib/session';

// Datos compartidos del módulo Equipos (catálogo, catálogos auxiliares y resumen) y permisos de PRESENTACIÓN.
// La autoridad la decide el servidor: cada consulta y cada comando se vuelven a autorizar allí.
const EquiposContext = createContext(null);

export function EquiposProvider({ children }) {
  const { can, status } = useSession();
  const equipos = useApiQuery('/equipos');
  const catalogos = useApiQuery('/equipos/catalogos');
  const resumen = useApiQuery('/equipos/resumen');
  const reloadEquipos = equipos.reload, reloadResumen = resumen.reload;
  // `version` avanza tras cada comando exitoso: las consultas de las pestañas (useConsultaEquipos) se recargan solas.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => {
    reloadEquipos(); reloadResumen(); setVersion((v) => v + 1);
    // El panel lateral (layout/summaries/EquiposSummary) escucha este evento para recargar su resumen.
    window.dispatchEvent(new CustomEvent('equipos:actualizados'));
  }, [reloadEquipos, reloadResumen]);
  const ready = status === 'ready';
  const value = useMemo(() => {
    const tipos = catalogos.data?.tipos ?? [];
    return {
      equipos, catalogos, resumen, refresh, version,
      lista: equipos.data?.items ?? [],
      today: equipos.data?.today ?? catalogos.data?.today ?? null,
      tipos,
      tipoLabel: (code) => tipos.find((t) => t.code === code)?.label ?? code,
      sedes: catalogos.data?.sedes ?? [],
      estaciones: catalogos.data?.estaciones ?? [],
      personal: catalogos.data?.personal ?? [],
      ajustes: catalogos.data?.ajustes ?? {},
      puedeGestionar: ready && can('equipos.gestionar'),
      verEconomia: ready && can('finanzas.leer', 'finanzas.activos'),
      puedeValorar: ready && can('finanzas.activos'),
      verProduccion: ready && can('produccion.leer', 'ordenes.leer'),
      puedeConfigurar: ready && can('equipos.configurar', 'configuracion.gestionar'),
    };
  }, [equipos, catalogos, resumen, refresh, version, ready, can]);
  return <EquiposContext.Provider value={value}>{children}</EquiposContext.Provider>;
}

export function useEquipos() {
  const ctx = useContext(EquiposContext);
  if (!ctx) throw new Error('useEquipos requiere EquiposProvider');
  return ctx;
}

// Comando del módulo: muestra el resultado, refresca los datos compartidos y, si el registro cambió en otra sesión
// (409 REVISION_CAMBIO), avisa y recarga en lugar de reintentar a ciegas. `onConflicto` (H-111) avisa al formulario del 409
// antes de recargar, para que conserve lo tecleado y marque lo que cambió.
export function useComandoEquipos() {
  const { run, busy } = useCommand();
  const { refresh } = useEquipos();
  const ejecutar = useCallback(async (path, body, { success, onDone, onConflicto, key } = {}) => {
    const result = await run(path, body, {
      success,
      key,
      onError: (error) => {
        if (error.code === 'REVISION_CAMBIO') {
          onConflicto?.(error);
          toast.warning('El registro cambió en otra sesión', { description: onConflicto ? 'Se conservó lo que escribió; revise los campos marcados y vuelva a guardar.' : 'Se recargaron los datos; revise y vuelva a intentarlo.' });
          refresh();
          onDone?.();
          return;
        }
        // H-110: el aviso no muestra el código interno del rechazo; el mensaje del servidor ya lo explica.
        toast.error(describeError(error));
      },
    });
    if (result) { refresh(); onDone?.(result); }
    return result;
  }, [run, refresh]);
  return { ejecutar, busy };
}

// Consulta de una pestaña: se recarga cuando cualquier comando del módulo termina bien (o con «Actualizar»).
export function useConsultaEquipos(path) {
  const { version } = useEquipos();
  const q = useApiQuery(path);
  const primera = useRef(true);
  const { reload } = q;
  useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return q;
}

// Personal activo para selecciones (responsable, operador, reportó…).
export const personalActivo = (personal) => personal.filter((p) => p.active);
