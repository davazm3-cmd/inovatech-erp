import{z}from'zod';
const message=z.strictObject({code:z.string().min(1).max(100),tipo:z.enum(['aviso','aviso_con_motivo','sugerencia']),mensaje:z.string().min(1).max(10000),trabajo:z.number().int().positive().optional(),linea:z.number().int().positive().optional(),diente:z.number().int().min(11).max(85).optional(),blocks_acceptance:z.boolean().optional()});
export const reporteClinicoReceiptShape={warnings:z.array(message).optional(),suggestions:z.array(message).optional()};
