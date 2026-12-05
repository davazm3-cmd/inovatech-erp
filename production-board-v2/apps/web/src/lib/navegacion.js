import { canSeeModule, pantallaInicio, puedeAbrir } from './orderConfig';
import { CATEGORIAS } from '@/components/configuracion/estructura';

// Dirección del tablero (H-45, etapa 6 de la auditoría del 2026-10-06). El módulo y la pestaña viven en la dirección
// (`/?modulo=finanzas&pestana=cxc`): «Recargar» vuelve a la misma pantalla, «Atrás» regresa al módulo anterior en lugar de salir
// del sistema y un enlace lleva a otra persona a esa pantalla (con sus propios permisos). Al cambiar de módulo se agrega una
// entrada al historial; al cambiar de pestaña se reemplaza la actual. El inicio de sesión ya regresa a la ruta con su consulta
// (urlInicioSesion en lib/session.jsx), así que la vuelta de OIDC llega a la pantalla pedida.
//
// La dirección es solo una petición del navegador: se valida con los permisos de la sesión (canSeeModule y puedeAbrir, las reglas
// de AUD-65) y con la lista de pestañas de cada módulo; lo que no pasa cae en la pantalla de inicio (pantallaInicio) o en la
// primera pestaña del módulo. El servidor sigue autorizando cada lectura.

// Pestañas de cada módulo (los `id` de TABS de cada página; tests/navegacion-direccion.test.mjs comprueba que coinciden).
// Configuración usa sus categorías (estructura.js); su página resuelve una categoría que el perfil no ve como «Mi cuenta».
// Órdenes no tiene pestañas en la dirección.
export const PESTANAS = {
  // Producción: sus 11 pestañas (H-45; SPEC-PRODUCCION RP-03 retiró Restricciones y Detalle de orden). La pestaña que llega por la dirección se abre tal cual, sin el
  // filtro de la navegación rápida (`desdeDireccion` en DashboardPage; ProduccionPage la distingue).
  produccion: ['tablero', 'capacidad', 'riesgo-sla', 'inspeccion', 'no-conformidades', 'retrabajos', 'analitica', 'trazabilidad',
    'destajo', 'rutas', 'historial'],
  // Equipos (SPEC-EQUIPOS, 2026-12-03): sus 7 vistas.
  equipos: ['atender', 'equipos', 'mantenimiento', 'uso', 'historial', 'bloqueos', 'vidautil'],
  // Logística (SPEC-LOGISTICA, 2026-12-03): sus 10 vistas.
  logistica: ['tablero', 'envios', 'rutas', 'entregas', 'recolecciones', 'acuses', 'almacen', 'caja', 'custodia', 'alertas'],
  // Inventarios (SPEC-INVENTARIOS, 2026-12-03): sus 15 vistas.
  inventarios: ['existencias', 'recepcion', 'consumo', 'compras', 'conteos', 'movimientos', 'reservas', 'material', 'diferencias', 'merma',
    'unidades', 'recall', 'reportes', 'equipos', 'carga-inicial'],
  // Finanzas (SPEC-FINANZAS, 2026-12-03): sus 8 vistas.
  finanzas: ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad', 'nomina', 'activos', 'configuracion'],
  // Inteligencia de negocios (SPEC-INTELIGENCIA, 2026-12-03): sus 7 vistas; las subvistas las resuelve la página.
  'inteligencia-negocios': ['hoy', 'produccion', 'calidad', 'ventas', 'metas', 'areas', 'confianza'],
  // Dentistas (SPEC-DENTISTAS, 2026-12-04): sus 6 vistas; Preferencias es subvista de Doctores.
  dentistas: ['clinicas', 'doctores', 'historial', 'estadisticas', 'notas', 'archivos'],
  configuracion: CATEGORIAS.map((c) => c.id),
};

// Claves de pestaña retiradas que siguen llegando por direcciones guardadas, enlaces y avisos: se traducen a la vista nueva
// (SPEC-EQUIPOS RE-02, SPEC-LOGISTICA RL-02).
export const CLAVES_ANTERIORES = {
  equipos: { alertas: 'atender', catalogo: 'equipos', ficha: 'equipos', financiero: 'vidautil' },
  logistica: { centro: 'tablero', flujo: 'tablero', consolidador: 'envios', empaque: 'envios', despacho: 'rutas', mensajero: 'entregas',
    recepcion: 'recolecciones' },
  inventarios: { resumen: 'existencias', catalogo: 'existencias', surtido: 'consumo', 'consumo-pu': 'consumo', reorden: 'compras',
    proveedores: 'compras', movil: 'conteos', valor: 'reportes' },
  // Finanzas (SPEC-FINANZAS RF-02): Resumen salió de la barra (ahora es una ventana) y varias pestañas pasaron a subvistas.
  // `inventario` ya no es de Finanzas: ver REDIRECCION_DE_MODULO.
  finanzas: { resumen: 'cxc', aging: 'cxc', cobranza: 'cxc', notas: 'pagos', 'flow-economics': 'rentabilidad' },
  // Inteligencia (SPEC-INTELIGENCIA): doce pestañas pasaron a siete vistas con subvistas.
  'inteligencia-negocios': { operacional: 'produccion', productividad: 'calidad', rentabilidad: 'ventas', clientes: 'ventas', finanzas: 'areas',
    inventario: 'areas', logistica: 'areas', estrategias: 'metas', salud: 'confianza' },
  // Dentistas (SPEC-DENTISTAS RD-02): Resumen es una ventana; Estado de cuenta salió del módulo (D-D2) y abre Clínicas;
  // Preferencias es subvista de Doctores.
  dentistas: { resumen: 'clinicas', cuenta: 'clinicas', preferencias: 'doctores' },
};
// Claves anteriores que además de la vista nueva fijan una subvista (RB-02): se conservan hasta la página, que las traduce con
// `vistaInteligencia`: operacional → Producción › flujo, productividad → Calidad › por estación y persona, rentabilidad →
// Ventas › rentabilidad, clientes → Ventas › clientes.
const CON_SUBVISTA = { 'inteligencia-negocios': ['operacional', 'productividad', 'rentabilidad', 'clientes'], dentistas: ['preferencias'] };
export const pestanaVigente = (modulo, pestana) => CLAVES_ANTERIORES[modulo]?.[pestana] ?? pestana;

// Claves que ya no son de su módulo y pasan a otro (SPEC-FINANZAS RF-30): «Inventario · valuación» de Finanzas es Inventarios ›
// Valor y reportes (subvista Valor del inventario).
const REDIRECCION_DE_MODULO = { finanzas: { inventario: { modulo: 'inventarios', clave: 'valor' } } };
// Módulo y clave a los que lleva una petición `modulo`+`clave`: los mismos si no hay redirección.
export const destinoDe = (modulo, clave) => {
  const r = REDIRECCION_DE_MODULO[modulo]?.[clave];
  return r ? { modulo: r.modulo, clave: r.clave } : { modulo, clave };
};

// ¿La pestaña se puede pedir por la dirección? Existe en el módulo y la sesión puede abrirla (en Configuración decide la página).
export function pestanaRestaurable(modulo, pestana, can) {
  if (!pestana || !PESTANAS[modulo]?.includes(pestana)) return false;
  return modulo === 'configuracion' || puedeAbrir(modulo, pestana, can);
}

// Pantalla que pide la dirección, ya validada: `{ module, tab }` o null si no pide nada válido. «Mi cuenta» (`cuenta`) la abre
// cualquier sesión. Un módulo visible con una pestaña que no se puede abrir conserva el módulo, sin pestaña.
export function leerDireccion(search, can) {
  const p = new URLSearchParams(search || '');
  const pedido = destinoDe(p.get('modulo'), p.get('pestana'));
  const modulo = pedido.modulo;
  if (modulo === 'cuenta') return { module: 'cuenta', tab: null };
  if (!modulo || !canSeeModule(modulo, can)) return null;
  const pestana = pestanaVigente(modulo, pedido.clave);
  if (!pestanaRestaurable(modulo, pestana, can)) return { module: modulo, tab: null };
  return { module: modulo, tab: CON_SUBVISTA[modulo]?.includes(pedido.clave) ? pedido.clave : pestana };
}

// Pantalla con la que arranca el tablero: la que pide la dirección o, si no pide una válida, la de inicio (AUD-53).
export const pantallaPedida = (search, can) => leerDireccion(search, can) ?? pantallaInicio(can);

// Consulta de la dirección para una pantalla (`?modulo=…&pestana=…`). La pestaña solo se escribe si se puede restaurar.
export function direccionDe(modulo, pestana, can) {
  const p = new URLSearchParams({ modulo });
  if (pestanaRestaurable(modulo, pestana, can)) p.set('pestana', pestana);
  return `?${p.toString()}`;
}

// Anota la pestaña visible en la entrada actual del historial, sin crear otra (las pestañas reemplazan; H-45). Solo si la
// dirección sigue en ese módulo (o no pide ninguno y ese módulo es el de inicio): una anotación tardía no pisa otra pantalla.
// Conserva el estado del historial que guarda el enrutador (su índice), para que «Atrás» y «Adelante» sigan funcionando.
export function anotarPestana(modulo, pestana, can, inicio) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const actual = url.searchParams.get('modulo');
  if (actual ? actual !== modulo : modulo !== inicio) return;
  const consulta = direccionDe(modulo, pestana, can);
  if (url.search === consulta) return;
  window.history.replaceState(window.history.state, '', `${url.pathname}${consulta}${url.hash}`);
}

// H-47: adónde va una sesión que no ve ningún módulo del laboratorio. Con un contexto de captura (un dentista o una cuenta de
// cliente; useContextosCaptura) va a su captura de órdenes (/ordenes); sin él, a «Mi cuenta». Mientras no se sabe, null.
// `pedido`: módulo que pide la dirección. Si pide «Mi cuenta» (`?modulo=cuenta`) se queda en ella también con contexto de captura:
// es la única pantalla donde un dentista ve su perfil, sus preferencias y sus sesiones abiertas (revisión de aud10/uxnav).
export function destinoSinModulos(captura, pedido = null) {
  if (!captura?.cargado) return null;
  if (pedido === 'cuenta') return 'cuenta';
  return captura.puedeCapturar ? '/ordenes' : 'cuenta';
}
