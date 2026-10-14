export const MIGRACION='110_captura_casos_continuidad.sql';
export const PRIVILEGIOS={table:{order_archive_events:['SELECT','INSERT'],order_groups:['SELECT','INSERT'],order_group_members:['SELECT','INSERT']},guardedBy:{orders:[['check_capture_group_patient','check_capture_group_patient']]}};
