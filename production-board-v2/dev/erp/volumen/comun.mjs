// Piezas compartidas de la prueba de volumen (H-21): el marcador de las órdenes generadas y la guarda de la base.
// Paciente de ejemplo de toda orden generada: así se sabe qué es volumen y qué es la semilla.
export const PACIENTE_VOLUMEN = 'Volumen · SINTÉTICO';

// La base debe ser de prueba Y llevar la marca del arnés (dev/erp/entorno-prueba.mjs): no basta con el nombre.
export async function exigirBaseDePrueba(db, nombre) {
  const marca = (await db.query("SELECT coalesce(shobj_description(oid,'pg_database'),'') AS m FROM pg_database WHERE datname=current_database()")).rows[0].m;
  if (marca !== 'entorno-prueba') throw new Error(`la base ${nombre} no lleva la marca «entorno-prueba»: la prueba de volumen no la toca`);
}
