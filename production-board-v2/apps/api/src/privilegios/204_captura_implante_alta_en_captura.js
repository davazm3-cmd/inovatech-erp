// Contrato de privilegios del runtime para 204_captura_implante_alta_en_captura.sql: solo concede EXECUTE sobre la función
// capture_add_implant_item (alta de sistema o conexión de implante); el runtime sigue sin escribir tech_catalog_items.
export const MIGRACION='204_captura_implante_alta_en_captura.sql';
export const PRIVILEGIOS={};
