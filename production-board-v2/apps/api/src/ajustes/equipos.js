import {z} from 'zod';

// Ámbitos de configuración del módulo Equipos. Los valores los fija el laboratorio (Configuración → Equipos y activos);
// la semilla erp carga valores de EJEMPLO tomados del prototipo. Ningún valor de negocio vive en el código: sin versión
// vigente, los comandos que dependen del ámbito responden 409 CONFIGURACION_PENDIENTE y las consultas lo informan.
const LEER = ['configuracion.leer', 'equipos.leer'];
const ESCRIBIR = ['configuracion.gestionar', 'equipos.configurar'];

export const AMBITOS = {
  'equipos.mantenimiento': {modulo: 'equipos', titulo: 'Mantenimiento preventivo y alertas de equipos', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      // Aviso «próximo» N días antes del servicio programado (si está activo). «Vencido» no depende de política.
      recordatorio_activo: z.boolean(),
      dias_recordatorio: z.number().int().min(0).max(365),
      // Porcentaje del umbral de uso (horas/ciclos desde el último servicio) que dispara la advertencia; 100 % = umbral alcanzado.
      umbral_uso_aviso_pct: z.number().int().min(1).max(100),
      // Cerrar una orden de mantenimiento exige al menos un archivo de evidencia adjunto.
      exigir_evidencia_cierre: z.boolean(),
      // Una falla de severidad alta registra además un bloqueo productivo de la estación del equipo; si detiene o solo avisa lo elige cada estación (stations.block_stops).
      bloquear_en_falla_critica: z.boolean(),
    })},
  'equipos.vida_util': {modulo: 'equipos', titulo: 'Vida útil y estimación operativa de reposición', leer: LEER, escribir: ESCRIBIR,
    // Estimación OPERATIVA (no contable, sin reglas fiscales): la depreciación contable la gobierna Finanzas.
    esquema: z.strictObject({
      vida_util_default_anios: z.number().int().min(1).max(50),
      umbral_evaluar_pct: z.number().int().min(1).max(100),
      evaluar_con_desgaste_alto: z.boolean(),
      estimacion_reposicion: z.boolean(),
    })},
};
