import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { minutosEfectivos, textoTiempo } from '@/lib/tiempos';
import { useCambiosSinGuardar } from '@/lib/recargaSegura';
import { Aviso, Campo, Consulta, NativeSelect, avisarCambio, mensajeError, useRecargaAlCambiar } from './shared';

// Tiempos de producción por paso y por producto (API /produccion/tiempos; decisión de David del 2026-10-18). Cada paso de
// la ruta lleva mínimo y máximo con unidad, «depende» con nota, o queda sin dato. Para calcular entregas y carga se usa el
// máximo; «día» vale una jornada (Plazos sugeridos de compromiso). Un producto puede llevar su propio tiempo en los pasos
// que dependen del material; en los que deja vacíos usa el de la ruta. Guardar no versiona la ruta.
const UNIDADES = [['min', 'min'], ['h', 'h'], ['dia', 'día']];
const vacio = { min_value: '', min_unit: 'min', max_value: '', max_unit: 'min', depends: false, note: '' };
const aBorrador = (t) => (t ? {
  min_value: t.min_value == null ? '' : String(Number(t.min_value)), min_unit: t.min_unit ?? 'min',
  max_value: t.max_value == null ? '' : String(Number(t.max_value)), max_unit: t.max_unit ?? 'min',
  depends: Boolean(t.depends), note: t.note ?? '',
} : { ...vacio });
const conDato = (b) => b.min_value.trim() !== '' || b.max_value.trim() !== '' || b.depends;
const aTiempo = (b) => ({
  min_value: b.min_value.trim() === '' ? null : b.min_value.trim(), min_unit: b.min_value.trim() === '' ? null : b.min_unit,
  max_value: b.max_value.trim() === '' ? null : b.max_value.trim(), max_unit: b.max_value.trim() === '' ? null : b.max_unit,
  depends: b.depends, note: b.note.trim() || null,
});
const minutosTexto = (m) => (m == null ? null : m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);

function Duracion({ valor, unidad, onValor, onUnidad, disabled, etiqueta }) {
  return (
    <div className="flex items-center gap-1">
      <Input value={valor} onChange={(e) => onValor(e.target.value)} disabled={disabled} inputMode="decimal" aria-label={etiqueta}
        className="h-8 w-12 px-1.5 text-xs" placeholder="—" />
      <NativeSelect value={unidad} onChange={(e) => onUnidad(e.target.value)} disabled={disabled} aria-label={`Unidad de ${etiqueta.toLowerCase()}`} className="w-[58px] px-1">
        {UNIDADES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
    </div>
  );
}

function TablaTiempos({ data, ruta, producto }) {
  const { enviarComando } = useCommand();
  const juego = producto ? producto.times : ruta.times;
  // El borrador nace de lo guardado; Contenido remonta la tabla al cambiar de ruta, de producto o de revisión.
  const [borrador, setBorrador] = useState(() => Object.fromEntries(ruta.nodes.map((n) => [n.node_code, aBorrador(juego.steps[n.node_code])])));
  const [guardando, setGuardando] = useState(false);
  const jornada = data.jornada_horas;
  const editable = data.puede_editar;
  const cambiar = (code, campo, valor) => setBorrador((b) => ({ ...b, [code]: { ...b[code], [campo]: valor } }));
  const sucio = ruta.nodes.some((n) => {
    const a = aTiempo(borrador[n.node_code] ?? vacio), b = aTiempo(aBorrador(juego.steps[n.node_code]));
    return JSON.stringify(a) !== JSON.stringify(b);
  });
  useCambiosSinGuardar('tiempos', sucio, { etiqueta: 'los tiempos de producción' }); // regla única (lib/recargaSegura.js)
  const guardar = async () => {
    setGuardando(true);
    try {
      const steps = ruta.nodes.filter((n) => conDato(borrador[n.node_code] ?? vacio)).map((n) => ({ node_code: n.node_code, ...aTiempo(borrador[n.node_code]) }));
      await enviarComando(`/produccion/tiempos/rutas/${ruta.id}`, { expected_revision: juego.revision, catalog_item_id: producto?.catalog_item_id ?? null, steps });
      toast.success('Tiempos guardados', { description: producto ? `${ruta.code} · ${producto.display_name}` : `${ruta.code} · ${ruta.name}` });
      avisarCambio();
    } catch (e) {
      if (e.status === 409) { avisarCambio(); toast.error('Otra persona cambió estos tiempos', { description: 'Se recargaron; revisa y vuelve a guardar.' }); }
      else toast.error('No se guardaron los tiempos', { description: mensajeError(e) });
    } finally { setGuardando(false); }
  };
  const sinDato = ruta.nodes.filter((n) => {
    const propio = borrador[n.node_code];
    const t = producto && !conDato(propio ?? vacio) ? ruta.times.steps[n.node_code] : propio && conDato(propio) ? aTiempo(propio) : null;
    return minutosEfectivos(t, jornada) == null;
  }).length;

  return (
    <div className="pb-3">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[700px] text-[11px]" data-testid="tabla-tiempos">
          <thead className="bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-2 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">Paso</th>
              <th className="px-2 py-2 font-medium">Mínimo</th>
              <th className="px-2 py-2 font-medium">Máximo</th>
              <th className="px-2 py-2 font-medium">Depende</th>
              <th className="px-2 py-2 font-medium">Nota</th>
              <th className="whitespace-nowrap px-2 py-2 font-medium">Para calcular</th>
            </tr>
          </thead>
          <tbody>
            {ruta.nodes.map((n) => {
              const b = borrador[n.node_code] ?? vacio;
              const deRuta = ruta.times.steps[n.node_code] ?? null;
              const usaRuta = producto && !conDato(b);
              const minutos = minutosEfectivos(usaRuta ? deRuta : conDato(b) ? aTiempo(b) : null, jornada);
              const diaSinJornada = !jornada && (b.max_unit === 'dia' || (!b.max_value && b.min_unit === 'dia')) && conDato(b);
              return (
                <tr key={n.node_code} className="border-t align-middle" data-testid={`paso-${n.node_code}`}>
                  <td className="px-2 py-1.5 text-muted-foreground">{n.ordinal}</td>
                  <td className="px-2 py-1.5">
                    <p className="font-medium text-foreground">{n.label}</p>
                    <p className="text-[10px] text-muted-foreground">{n.station_label}</p>
                  </td>
                  <td className="px-2 py-1.5"><Duracion etiqueta={`Mínimo de ${n.label}`} valor={b.min_value} unidad={b.min_unit} disabled={!editable}
                    onValor={(v) => cambiar(n.node_code, 'min_value', v)} onUnidad={(v) => cambiar(n.node_code, 'min_unit', v)} /></td>
                  <td className="px-2 py-1.5"><Duracion etiqueta={`Máximo de ${n.label}`} valor={b.max_value} unidad={b.max_unit} disabled={!editable}
                    onValor={(v) => cambiar(n.node_code, 'max_value', v)} onUnidad={(v) => cambiar(n.node_code, 'max_unit', v)} /></td>
                  <td className="px-2 py-1.5 text-center">
                    <input type="checkbox" checked={b.depends} disabled={!editable} aria-label={`${n.label} depende`} className="h-3.5 w-3.5"
                      onChange={(e) => cambiar(n.node_code, 'depends', e.target.checked)} />
                  </td>
                  <td className="px-2 py-1.5"><Input value={b.note} title={b.note || undefined} disabled={!editable} maxLength={200} aria-label={`Nota de ${n.label}`}
                    placeholder={b.depends ? 'De qué depende' : ''} className="h-8 min-w-[110px] px-2 text-xs" onChange={(e) => cambiar(n.node_code, 'note', e.target.value)} /></td>
                  <td className={cn('whitespace-nowrap px-2 py-1.5', minutos == null ? 'text-amber-700' : 'text-foreground/80')}>
                    {minutos != null ? minutosTexto(minutos) : diaSinJornada ? 'falta la jornada' : 'sin dato'}
                    {usaRuta && <p className="text-[10px] text-muted-foreground">de la ruta: {textoTiempo(deRuta)}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2">
        <p className="text-[10px] text-muted-foreground">
          {sinDato ? `${sinDato} de ${ruta.nodes.length} pasos sin tiempo: el tablero usa el tiempo estándar de su estación y Riesgo de entrega avisa «estimación incompleta».`
            : 'Todos los pasos tienen tiempo.'}
        </p>
        <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!editable || !sucio || guardando} onClick={guardar}
          title={editable ? undefined : 'Requiere configurar Producción'}>
          {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar tiempos
        </Button>
      </div>
    </div>
  );
}

export function TiemposView() {
  const query = useApiQuery('/produccion/tiempos');
  useRecargaAlCambiar(query.reload);
  const [lineId, setLineId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [itemId, setItemId] = useState('');
  return (
    <Consulta query={query} label="Cargando tiempos…" restricted="Tu perfil no puede consultar los tiempos de producción.">
      {(data) => <Contenido data={data} lineId={lineId} setLineId={setLineId} routeId={routeId} setRouteId={setRouteId} itemId={itemId} setItemId={setItemId} />}
    </Consulta>
  );
}

function Contenido({ data, lineId, setLineId, routeId, setRouteId, itemId, setItemId }) {
  const lineas = data.lines.filter((l) => l.active || data.routes.some((r) => r.line_id === l.id));
  const linea = lineas.find((l) => l.id === lineId) ?? lineas[0] ?? null;
  const rutas = useMemo(() => data.routes.filter((r) => r.line_id === linea?.id && r.version != null), [data.routes, linea?.id]);
  const ruta = rutas.find((r) => r.id === routeId) ?? rutas[0] ?? null;
  const producto = ruta?.products.find((p) => p.catalog_item_id === itemId) ?? null;
  return (
    <div className="space-y-3 pt-2">
      {data.jornada_horas
        ? <Aviso>«1 día» equivale a una jornada de {data.jornada_horas} h (se configura en «Plazos sugeridos de compromiso»). Para calcular se usa el máximo de cada rango.</Aviso>
        : <Aviso tono="ambar">Sin jornada configurada en «Plazos sugeridos de compromiso»: los tiempos en días quedan sin calcular hasta que se configure.</Aviso>}
      <div className="grid gap-2 sm:grid-cols-3">
        <Campo label="Línea" htmlFor="tiempos-linea">
          <NativeSelect id="tiempos-linea" value={linea?.id ?? ''} onChange={(e) => { setLineId(e.target.value); setRouteId(''); setItemId(''); }}>
            {lineas.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </NativeSelect>
        </Campo>
        <Campo label="Ruta" htmlFor="tiempos-ruta">
          <NativeSelect id="tiempos-ruta" value={ruta?.id ?? ''} disabled={!rutas.length} onChange={(e) => { setRouteId(e.target.value); setItemId(''); }}>
            {rutas.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}{r.published ? '' : ' (borrador)'}</option>)}
          </NativeSelect>
        </Campo>
        <Campo label="Tiempos de" htmlFor="tiempos-producto" hint={producto ? 'Los pasos vacíos usan el tiempo de la ruta.' : undefined}>
          <NativeSelect id="tiempos-producto" value={producto?.catalog_item_id ?? ''} disabled={!ruta?.products.length} onChange={(e) => setItemId(e.target.value)}>
            <option value="">Toda la ruta</option>
            {(ruta?.products ?? []).map((p) => <option key={p.catalog_item_id} value={p.catalog_item_id}>{p.display_name}</option>)}
          </NativeSelect>
        </Campo>
      </div>
      {ruta
        ? <TablaTiempos key={`${ruta.id}:${producto?.catalog_item_id ?? ''}:${(producto ?? ruta).times.revision}`} data={data} ruta={ruta} producto={producto} />
        : <p className="px-1 pb-3 text-[11px] text-muted-foreground">Esta línea no tiene rutas con pasos. Las rutas se crean en Producción → Rutas de producción.</p>}
    </div>
  );
}
