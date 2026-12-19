// Catálogo de los tipos de aviso que emite el código (AUD-47, David, 2026-10-07), con su audiencia de fábrica: la que pasa cada
// llamada a notify() (comun.js) o, si el aviso no va a un permiso, cómo se dirige. Es la única fuente de las reglas de fábrica:
//  · npm run instalar (instalar.js) crea una regla por tipo con el comportamiento de hoy: panel encendido, correo apagado y la
//    audiencia de fábrica. No es un dato del laboratorio: solo hace visible y ajustable en Configuración › Avisos lo que ya pasa;
//  · las semillas de desarrollo crean las mismas reglas desde aquí (semillas/010_base_erp.js), sin repetir audiencias;
//  · AUD-64 (David, 2026-10-07): cada actualización (migrate.js, después de aplicar las migraciones) crea las que falten, con el
//    mismo comportamiento de fábrica, y nunca toca las que ya existen: así un tipo nuevo del catálogo llega a una base existente.
// Sin regla, notify() usa la audiencia que pasa el código; con regla, la de la regla, o la del código si la regla no fija ninguna.
// tests/avisos-catalogo.test.mjs recorre las llamadas a notify() y el aviso que emite la base (025) y exige que coincidan con este
// catálogo, tipo y audiencia: un aviso nuevo sin su entrada aquí hace fallar la prueba. Las etiquetas visibles están en
// apps/web/src/components/configuracion/estructura.js (AVISOS) y la prueba de formularios exige una por tipo.
//
// Cada entrada declara una sola de estas formas:
//  · audiencia: el permiso (alcance laboratorio) al que va el aviso; la regla de fábrica lo fija;
//  · audiencias: el código usa un permiso distinto según el aviso del mismo tipo; la regla de fábrica no fija ninguno
//    («Predeterminado del módulo»), así cada aviso sigue yendo a la suya. Hoy ningún tipo la usa: AUD-61 separó el único que la
//    tenía («inventario.compra») en dos tipos, cada uno con su regla;
//  · dirigido: va a una persona (audienceUserId, 065); la audiencia de una regla no lo redirige: la regla lo enciende o lo apaga;
//  · base: lo emite la base de datos y no notify(); la regla lo enciende o lo apaga, y la audiencia es la que fija la base.
// Además, `fijo: true` (276, David, 2026-12-18) deja el aviso en un recuadro arriba a la derecha hasta marcarlo leído o sin leer.
export const CATALOGO_AVISOS = Object.freeze({
  // David (2026-12-18): Recepción pide la aprobación de Coordinación de una orden del laboratorio; es un aviso fijo.
  'captura.aprobacion_solicitada':{audiencia:'produccion.supervisar',fijo:true},
  'captura.solicitud_cambio_abierta':{audiencia:'ordenes.revisar'},
  'captura.solicitud_cambio_aplicada':{dirigido:true},
  'captura.solicitud_cambio_rechazada':{dirigido:true},
  'captura.solicitud_cambio_retirada':{dirigido:true},
  'inventario.orden_reabierta':{audiencia:'inventario.surtir'},
  'finanzas.orden_descancelada':{audiencia:'finanzas.cobranza'},
  'captura.prueba_enviada': {dirigido: true},
  'captura.prueba_respuesta': {audiencia: 'ordenes.gestionar'},
  // CAP-01 (R-142): la prueba que vuelve recorre la fecha compromiso; avisa a la clínica con acceso vigente a la orden.
  'captura.compromiso_recorrido': {dirigido: true},
  // R-125 (David, 2026-12-04): una prueba volvió sin calendario laboral; la fecha no se recorrió.
  'captura.compromiso_sin_calendario': {audiencia: 'configuracion.gestionar'},
  'captura.mensaje_laboratorio': {audiencia: 'ordenes.revisar'},
  'captura.mensaje_clinica': {dirigido: true},
  'captura.cambio_clinica': {dirigido: true},
  'captura.pedido_aceptado': {dirigido: true},
  // Órdenes (tablero-ordenes.js, correccion-ordenes.js y la entrega de logistica/comandos-salida.js)
  // AUD-105 (David, 2026-10-08): «Regresar a revisión» (T19) avisa a quien revisa órdenes, con el motivo.
  'orden.regresada_revision': {audiencia: 'ordenes.revisar'},
  'orden.aprobada': {audiencia: 'produccion.leer'},
  'orden.requiere_correccion': {audiencia: 'ordenes.leer'},
  'orden.corregida': {audiencia: 'ordenes.revisar'},
  'orden.entregada': {audiencia: 'ordenes.leer'},
  'orden.sin_avance': {audiencia: 'ordenes.cancelar'},
  // Producción y Calidad
  'produccion.ruta_publicada': {audiencia: 'produccion.leer'},
  'produccion.contenido_cambiado': {audiencia: 'produccion.leer'},
  'calidad.rechazo': {audiencia: 'calidad.leer'},
  'calidad.retrabajo': {audiencia: 'produccion.leer'},
  'calidad.orden_cancelada': {audiencia: 'calidad.gestionar'},
  // Destajo y nómina. El de cuarentena lo escribe el disparador de la 025 (destajo_materializar) para destajo.registrar.
  'destajo.cuarentena': {audiencia: 'destajo.registrar', base: true},
  'nomina.revision': {audiencia: 'nomina.aprobar'},
  'nomina.aprobado': {audiencia: 'nomina.pagar'},
  'nomina.reverso': {audiencia: 'nomina.pagar'},
  'nomina.ajustes_descartados': {dirigido: true},
  'nomina.cancelacion_solicitada': {audiencia: 'nomina.aprobar'},
  'nomina.cancelacion_rechazada': {dirigido: true},
  'nomina.cancelacion_resuelta': {audiencia: 'nomina.aprobar'},
  // Inventarios. AUD-61 (David, 2026-10-07): dos tipos de aviso de compras, cada uno con su regla. «Compra por aprobar» (la
  // solicitud o la orden de compra que espera aprobación) va a quien aprueba compras y conserva el código «inventario.compra»: una
  // regla de ese tipo que el laboratorio ya ajustó sigue valiendo para él. «OC aprobada» va a quien compra, que la envía.
  'inventario.reorden': {audiencia: 'inventario.leer'},
  'inventario.recall': {audiencia: 'inventario.leer'},
  'inventario.conteo': {audiencia: 'inventario.ajustar'},
  'inventario.solicitud_por_cotizar': {audiencia: 'inventario.costos'},
  'inventario.compra': {audiencia: 'inventario.aprobar_compras'},
  'inventario.oc_aprobada': {audiencia: 'inventario.comprar'},
  'inventario.compra_precios': {audiencia: 'inventario.costos'},
  'inventario.evento_cuarentena': {audiencia: 'inventario.resolver'},
  'inventario.reserva_faltante': {audiencia: 'inventario.surtir'},
  'inventario.material_por_faltar': {audiencia: 'inventario.surtir'},
  'inventario.custodia_sobrante': {audiencia: 'inventario.surtir'},
  'inventario.material_por_resolver': {audiencia: 'inventario.surtir'},
  'inventario.orden_cancelada': {audiencia: 'inventario.surtir'},
  'inventario.devolucion_por_recibir': {audiencia: 'inventario.recibir'},
  'inventario.no_apto': {audiencia: 'inventario.ajustar'},
  'inventario.en_evaluacion': {audiencia: 'calidad.liberar_material'},
  'inventario.recepcion_diferencia': {audiencia: 'inventario.comprar'},
  'inventario.diferencia_revision': {audiencia: 'calidad.revisar_diferencias'},
  'inventario.consumo_corregido': {audiencia: 'produccion.aceptar_diferencias'},
  // D25 (277): a quien aceptó la diferencia que un consumo contradice (audienceUserId).
  'inventario.diferencia_contradicha': {dirigido: true},
  // Equipos
  'equipos.falla': {audiencia: 'equipos.leer'},
  'equipos.bloqueo': {audiencia: 'equipos.leer'},
  'equipos.mantenimiento_vencido': {audiencia: 'equipos.leer'},
  'equipos.mantenimiento_proximo': {audiencia: 'equipos.leer'},
  'equipos.uso_umbral': {audiencia: 'equipos.leer'},
  // Logística (las alertas notificables de logistica/lecturas.js llegan a notify() desde la evaluación de comandos-caja.js)
  'logistica.incidencia': {audiencia: 'logistica.leer'},
  'logistica.devolucion': {audiencia: 'logistica.leer'},
  'logistica.entrega_atrasada': {audiencia: 'logistica.leer'},
  'logistica.bulto_sin_custodio': {audiencia: 'logistica.leer'},
  'logistica.bulto_sin_acuse': {audiencia: 'logistica.leer'},
  // DV-1201-09 (David, 2026-12-01): el aviso de Resguardo lo reciben Logística y la jefa de producción (Coordinación de producción,
  // ACC-05, que se distingue por produccion.supervisar). Un aviso va a un solo permiso: son dos tipos, uno por destinatario.
  'logistica.resguardo_48h': {audiencia: 'logistica.operar'},
  'logistica.resguardo_48h_produccion': {audiencia: 'produccion.supervisar'},
  'logistica.recoleccion_sin_vincular': {audiencia: 'logistica.leer'},
  'logistica.efectivo_sin_entregar': {audiencia: 'logistica.caja'},
  'logistica.caja_diferencia': {audiencia: 'logistica.caja'},
  'logistica.efectivo_por_recibir': {audiencia: 'finanzas.cobranza'},
  // AUD-108 (David, 2026-10-08): reabrir una conciliación de efectivo avisa a quien concilia en Caja, sin montos.
  'logistica.conciliacion_reabierta': {audiencia: 'finanzas.cobranza'},
  'logistica.ruta_publicada': {audiencia: 'logistica.operar'},
  'logistica.orden_cancelada': {audiencia: 'logistica.operar'},
  // Finanzas y Dentistas
  'finanzas.vencido': {audiencia: 'finanzas.leer'},
  'finanzas.pago_reversado': {audiencia: 'finanzas.leer'},
  // C2 (David, 2026-11-10): Caja valida el anticipo con 10 % que registró recepción; si lo rechaza, se reversa y se avisa a
  // Dirección. Ningún permiso es solo de Dirección: de fábrica va a quien puede reversar pagos y se ajusta en Configuración › Avisos.
  'finanzas.anticipo_por_validar': {audiencia: 'logistica.caja'},
  'finanzas.anticipo_rechazado': {audiencia: 'finanzas.reversar'},
  'finanzas.orden_cancelada': {audiencia: 'finanzas.cobranza'},
  'finanzas.trabajo_cancelado': {audiencia: 'finanzas.cobranza'},
  'finanzas.recepcion_corregida': {audiencia: 'finanzas.cxp'},
  // D16 (David, 2026-12-10): Almacén devolvió material al proveedor y el sistema generó la nota de crédito; va a quien lleva Cuentas por pagar, sin importes.
  'finanzas.devolucion_proveedor': {audiencia: 'finanzas.cxp'},
  // D16 ronda 1 (David, 2026-12-11): Cuentas por pagar anuló una devolución; el material regresó al almacén. Va a Almacén, sin importes.
  'inventario.devolucion_anulada': {audiencia: 'inventario.recibir'},
  // AUD-126 (2026-10-08): el excedente de una factura de proveedor subió al recalcularse (AUD-117) y lo nuevo pide autorización;
  // va a quien autoriza excedentes (con «lo autoriza otra persona» encendida, menos quien registró la factura), sin importes.
  'finanzas.excedente_subio': {audiencia: 'finanzas.cxp'},
  'dentistas.alerta': {audiencia: 'dentistas.leer'},
  'cliente.estado': {audiencia: 'dentistas.leer'},
});

// Avisos fijos (276, David, 2026-12-18): se quedan en un recuadro arriba a la derecha hasta marcarlos leídos o dejarlos sin leer.
export const AVISOS_FIJOS = Object.freeze(Object.keys(CATALOGO_AVISOS).filter(k => CATALOGO_AVISOS[k].fijo).sort());

// Audiencia de la regla de fábrica: el permiso del tipo, o ninguna (null) si el aviso es dirigido o el código usa varias.
export function audienciaDeFabrica(kind) {
  const t = CATALOGO_AVISOS[kind];
  if (!t) throw new Error(`tipo de aviso fuera del catálogo: ${kind}`);
  return t.audiencia ?? null;
}

// Reglas de fábrica, una por tipo, en orden de tipo: panel encendido, correo apagado y la audiencia de fábrica.
export const reglasDeFabrica = () => Object.keys(CATALOGO_AVISOS).sort()
  .map(kind => ({kind, panel: true, email: false, audience_permission: audienciaDeFabrica(kind)}));

// Crea en la transacción de `c` las reglas de fábrica que falten (una regla existente no se toca, ajustada o no: ON CONFLICT DO
// NOTHING). `correo` (solo las semillas de desarrollo) son tipos con la preferencia de correo encendida de EJEMPLO; este entorno no
// envía correo. Devuelve los tipos de las reglas que creó, en orden de tipo (ninguno si ya estaban todas).
export async function crearReglasDeFabrica(c, labId, {correo = []} = {}) {
  const ajenos = correo.filter(k => !CATALOGO_AVISOS[k]);
  if (ajenos.length) throw new Error(`tipos de aviso fuera del catálogo: ${ajenos.join(', ')}`);
  const creadas = [];
  for (const r of reglasDeFabrica()) {
    const {rows} = await c.query(`INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT DO NOTHING RETURNING kind`, [labId, r.kind, r.panel, correo.includes(r.kind), r.audience_permission]);
    creadas.push(...rows.map(x => x.kind));
  }
  return creadas;
}
