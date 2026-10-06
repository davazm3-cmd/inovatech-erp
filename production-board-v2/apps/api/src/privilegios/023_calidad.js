// Contrato de privilegios del runtime para 023_calidad.sql.
export const MIGRACION = '023_calidad.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {quality_checklists: SI, quality_checklist_versions: SI, quality_inspections: SI, nonconformities: SI, reworks: SI},
  columns: {
    quality_checklists: {UPDATE: ['name', 'line_id', 'current_version', 'active', 'revision']},
    nonconformities: {UPDATE: ['status', 'resolution', 'closed_by', 'closed_at', 'revision']},
    reworks: {UPDATE: ['station_id', 'assigned_staff_id', 'status', 'started_at', 'completed_at', 'completed_by', 'revision']},
  },
};
