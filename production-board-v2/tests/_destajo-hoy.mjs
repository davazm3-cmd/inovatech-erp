// El primer día de cada quincena el periodo abierto de la semilla todavía no tiene trabajos: las pruebas de nómina que calculan
// ese periodo registran antes uno de hoy, avanzando una unidad de ejemplo con el comando real. Los demás días no hace nada.
import assert from 'node:assert/strict';
export async function asegurarTrabajoEnPeriodoAbierto(pool, {page, comando, lectura}) {
  const enPeriodo = async () => (await pool.query(`SELECT count(*)::int AS n FROM payroll_periods pp
    JOIN piecework_participations p ON p.laboratory_id=pp.laboratory_id AND (p.work_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN pp.starts_on AND pp.ends_on
    JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision) AND NOT v.voided AND v.evidence_declared
    WHERE pp.status='abierto'`)).rows[0].n;
  if (await enPeriodo()) return;
  const personal = (await pool.query("SELECT id FROM staff_members WHERE active AND employee_code LIKE 'EMP-%' ORDER BY employee_code")).rows;
  const unidades = (await lectura(page, '/destajo/unidades')).body.items.filter(x => x.estado === 'en_flujo');
  const rechazos = [];
  for (const u of unidades) {
    for (const {id} of personal) {
      const unidad = (await lectura(page, `/tablero/ordenes/${u.order_id}`)).body.units.find(x => x.id === u.unit_id);
      const r = await comando(page, `/produccion/unidades/${u.unit_id}/avance`, {expected_revision: unidad.revision,
        participacion: {staff_id: id, evidencia: true, completitud: 'completa'}});
      if (r.status === 200 && await enPeriodo()) return;
      rechazos.push(`${u.unit_code}: ${r.status} ${r.body?.code ?? ''}`);
      if (r.status === 200) break; // avanzó sin participación pagable: probar con otra unidad
    }
  }
  assert.fail(`ninguna unidad de ejemplo dejó un trabajo en el periodo abierto: ${rechazos.slice(0, 8).join(' · ')}`);
}
