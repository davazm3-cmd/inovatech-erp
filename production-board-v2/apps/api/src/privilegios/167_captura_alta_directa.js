export const MIGRACION='167_captura_alta_directa.sql';
export const PRIVILEGIOS={
 table:{
  capture_preparations:['SELECT','INSERT'],
  capture_prepared_files:['SELECT','INSERT'],
  capture_prepared_file_contents:['SELECT','INSERT','DELETE'],
  capture_prepared_links:['SELECT','INSERT'],
 },
 columns:{capture_preparations:{UPDATE:['consumed_at','discarded_at','order_id']}},
 guardedBy:{
  capture_preparations:[['capture_preparation_guard','capture_preparation_guard']],
  capture_prepared_files:[['immutable_capture_prepared_files','immutable_record']],
  capture_prepared_file_contents:[['capture_prepared_content_delete_guard','capture_prepared_content_delete_guard']],
  capture_prepared_links:[['immutable_capture_prepared_links','immutable_record']],
 },
};
