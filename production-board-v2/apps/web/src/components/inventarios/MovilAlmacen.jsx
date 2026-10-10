import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ScanLine, Package, MapPin, CheckCircle2, AlertTriangle, History, Camera, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { COUNT_STATUS, fmtQty, fmtMoney, fmtDateTime, isQty, fmtVence, fmtCaducidad } from './meta';
import { StateBadge, SkuPhoto } from './shared';
import { NoDisponible } from './ui';
import { mensajeError, useInvCommand, useInvQuery, usePermisos } from './useInventario';

// Almacén móvil: captura MANUAL del código de lote (o de artículo) y conteo rápido de una posición. El escaneo con
// cámara no está disponible en este entorno. El conteo se registra en el servidor como conteo «móvil» con las mismas
// reglas de aprobación y tolerancia (inventario.conteos).
// H-114 (etapa 6, teléfono): lo útil arriba. La captura del código va primero; mientras la cámara no exista, en lugar del marco
// grande queda una línea compacta; los campos usan 16 px en el teléfono (sin el acercamiento automático del navegador) y, al
// encontrar el lote, la pantalla baja a su resultado (lista de lotes, almacenes o el lote encontrado).
const MovilAlmacen = ({ onSelectLot }) => {
  const permisos = usePermisos();
  const [codigo, setCodigo] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [lotes, setLotes] = useState(null);
  const [posiciones, setPosiciones] = useState(null);
  const [pos, setPos] = useState(null);
  const [contado, setContado] = useState('');
  const [nota, setNota] = useState('');
  const historial = useInvQuery('/inventario/conteos?scope=movil&mios=1');
  const { run, busy } = useInvCommand();
  const resultado = useRef(null);
  const hayResultado = Boolean(pos || lotes || (posiciones && posiciones.length > 1));
  useEffect(() => {
    // scrollIntoView con opciones: estándar (Firefox, Chrome y Safari).
    if (hayResultado) resultado.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [hayResultado, pos]);

  const elegirLote = async (lot) => {
    setBuscando(true);
    try {
      const r = await api(`/inventario/existencias?lot_id=${lot.id}&limit=50`);
      setPosiciones(r.items);
      setLotes(null);
      if (r.items.length === 1) { setPos(r.items[0]); setContado(''); }
      if (!r.items.length) {
        if (r.blind_count?.hidden_skus) toast.info(`Estás contando ese artículo a ciegas (${r.blind_count.counts.join(', ')}): su existencia se ve al enviar el conteo`);
        else toast.info(`El lote ${lot.code} no tiene existencia registrada en ningún almacén`);
      }
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setBuscando(false);
    }
  };
  const buscar = async () => {
    const c = codigo.trim();
    if (!c) return;
    setBuscando(true); setPos(null); setPosiciones(null); setLotes(null);
    try {
      const r = await api(`/inventario/lotes?codigo=${encodeURIComponent(c)}&con_existencia=1&limit=30`);
      if (!r.items.length && r.blind_count?.hidden_skus) {
        toast.info('Conteo ciego en curso', { description: `Si buscas un artículo que cuentas a ciegas (${r.blind_count.counts.join(', ')}), su existencia se ve al enviar el conteo.` });
      } else if (!r.items.length) toast.error('Código no encontrado', { description: 'No hay lotes con existencia para ese código de lote o artículo.' });
      else if (r.items.length === 1) await elegirLote(r.items[0]);
      else setLotes(r.items);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setBuscando(false);
    }
  };
  const confirmar = async () => {
    const r = await run('/inventario/conteos/movil', { lot_id: pos.lot.id, warehouse_id: pos.warehouse.id, counted_qty: contado.trim(), note: nota.trim() || null }, {
      success: (x) => (x.differences === 0 ? `${x.folio}: conciliado sin diferencias`
        : x.status === 'en_revision' ? `${x.folio}: diferencia fuera de tolerancia, pendiente de aprobación` : `${x.folio}: ajuste aplicado (${x.adjustments})`),
    });
    if (r) { setPos(null); setPosiciones(null); setContado(''); setNota(''); setCodigo(''); }
  };
  // INV-11: con «Conteo ciego», quien puede contar no ve la existencia del sistema (ni su valor ni la diferencia) antes de
  // enviar; la ve en el resultado. Quien solo consulta la sigue viendo.
  const ciego = historial.data?.settings?.conteo_ciego === true && permisos.ajustar;
  const cantidad = (q, unit) => (ciego ? '—' : fmtQty(q, unit));
  const diff = !ciego && pos && isQty(contado, { positive: false }) ? Number(contado) - Number(pos.on_hand) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b bg-card px-4 py-3 sm:px-5">
        <ScanLine className="h-5 w-5 text-primary" />
        <div>
          <h2 className="text-sm font-semibold">Almacén móvil</h2>
          <p className="text-[11px] text-muted-foreground">Captura del código y conteo en piso · registrado en el servidor</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <div className="mx-auto max-w-md">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); buscar(); }}>
            <Input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Código de lote o de artículo" aria-label="Código de lote o de artículo"
              className="h-10 flex-1 font-mono sm:h-9" data-testid="inv-movil-codigo" autoComplete="off" />
            <Button type="submit" variant="outline" size="sm" className="h-10 gap-1.5 sm:h-9" disabled={!codigo.trim() || buscando} data-testid="inv-movil-buscar">
              {buscando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Package className="h-3.5 w-3.5" />} Buscar
            </Button>
          </form>
          {/* Sin cámara en este entorno: una línea, no el marco de escaneo (que ocupaba media pantalla del teléfono). */}
          <div className="mt-2" data-testid="inv-movil-sin-camara">
            <NoDisponible>
              <Camera className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] opacity-70" aria-hidden="true" />
              Escaneo con cámara (código de barras o QR): no disponible en este entorno. Escribe el código impreso en la etiqueta.
            </NoDisponible>
          </div>
          <div ref={resultado} className="scroll-mt-2" />

          {lotes && (
            <ul className="mt-3 divide-y rounded-xl border bg-card">
              {lotes.map((l) => (
                <li key={l.id}>
                  <button className="flex w-full items-center justify-between gap-2 p-2.5 text-left hover:bg-muted/40" onClick={() => elegirLote(l)} data-testid="inv-movil-lote">
                    <span><span className="font-mono text-[12px] font-medium">{l.code}</span><span className="block text-[10px] text-muted-foreground">{l.sku_code} · {fmtVence(l.expires_at)}</span></span>
                    <span className="font-mono text-[11px] tabular-nums">{cantidad(l.on_hand, l.unit)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {posiciones && posiciones.length > 1 && !pos && (
            <div className="mt-3 rounded-xl border bg-card p-2.5">
              <p className="text-[11px] font-medium text-muted-foreground">El lote está en varios almacenes: elige dónde cuentas.</p>
              <div className="mt-2 grid gap-1.5">
                {posiciones.map((p) => (
                  <Button key={p.warehouse.id} variant="outline" size="sm" className="justify-between text-xs" onClick={() => { setPos(p); setContado(''); }}>
                    <span>{p.warehouse.name}</span><span className="font-mono">{cantidad(p.on_hand, p.sku.unit)}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        {pos && (
          <div className="mx-auto mt-4 max-w-md rounded-2xl border bg-card p-4" data-testid="inv-movil-posicion">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Lote encontrado</span>
            </div>
            <div className="mt-3 flex gap-3">
              <SkuPhoto photo={pos.sku.photo_key} name={pos.sku.name} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[11px] text-muted-foreground">{pos.sku.code}</div>
                <h3 className="text-[13px] font-semibold leading-snug text-foreground">{pos.sku.name}</h3>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <MapPin className="h-3 w-3" /> {pos.warehouse.name}{pos.location ? ` · ${pos.location.code}` : ''}
                </div>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
              <div className="rounded-lg bg-muted/40 p-2">
                <dt className="text-[10px] uppercase text-muted-foreground">Lote</dt>
                <dd><button className="font-mono font-medium text-primary hover:underline" onClick={() => onSelectLot && onSelectLot(pos.lot.id)}>{pos.lot.code}</button></dd>
              </div>
              <div className="rounded-lg bg-muted/40 p-2">
                <dt className="text-[10px] uppercase text-muted-foreground">Estado</dt>
                <dd className="mt-0.5"><StateBadge state={pos.state} /></dd>
              </div>
              <div className="rounded-lg bg-muted/40 p-2">
                <dt className="text-[10px] uppercase text-muted-foreground">Sistema</dt>
                <dd className="font-mono font-medium text-foreground" data-testid="inv-movil-sistema">{cantidad(pos.on_hand, pos.sku.unit)}</dd>
              </div>
              <div className="rounded-lg bg-muted/40 p-2">
                <dt className="text-[10px] uppercase text-muted-foreground">{pos.value !== undefined && !ciego ? 'Valor' : 'Vence'}</dt>
                <dd className="font-mono font-medium text-foreground">{pos.value !== undefined && !ciego ? fmtMoney(pos.value) : fmtCaducidad(pos.lot.expires_at)}</dd>
              </div>
            </dl>
            {permisos.ajustar ? (
              <div className="mt-3 grid gap-2 border-t pt-3">
                <label className="text-[11px] font-medium text-foreground">Conteo físico ({pos.sku.unit})</label>
                {ciego && <p className="text-[11px] text-muted-foreground" data-testid="inv-movil-ciego">Conteo ciego: la existencia del sistema se muestra al enviar.</p>}
                <div className="flex gap-2">
                  <Input value={contado} onChange={(e) => setContado(e.target.value)} inputMode="decimal" className="h-10 font-mono sm:h-9" placeholder="Cantidad contada" data-testid="inv-movil-contado" />
                  <Button size="sm" className="h-10 gap-1.5 sm:h-9" disabled={!isQty(contado, { positive: false }) || busy} onClick={confirmar} data-testid="inv-movil-confirmar">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Confirmar
                  </Button>
                </div>
                <Input value={nota} onChange={(e) => setNota(e.target.value)} className="h-10 sm:h-8" placeholder="Nota (opcional)" />
                {diff !== null && diff !== 0 && (
                  <p className="flex items-center gap-1 text-[11px] text-amber-700">
                    <AlertTriangle className="h-3 w-3" /> Diferencia aproximada {diff > 0 ? '+' : ''}{fmtQty(String(Math.round(diff * 10000) / 10000))} {pos.sku.unit}: el servidor la calcula con el saldo al registrar.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-3 border-t pt-3 text-[11px] text-muted-foreground">Perfil de solo lectura: el conteo físico requiere permiso de ajuste de inventario.</p>
            )}
          </div>
        )}

        {(historial.data?.items?.length ?? 0) > 0 && (
          <div className="mx-auto mt-5 max-w-md">
            <div className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-muted-foreground" />
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Mis conteos móviles</h4>
            </div>
            <ul className="mt-2 divide-y rounded-xl border">
              {historial.data.items.slice(0, 15).map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2 p-2.5" data-testid="inv-movil-historial">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-foreground">{h.folio} · {h.first_line?.lot_code}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{h.first_line?.sku_code} · {h.warehouse_code} · {fmtDateTime(h.created_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[11px] tabular-nums text-foreground">{fmtQty(h.first_line?.expected)} → {fmtQty(h.first_line?.counted)}</div>
                    <div className={cn('text-[10px] font-semibold', h.differences === 0 ? 'text-emerald-700' : 'text-amber-700')}>
                      {h.differences === 0 ? 'Conciliado' : COUNT_STATUS[h.status]?.label}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-6 text-center text-[11px] text-muted-foreground">Los conteos móviles se guardan en el servidor y aparecen también en «Conteos cíclicos».</p>
      </div>
    </div>
  );
};

export default MovilAlmacen;
