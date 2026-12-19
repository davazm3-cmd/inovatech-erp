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

// Desde el 2026-12-18 Administración de fábrica ve costos, destajo y nómina (David; sin aprobar ni pagar la nómina). Las pruebas
// de «quien aprueba compras sin el permiso de costos» (AUD-21, AUD-34) simulan ese rol del laboratorio quitándole esos tres
// permisos al rol Administración en la base de la prueba, y se los devuelven al terminar. auth_revision obliga a sus miembros a
// releer su autoridad.
const PAGOS_Y_COSTOS = ['destajo.leer', 'nomina.leer', 'inventario.costos'];
const releer = pool => pool.query(`UPDATE users u SET auth_revision=u.auth_revision+1 FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
  WHERE r.label='Administración del laboratorio' AND u.laboratory_id=ur.laboratory_id AND u.id=ur.user_id`);
export async function quitarCostosAdministracion(pool) {
  await pool.query(`DELETE FROM role_permissions rp USING roles r WHERE r.laboratory_id=rp.laboratory_id AND r.id=rp.role_id
    AND r.label='Administración del laboratorio' AND rp.permission=ANY($1::text[])`, [PAGOS_Y_COSTOS]);
  await releer(pool);
}
export async function devolverCostosAdministracion(pool) {
  await pool.query(`INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)
    SELECT gen_random_uuid(),r.laboratory_id,r.id,p,'laboratorio',NULL FROM roles r CROSS JOIN unnest($1::text[]) p
    WHERE r.label='Administración del laboratorio'
      AND NOT EXISTS(SELECT 1 FROM role_permissions x WHERE x.laboratory_id=r.laboratory_id AND x.role_id=r.id AND x.permission=p)`, [PAGOS_Y_COSTOS]);
  await releer(pool);
}
