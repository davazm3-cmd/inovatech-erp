import { useMemo } from 'react';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { CATEGORIAS } from './estructura';

// Qué ve cada perfil dentro de Configuración. El módulo se muestra a quien tiene un permiso de Configuración
// (configuracion.leer, configuracion.usuarios, auditoria.leer) o el permiso de configurar su área (CONFIGURAR_AREA, espejo
// de lib/orderConfig.js). Dentro, cada categoría y sección se filtra por la lectura que exige su contenido. Es solo
// presentación: el servidor vuelve a autorizar cada lectura y cada cambio.
// `inteligencia.gestionar` escribe los ámbitos inteligencia.tablero y .alertas, así que también abre el módulo.
export const CONFIGURAR_AREA = ['calidad.configurar', 'destajo.configurar', 'equipos.configurar', 'finanzas.configurar', 'inventario.configurar',
  'logistica.configurar', 'produccion.configurar', 'inteligencia.gestionar'];

// Función pura (la prueba de formularios la ejercita con perfiles reales):
//  - ambito: si GET /configuracion/ajustes lo lista (el servidor solo lista lo legible para la sesión). Los «pendientes de
//    integración» (ámbito aún no registrado) solo se muestran, con su aviso, a quien tiene configuracion.leer.
//  - catalogo: si GET /configuracion/catalogos lo lista.
//  - vista: con alguno de los permisos de `leer` (espejo de su API); Mi cuenta siempre.
//  - pendiente (sin servidor todavía): solo con configuracion.leer.
export function filtrarCategorias(categorias, { can, ambitos, catalogos }) {
  const todo = can('configuracion.leer');
  const visible = (s) => {
    switch (s.kind) {
      case 'ambito': return ambitos.has(s.scope) || (todo && Boolean(s.pendienteIntegracion));
      case 'catalogo': return catalogos.has(s.catalogKey);
      case 'vista': return s.view === 'mi-cuenta' || !s.leer || can(...s.leer);
      case 'pendiente': return todo;
      default: return false;
    }
  };
  return categorias.map((c) => ({ ...c, sections: c.sections.filter(visible) })).filter((c) => c.id === 'mi-cuenta' || c.sections.length > 0);
}

const TODOS_LOS_AMBITOS = new Set(CATEGORIAS.flatMap((c) => c.sections).filter((s) => s.kind === 'ambito').map((s) => s.scope));
const TODOS_LOS_CATALOGOS = new Set(CATEGORIAS.flatMap((c) => c.sections).filter((s) => s.kind === 'catalogo').map((s) => s.catalogKey));

export function useVisibilidad() {
  const { can } = useSession();
  const ajustes = useApiQuery('/configuracion/ajustes');
  const catalogos = useApiQuery('/configuracion/catalogos');
  const { reload: recargarAjustes } = ajustes;
  const { reload: recargarCatalogos } = catalogos;
  const todo = can('configuracion.leer');
  // Un 403 en las listas significa «ninguno legible»; cualquier otro error se informa (con reintento).
  const fallo = [ajustes, catalogos].find((q) => q.error && q.error.status !== 403)?.error ?? null;
  const listo = Boolean((ajustes.data || ajustes.error) && (catalogos.data || catalogos.error));
  return useMemo(() => {
    const listaAmbitos = ajustes.data?.items ?? [];
    const listaCatalogos = catalogos.data?.items ?? [];
    // Con configuracion.leer todo ámbito y catálogo es legible: la navegación no espera a las listas.
    const supuesto = todo && !listo;
    const categorias = filtrarCategorias(CATEGORIAS, {
      can,
      ambitos: supuesto ? TODOS_LOS_AMBITOS : new Set(listaAmbitos.map((a) => a.scope)),
      catalogos: supuesto ? TODOS_LOS_CATALOGOS : new Set(listaCatalogos.map((x) => x.clave)),
    });
    const editable = can('configuracion.gestionar', 'configuracion.usuarios', ...CONFIGURAR_AREA)
      || listaAmbitos.some((a) => a.puede_editar) || listaCatalogos.some((x) => x.puede_editar);
    return {
      listo: listo || todo, fallo, categorias, ambitos: listaAmbitos, ambitosListos: Boolean(ajustes.data), editable,
      recargar: () => { recargarAjustes(); recargarCatalogos(); },
    };
  }, [can, todo, listo, fallo, ajustes.data, catalogos.data, recargarAjustes, recargarCatalogos]);
}
