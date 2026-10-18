export const MIGRACION='117_captura_casos_continuidad.sql';
export const PRIVILEGIOS={table:{order_archive_events:['SELECT','INSERT'],order_groups:['SELECT','INSERT'],order_group_members:['SELECT','INSERT']},guardedBy:{orders:[['check_capture_group_patient','check_capture_group_patient']]}};
