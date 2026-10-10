import {z} from 'zod';

// Ámbitos de configuración del módulo Finanzas. Los valores los fija el laboratorio; la semilla del entorno erp carga
// valores de EJEMPLO SINTÉTICOS (tomados del prototipo cuando existían) y lo declara en el motivo de la versión. Sin
// configuración vigente, el comando o la consulta que los necesita responde 409 CONFIGURACION_PENDIENTE: el código no
// contiene valores por defecto de negocio. `finanzas.credito` ya existe en ajustes/base.js y se reutiliza.
const LEER = ['configuracion.leer', 'finanzas.leer'];
const ESCRIBIR = ['configuracion.gestionar', 'finanzas.configurar'];
const linea = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);
const codigoProveedor = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/);
const dias = z.number().int().min(0).max(365);

export const AMBITOS = {
  // Tramos de antigüedad de saldos: límites superiores (días vencidos) en orden estrictamente creciente. Con [30,60,90]
  // los tramos son Corriente (no vencido), 1–30, 31–60, 61–90 y más de 90 días. Se usan en cuentas por cobrar y por pagar.
  'finanzas.aging': {modulo: 'finanzas', titulo: 'Tramos de antigüedad de saldos', leer: [...LEER, 'finanzas.cxp'], escribir: ESCRIBIR,
    esquema: z.strictObject({limites_dias: z.array(z.number().int().min(1).max(3650)).min(1).max(8)
      .refine(v => v.every((d, i) => i === 0 || d > v[i - 1]), 'los límites deben ser crecientes')})},
  // Estimaciones referenciales de la economía de flujo (no contables): % del ingreso de la UP que se estima como
  // material, por línea de producción (con `otros` obligatorio), y costo estimado de mano de obra por minuto de proceso.
  // Solo se usan donde la UP aún no tiene costo real (consumos valorizados de Inventarios o líneas de destajo).
  'finanzas.estimaciones_flujo': {modulo: 'finanzas', titulo: 'Estimaciones de la economía de flujo', leer: [...LEER, 'ordenes.economia'], escribir: ESCRIBIR,
    esquema: z.strictObject({
      material_pct_por_linea: z.record(linea, z.number().min(0).max(100)).refine(v => v.otros !== undefined, 'falta el porcentaje de «otros»'),
      mano_obra_por_minuto: z.number().min(0).max(100000),
    })},
  // Cuentas por pagar: días de crédito de los proveedores para el vencimiento de sus facturas. El dato no existe en el
  // catálogo de proveedores de Inventarios: aquí se fija por código de proveedor y, si no, el valor por defecto.
  // AUD-14 (b) (David, 2026-10-06): tolerancia (%) con la que la factura del proveedor se compara con lo recibido y con la OC. Viene
  // vacía: mientras el laboratorio no la fije, toda diferencia pide la autorización de otra persona (modulos/finanzas-cxp.js).
  // AUD-110 (David, 2026-10-08): la tolerancia sigue vacía de fábrica. «Lo autoriza otra persona» (excedente_autoriza_otra_persona)
  // viene encendida: una versión sin la clave cuenta como encendida y se guarda encendida. Se apaga aquí, con el motivo del cambio
  // (el de toda versión) y la bitácora, como AUD-09; cada excedente que autoriza quien registró la factura con la regla apagada queda
  // escrito como excepción. La base lo repite (075).
  // AUD-116 (David, 2026-10-08): apagarla exige además el permiso «Política de pagos manuales» (AUD-107), con el motivo y la
  // bitácora de toda versión, sin permiso nuevo (apagarExige, modulos/ajustes.js: 403 sin él; la sección lo impide en la web).
  // Encenderla y el resto de la configuración de CxP siguen con el permiso de escritura, como hoy.
  'finanzas.cxp': {modulo: 'finanzas', titulo: 'Cuentas por pagar a proveedores', leer: [...LEER, 'finanzas.cxp'], escribir: ESCRIBIR,
    apagarExige: {permiso: 'finanzas.politica_pagos_manuales', etiqueta: 'Política de pagos manuales',
      reglas: {excedente_autoriza_otra_persona: 'El excedente lo autoriza otra persona'}},
    esquema: z.strictObject({dias_credito_default: dias, dias_por_proveedor: z.record(codigoProveedor, dias),
      tolerancia_factura_pct: z.number().min(0).max(100).nullable().optional().default(null),
      excedente_autoriza_otra_persona: z.boolean().default(true)})},
  // Depreciación contable de los equipos (decisión PENDIENTE del negocio: el método, el valor residual y la fecha base son
  // valores de EJEMPLO). Línea recta: (costo − residual) ÷ meses de vida. Saldos decrecientes: valor en libros =
  // costo × (1 − factor ÷ vida)^(años transcurridos), sin bajar del residual; al terminar la vida queda en el residual.
  'finanzas.depreciacion': {modulo: 'finanzas', titulo: 'Depreciación de activos', leer: [...LEER, 'finanzas.activos'], escribir: ESCRIBIR,
    esquema: z.strictObject({
      metodo: z.enum(['linea_recta', 'saldos_decrecientes']),
      valor_residual_pct: z.number().min(0).max(100),
      factor_saldos_decrecientes: z.number().min(1).max(3),
      fecha_base: z.enum(['compra', 'instalacion']),
    })},
};
