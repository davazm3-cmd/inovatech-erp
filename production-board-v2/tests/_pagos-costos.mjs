// Las pruebas de navegador que usan la cuenta de Recepción para ver Finanzas, nómina o costos le dan «Pagos y costos» como lo haría
// el administrador: de fábrica nadie lo tiene (David, 2026-12-08). Va directo a la base de la prueba y se retira al terminar.
export const RECEPCION_ID = 'a0000000-0000-4000-8000-000000000009';
export async function darPagosYCostos(pool, usuarios = [RECEPCION_ID]) {
  for (const id of usuarios) {
    await pool.query(`INSERT INTO user_roles(laboratory_id,user_id,role_id)
      SELECT u.laboratory_id,u.id,r.id FROM users u JOIN roles r ON r.laboratory_id=u.laboratory_id AND r.label='Pagos y costos' WHERE u.id=$1
      ON CONFLICT DO NOTHING`, [id]);
  }
}
export async function quitarPagosYCostos(pool, usuarios = [RECEPCION_ID]) {
  for (const id of usuarios) {
    await pool.query(`DELETE FROM user_roles ur USING roles r WHERE r.laboratory_id=ur.laboratory_id AND r.id=ur.role_id AND r.label='Pagos y costos' AND ur.user_id=$1`, [id]);
  }
}
