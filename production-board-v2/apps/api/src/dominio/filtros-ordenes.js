const texto = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const categoria = o => ({fija: 'fija', removible: 'removible', implanto: 'implantologia', barras: 'barras', modelos: 'modelos'}[o.works?.[0]?.line_code] ?? 'otros');

// Primer día de la semana (lunes) o del mes de `today` (AAAA-MM-DD, en la zona del laboratorio): «Ingresadas esta semana» y
// «Ingresadas este mes» (David, 2026-12-18) comparan el día de ingreso como texto, igual que «Ingresadas hoy».
export function inicioPeriodo(today, periodo) {
  if (periodo === 'mes') return `${today.slice(0, 8)}01`;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// Los mismos filtros de la lista, evaluados en el servidor sobre el conjunto completo del corte.
export function coincideOrden(o, q, today) {
  const estado = q.estado === 'historial' ? 'entregada' : q.estado;
  if (estado !== 'all' && o.estado_general !== estado) return false;
  if (q.categoria !== 'all' && categoria(o) !== q.categoria) return false;
  if (q.prioridad !== 'all' && o.priority !== q.prioridad) return false;
  if (q.dentista && o.dentist_id !== q.dentista) return false;
  if (q.cobranza !== 'all' && o.economy?.payment_status !== q.cobranza) return false;
  if (q.clinica === 'independiente' && o.customer_kind !== 'independent_dentist') return false;
  if (q.clinica && q.clinica !== 'independiente' && (o.customer_kind !== 'clinic' || o.customer_id !== q.clinica)) return false;
  if (q.solo_prioritarias && o.priority === 'normal') return false;
  if (q.solo_hoy && o.submitted_day !== today) return false;
  if (['semana', 'mes'].includes(q.ingreso) && !(o.submitted_day >= inicioPeriodo(today, q.ingreso) && o.submitted_day <= today)) return false;
  if (q.solo_atrasadas && o.dias_atraso == null) return false;
  const search = texto(q.q);
  return !search || [o.folio, o.patient_reference, o.dentist_name, o.customer_name,
    o.works?.map(w => w.name).join(' ')].some(v => texto(v).includes(search));
}

export function contarOrdenes(items) {
  const counts = {all: items.length, historial: 0, atrasadas: 0};
  for (const o of items) {
    counts[o.estado_general] = (counts[o.estado_general] ?? 0) + 1;
    if (o.estado_general === 'entregada') counts.historial++;
    if (o.dias_atraso != null) counts.atrasadas++;
  }
  return counts;
}
