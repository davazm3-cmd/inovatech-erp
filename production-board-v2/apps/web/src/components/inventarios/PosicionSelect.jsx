import { useInvQuery } from './useInventario';
import { AvisoConteoCiego, CampoSelect } from './ui';
import { STOCK_STATES, fmtQty, fmtDate, fmtVence } from './meta';

const clave = (p) => `${p.lot.id}|${p.warehouse.id}`;
const SIN_FECHA = '9999-12-31';
// FEFO (primero en vencer, primero en salir): elegibles primero, luego por fecha de vencimiento (sin fecha al final), lote y almacén.
const ordenFefo = (a, b) => Number(b.eligible) - Number(a.eligible)
  || (a.lot.expires_at ?? SIN_FECHA).localeCompare(b.lot.expires_at ?? SIN_FECHA)
  || a.lot.code.localeCompare(b.lot.code) || a.warehouse.name.localeCompare(b.warehouse.name);

// Selector de posición (lote × almacén) de un artículo con su estado y existencia, leídos del servidor. Con
// `soloElegibles`, los lotes vencidos o retenidos aparecen deshabilitados (el servidor lo vuelve a validar). Con `fefo`,
// las posiciones se ordenan por vencimiento y se marca como sugerida la elegible con existencia libre que vence primero;
// es solo una sugerencia: se registra el lote que realmente se usó o se mueve.
export default function PosicionSelect({ skuId, value, onChange, soloElegibles = false, fefo = false, label = 'Lote y almacén', warehouseId = null, testId, required }) {
  const params = new URLSearchParams({ limit: '200' });
  if (skuId) params.set('sku_id', skuId);
  if (warehouseId) params.set('warehouse_id', warehouseId);
  const query = useInvQuery(skuId ? `/inventario/existencias?${params}` : null);
  const items = fefo ? [...(query.data?.items ?? [])].sort(ordenFefo) : query.data?.items ?? [];
  const elegibles = items.filter((p) => p.eligible);
  const sugerida = fefo ? elegibles.find((p) => Number(p.free) > 0) ?? elegibles[0] ?? null : null;
  const opciones = items.map((p) => ({
    value: clave(p),
    disabled: soloElegibles && !p.eligible,
    label: `${p.lot.code} · ${p.warehouse.name} · ${fmtQty(p.on_hand, p.sku.unit)} · ${STOCK_STATES[p.state]?.label ?? p.state}`
      + (fefo ? ` · ${fmtVence(p.lot.expires_at)}` : '')
      + (!fefo && p.lot.days_to_expiry !== null && p.lot.days_to_expiry >= 0 && p.lot.days_to_expiry <= 30 ? ' · por caducar' : '')
      + (p === sugerida ? ' · sugerido (vence primero)' : ''),
  }));
  const actual = items.find((p) => clave(p) === value) ?? null;
  const otraSugerida = sugerida && actual && actual.eligible && clave(actual) !== clave(sugerida)
    && (sugerida.lot.expires_at ?? SIN_FECHA) < (actual.lot.expires_at ?? SIN_FECHA);
  return (
    // La columna se ajusta al contenedor: la etiqueta larga de la posición se recorta en el selector en lugar de ensancharlo.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <CampoSelect label={label} value={value} onChange={(v) => onChange(v, items.find((p) => clave(p) === v) ?? null)}
        options={opciones} placeholder={!skuId ? 'Elige primero el artículo' : query.loading ? 'Cargando lotes…' : opciones.length ? 'Selecciona un lote…' : 'Sin existencias de este artículo'}
        disabled={!skuId || !opciones.length} testId={testId} required={required} />
      {!opciones.length && <AvisoConteoCiego aviso={query.data?.blind_count} />}
      {otraSugerida && (
        <p className="text-[10px] text-amber-700" data-testid={testId ? `${testId}-fefo` : undefined}>
          FEFO: {sugerida.lot.code} ({sugerida.warehouse.name}) vence antes, el {fmtDate(sugerida.lot.expires_at)}. Registra el lote que realmente usas.
        </p>
      )}
      {actual && (
        <div className="grid grid-cols-3 gap-2 rounded-md border bg-muted/30 p-2 font-mono text-[10px] tabular-nums text-foreground/80">
          <span>Física: <b className="text-foreground">{fmtQty(actual.on_hand)}</b></span>
          <span>Reservado: <b className="text-blue-700">{fmtQty(actual.reserved)}</b></span>
          <span>Libre: <b className={actual.eligible ? 'text-emerald-700' : 'text-red-600'}>{actual.eligible ? fmtQty(actual.free) : 'no elegible'}</b></span>
        </div>
      )}
    </div>
  );
}
