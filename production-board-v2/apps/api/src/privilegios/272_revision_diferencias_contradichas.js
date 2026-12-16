// Contrato de privilegios del runtime para 272_revision_diferencias_contradichas.sql (D25): la API registra la ratificación o la
// revocación de una diferencia aceptada que un consumo posterior contradijo, y la lee. El registro es inmutable y la base exige que
// la diferencia esté aceptada y sea del trabajo que se indica.
export const MIGRACION = '272_revision_diferencias_contradichas.sql';
export const PRIVILEGIOS = {
  table: {inventory_difference_reviews: ['SELECT', 'INSERT']},
  guardedBy: {
    inventory_difference_reviews: [['immutable_inventory_difference_review', 'immutable_record'],
      ['check_inventory_difference_review', 'check_inventory_difference_review']],
  },
};
