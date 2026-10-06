// Contrato de privilegios del runtime para 027_equipos.sql (transcripción explícita de sus GRANT).
export const MIGRACION = '027_equipos.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    equipment: SI, equipment_maintenance_plans: SI, equipment_work_orders: SI, equipment_work_order_lines: SI,
    equipment_usage_records: SI, equipment_blocks: SI, equipment_events: SI, equipment_alert_notices: SI,
  },
  columns: {
    equipment: {UPDATE: ['code', 'name', 'type_code', 'site_id', 'station_id', 'responsible_staff_id', 'location', 'brand', 'model', 'serial_number',
      'supplier', 'purchase_date', 'installation_date', 'warranty_end', 'acquisition_cost', 'useful_life_years', 'wear_level', 'wear_assessed_at',
      'wear_note', 'replacement_target_date', 'replacement_note', 'notes', 'retired_at', 'retired_by', 'retirement_reason', 'revision']},
    equipment_maintenance_plans: {UPDATE: ['name', 'frequency_unit', 'frequency_value', 'cycles_threshold', 'hours_threshold', 'checklist',
      'last_done_on', 'next_due_on', 'last_service_at', 'active', 'revision']},
    equipment_work_orders: {UPDATE: ['scheduled_for', 'assigned_staff_id', 'status', 'started_at', 'started_by', 'checklist_results', 'resolution',
      'closed_at', 'closed_by', 'closed_on', 'cancel_reason', 'cancelled_at', 'cancelled_by', 'revision']},
    equipment_blocks: {UPDATE: ['released_at', 'released_by', 'release_note', 'revision']},
  },
};
