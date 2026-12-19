// Roles de partida: «Administración del laboratorio» y 10 roles PROPUESTOS (P5 sigue abierto): el laboratorio los ajusta en
// Configuración. Los usan la semilla de desarrollo y la instalación real (src/instalar.js), que los rotula «· propuesta».
// DEC-5 (David, 2026-10-05): ver pagos y costos es su propio rol, «Pagos y costos», que se asigna por usuario desde
// Configuración. Incluye aprobar y pagar la nómina. David, 2026-12-18: Administración ve todas las funciones del ERP, así que
// también trae los de ver (costos de inventario, destajo y nómina con montos), pero no aprueba ni paga la nómina (AUD-23: ya
// cambia la política de nómina); DEC-5 deja de aplicar a Administración en lo que ve. Los demás roles siguen sin ellos. Las tarifas del destajo se configuran en
// Configuración (Administración); Coordinación registra el destajo sin ver montos.
// AUD-21 (David, 2026-10-06): con inventario.costos y sin inventario.leer, «Pagos y costos» entra solo a Inventarios › Compras
// (registra cotizaciones, elige la cotización y captura precios); no recibe inventario.leer, que le abriría existencias, lotes
// y movimientos.
export const PAGOS_Y_COSTOS = ['destajo.leer', 'nomina.leer', 'nomina.aprobar', 'nomina.pagar', 'inventario.costos'];
export const ROLES = {
  administracion: {label: 'Administración del laboratorio', permisos: null},
  coordinacion: {label: 'Coordinación de producción', permisos: ['ordenes.leer', 'ordenes.crear', 'ordenes.revisar', 'ordenes.gestionar', 'produccion.leer',
    'produccion.operar', 'produccion.supervisar', 'produccion.configurar', 'calidad.leer', 'destajo.registrar', 'inventario.leer', 'inventario.surtir',
    'equipos.leer', 'logistica.leer', 'dentistas.leer', 'inteligencia.leer', 'produccion.aceptar_diferencias', 'produccion.recetas', 'ordenes.cancelar']},
  // El técnico no lee destajo: el prototipo no tiene «mis participaciones» y la remuneración ajena no es pública.
  tecnico: {label: 'Técnico de producción', permisos: ['ordenes.leer', 'produccion.leer', 'produccion.operar', 'calidad.leer', 'equipos.leer', 'inventario.leer']},
  calidad: {label: 'Calidad', permisos: ['ordenes.leer', 'produccion.leer', 'calidad.leer', 'calidad.inspeccionar', 'calidad.gestionar', 'calidad.configurar', 'equipos.leer', 'inventario.leer',
    'calidad.liberar_material', 'calidad.revisar_diferencias']},
  // AUD-03 (David, 2026-10-06): Almacén no ve costos de compra (sin inventario.costos). Prepara solicitudes y órdenes de
  // compra sin precio y recibe; el precio de una OC lo captura quien tiene el permiso de costos («Pagos y costos»). AUD-21:
  // la cotización la elige quien ve precios (costos o aprobar compras). AUD-22: su carga inicial lleva cantidades, lotes y
  // caducidades, sin costos.
  almacen: {label: 'Almacén', permisos: ['inventario.leer', 'inventario.surtir', 'inventario.recibir', 'inventario.ajustar', 'inventario.comprar', 'inventario.configurar',
    'inventario.resolver', 'equipos.leer', 'equipos.gestionar', 'ordenes.leer', 'produccion.leer']},
  logistica: {label: 'Logística', permisos: ['logistica.leer', 'logistica.operar', 'logistica.caja', 'logistica.configurar', 'ordenes.leer', 'produccion.leer', 'dentistas.leer']},
  // LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): el mensajero tiene cuenta propia y ve solo su ruta; confirma entregas o
  // devoluciones con evidencia y registra el efectivo que cobra (queda en custodia hasta que Caja lo recibe). Nada más del ERP.
  mensajero: {label: 'Mensajero', permisos: ['logistica.mensajero']},
  // Finanzas lee Logística para confirmar en Caja el efectivo que entregan los mensajeros (finanzas.cobranza).
  finanzas: {label: 'Finanzas', permisos: ['finanzas.leer', 'finanzas.facturar', 'finanzas.cobranza', 'finanzas.cxp', 'finanzas.activos', 'finanzas.reversar',
    'finanzas.configurar', 'ordenes.leer', 'ordenes.economia', 'dentistas.leer', 'inventario.leer', 'equipos.leer', 'inteligencia.leer', 'logistica.leer']},
  // Respuesta 42 (David, 2026-10-22): Dirección ya no es solo lectura; tiene todos los permisos de Administración (mismas
  // exclusiones: accesos, liberar material y diferencias de material). Recepción recibe, captura y, desde el 2026-12-08
  // (David, ACC-01: «los colaboradores de recepción tienen acceso a ingreso, cancelación y modificación de órdenes»), también
  // cancela (ordenes.cancelar); Coordinación acepta o devuelve (ordenes.revisar); Administración cotiza, descuenta, da crédito, cancela y reabre. Decisión de David
  // (2026-10-22, pendiente 2): «todo» incluye Pagos y costos, así que Dirección trae esos permisos (excepción a DEC-5; desde el
  // 2026-12-18 Administración también ve costos, destajo y nómina, sin aprobar ni pagar la nómina). CAP-07 (David, 2026-11-10, reafirmado
  // 2026-11-27): Dirección sí cambia la política de nómina, así que trae «Política de nómina» (AUD-23 deja de aplicar a
  // Dirección por decisión de David). Sigue sin «Política de pagos manuales»: AUD-107 la ligaba a «Política de nómina» y
  // queda como pregunta para David si también va a Dirección.
  direccion: {label: 'Dirección', permisos: null, conPagosYCostos: true, sin: ['finanzas.politica_pagos_manuales']},
  // David (2026-12-18; sustituye la del 2026-12-09 «aceptar es solo de Producción»): Recepción aprueba las órdenes de la clínica o
  // del dentista independiente y registra aceptadas las que levanta el laboratorio (ordenes.revisar).
  recepcion: {label: 'Atención a clientes', permisos: ['ordenes.leer', 'ordenes.crear', 'ordenes.revisar', 'ordenes.gestionar', 'ordenes.cancelar', 'dentistas.leer', 'dentistas.gestionar', 'dentistas.notas', 'logistica.leer']},
  pagos_costos: {label: 'Pagos y costos', permisos: PAGOS_Y_COSTOS},
};

// Permisos de «Administración»: todos menos administrar accesos (protegido: se concede directo, nunca por rol), liberar
// material devuelto (Calidad o un responsable técnico, política del 2026-10-04) y aceptar y revisar diferencias de material
// (Coordinación y Calidad, D20), y aprobar y pagar la nómina (David, 2026-12-18: Administración ve la nómina y cambia su política,
// AUD-23, pero no la aprueba ni la paga; eso queda en «Pagos y costos» y Dirección). Desde el 2026-12-18 incluye ver los costos
// de inventario, el destajo y la nómina con montos (inventario.costos, destajo.leer, nomina.leer). Incluye exportar listados con el nombre del paciente
// (`ordenes.exportar_pacientes`, TRV-05 y CLI-05, 061): nadie decidió qué otro rol lo recibe de fábrica, así que ningún rol
// propuesto lo trae; el laboratorio lo concede en Configuración.
export async function permisosAdministracion(c) {
  return (await c.query(`SELECT code FROM permissions WHERE code NOT IN ('configuracion.usuarios','calidad.liberar_material','produccion.aceptar_diferencias',
    'calidad.revisar_diferencias','nomina.aprobar','nomina.pagar') ORDER BY code`)).rows.map(r => r.code);
}

// Permisos de partida de un rol: los suyos o, con `permisos: null`, los de Administración (más «Pagos y costos» si el rol lo
// trae, menos los de `sin`). Lo usan la semilla de desarrollo y la instalación real.
export const permisosDeRol = (rol, administracion) => rol.permisos
  ?? [...new Set([...administracion.filter(p => !rol.sin?.includes(p)), ...(rol.conPagosYCostos ? PAGOS_Y_COSTOS : [])])];
