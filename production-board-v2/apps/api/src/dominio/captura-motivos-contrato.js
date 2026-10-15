import{z}from'zod';
const message=z.strictObject({code:z.string().min(1).max(100),tipo:z.enum(['aviso','aviso_con_motivo','sugerencia']),mensaje:z.string().min(1).max(10000),trabajo:z.number().int().positive().optional(),linea:z.number().int().positive().optional(),diente:z.number().int().min(11).max(85).optional(),blocks_acceptance:z.boolean().optional(),
 // V-155: datos clínicos de la celda deducida (los da shared/captura-reporte-clinico.mjs).
 deduccion:z.strictObject({concepto:z.string().max(500).nullable(),desde:z.number().int().min(0).max(32).nullable(),hasta:z.number().int().min(0).max(32).nullable(),arcada:z.string().max(20).nullable(),extension:z.string().max(20).nullable(),piezas:z.number().int().min(0).max(32).nullable(),dientes:z.array(z.number().int().min(11).max(85)).max(32),ganchos:z.array(z.number().int().min(11).max(85)).max(32)}).optional()});
export const reporteClinicoReceiptShape={warnings:z.array(message).optional(),suggestions:z.array(message).optional()};
