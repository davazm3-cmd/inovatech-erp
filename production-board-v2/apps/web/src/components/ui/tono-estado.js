// B3 (auditoría de UX, David, 2026-12-05): colores de estado y alarmas.
// - bloqueo (rojo): solo lo que impide producir o entregar hoy: bloqueo de equipo, cuarentena, retiro de lote e
//   incidencia de entrega; el reorden crítico con lo disponible en 0 y la no conformidad que bloquea la unidad.
// - riesgo (naranja): atención próxima: reorden crítico con existencia, no conformidad, alerta alta de equipo.
// - neutro (gris): informativo.
// - bien (verde): terminado o en regla.
// Un aviso del servidor trae `severity` (critica, advertencia, info): `tonoDeSeveridad` lo traduce.
export const TONO_ESTADO = {
  bloqueo: { punto: 'bg-red-600', texto: 'text-red-700', insignia: 'border-red-200 bg-red-50 text-red-700' },
  riesgo: { punto: 'bg-orange-500', texto: 'text-orange-700', insignia: 'border-orange-200 bg-orange-50 text-orange-700' },
  neutro: { punto: 'bg-slate-400', texto: 'text-muted-foreground', insignia: 'border-slate-200 bg-slate-50 text-slate-700' },
  bien: { punto: 'bg-emerald-600', texto: 'text-emerald-700', insignia: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
};

const POR_SEVERIDAD = { critica: 'bloqueo', advertencia: 'riesgo', info: 'neutro' };

export const tonoDeSeveridad = (severidad) => TONO_ESTADO[POR_SEVERIDAD[severidad] ?? 'neutro'];
