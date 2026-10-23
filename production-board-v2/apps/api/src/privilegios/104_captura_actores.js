export const MIGRACION='104_captura_actores.sql';
export const PRIVILEGIOS={table:{customer_branches:['SELECT','UPDATE'],order_context_dentist_scope:['SELECT'],order_context_branch_scope:['SELECT'],customer_portal_policy_versions:['SELECT']},lockedUpdate:['customer_branches']};
// Las funciones EXECUTE están declaradas explícitamente al final de la migración;
// el verificador de privilegios actual acredita relaciones, no funciones.
