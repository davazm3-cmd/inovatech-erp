-- Destajo sin responsable ni colaborador (laboratorio, 2026-11-24, PAG-01; David, 2026-11-28, CX-08): una persona cobra la
-- estación completa. La línea de nómina ya no lleva rol; la columna queda sin uso y admite nulo. Las líneas ya calculadas
-- conservan su valor histórico (son inmutables). No toca `collaborators` de las versiones: las filas históricas pueden traerlos; el cálculo de nómina ya no los paga y los marca como incidencia.
-- Sin bonos de producción (CX-07): no hay columnas ni tablas de bono; las reglas viven en la configuración versionada
-- (`destajo.ajustes`), que se cambia por código y esquema, no por esta migración.
ALTER TABLE public.payroll_lines ALTER COLUMN role DROP NOT NULL;
