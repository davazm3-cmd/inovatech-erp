export const MIGRACION='107_captura_escaneo.sql';
export const PRIVILEGIOS={table:{order_scan_links:['SELECT','INSERT']},columns:{order_scan_links:{UPDATE:['withdrawn_at','withdrawn_by','withdraw_reason','withdraw_operation_id']}},guardedBy:{order_scan_links:[['guard_scan_link','guard_scan_link']]}};
