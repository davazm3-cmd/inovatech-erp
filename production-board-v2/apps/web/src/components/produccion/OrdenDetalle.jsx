import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect, useState } from 'react';
import {
  ClipboardList,
  Activity as ActivityIcon,
  Lock,
  FileCheck2,
  ArrowLeft,
  Boxes,
  RefreshCw,
  MessageCircle,
} from 'lucide-react';
import {useConsultaLista} from '@/lib/useConsultaLista';
import {Input} from '@/components/ui/input';
import Paginacion from './Paginacion';
import {ordenDesdeApi} from '@/lib/operacion';
import { Button } from '@/components/ui/button';
import { FichaRegistro } from '@/components/ui/ficha-registro';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { PRIORITIES } from '@/lib/orderConfig';
import { LoadingState, ErrorState, EmptyState } from './StateViews';
import Resumen from './orden/Resumen';
import Actividad from './orden/Actividad';
import NotasInternas from './orden/NotasInternas';
import Archivos from './orden/Archivos';
import ChatOrden from './orden/ChatOrden';
import MaterialesPartida from './MaterialesPartida';

const TABS = [
  { id: 'resumen', label: 'Resumen', icon: ClipboardList },
  { id: 'materiales', label: 'Materiales', icon: Boxes },
  { id: 'actividad', label: 'Actividad', icon: ActivityIcon },
  { id: 'notas', label: 'Notas internas', icon: Lock, lock: true },
  { id: 'archivos', label: 'Archivos', icon: FileCheck2 },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
];

// Detalle de orden (Producción → Detalle de orden y Órdenes → detalle completo). Todo se lee del servidor; las
// acciones (revisar, incorporar, cambiar datos, entregar, notas, archivos) son comandos autorizados en el servidor.
// `pagina` (Órdenes, Fase 3 de paneles): la misma orden como página completa con `FichaRegistro` (`volver` = «← Órdenes de trabajo»,
// `acciones` = botones del encabezado); sin él, es el detalle de siempre (Producción lo abre en una hoja).
const OrdenDetalle = ({ orderId: fijo, orders: ordenesDadas, onBack, canSeeCosts, onOpenInventarios, onChanged, onEntregar, pagina: enPagina = false, volver, acciones }) => {
  const [busqueda,setBusqueda] = useState('');
  const pagina = useConsultaLista(!fijo ? '/tablero/ordenes' : null,{q:busqueda});
  // Con una orden fija («Detalle completo» de Órdenes) no se consulta otra lista: la orden se resuelve en la lista que ya tiene la página.
  const orders = fijo ? (ordenesDadas ?? []) : (pagina.data?.items ?? []).map(o => ordenDesdeApi(o,pagina.data.today));
  const [ordenId, setOrdenId] = useState(fijo || null);
  useEffect(() => {if (!ordenId && pagina.data?.items?.[0]) setOrdenId(pagina.data.items[0].order_id);}, [ordenId,pagina.data]);
  useEffect(() => { if (fijo) setOrdenId(fijo); }, [fijo]);
  const [tab, setTab] = useState('resumen');
  const detalle = useApiQuery(ordenId ? `/tablero/ordenes/${ordenId}` : null);
  const orden = orders.find((o) => o.id === ordenId) || null;
  const d = detalle.data;
  const recargar = () => { detalle.reload(); onChanged?.(); };
  // Mensajes del dentista o la clínica sin leer por esta persona (la consulta no los marca como leídos).
  const chat = useApiQuery(d?.order_id ? `/captura/mensajes/no-leidos?order_ids=${d.order_id}` : null);

  if (!ordenId && !pagina.loading && !pagina.data?.total) return <EmptyState title="Sin órdenes" description="Cuando haya órdenes registradas podrás consultar su detalle aquí." />;
  const pr = PRIORITIES[d?.priority || orden?.priority] || PRIORITIES.normal;
  const counts = { notas: d?.counts?.notes, archivos: d?.counts?.files, chat: chat.data?.items?.[0]?.unread_count };

  const cuerpo = (
      <div className="flex min-h-0 flex-1 flex-col">
        {detalle.loading && !d ? (
          <LoadingState label="Cargando orden…" />
        ) : detalle.error ? (
          <ErrorState description={describeError(detalle.error)} onRetry={detalle.reload} />
        ) : d && (
          <>
            {tab === 'resumen' && <Resumen detalle={d} orden={orden} onGoTab={setTab} onChanged={recargar} onEntregar={onEntregar} />}
            {tab === 'materiales' && <MaterialesPartida detalle={d} canSeeCosts={canSeeCosts} onOpenLote={onOpenInventarios} />}
            {tab === 'actividad' && <Actividad ordenId={d.order_id} />}
            {tab === 'notas' && <NotasInternas ordenId={d.order_id} cerrada={Boolean(d.cancelled_at || d.delivered_at)} onChanged={recargar} />}
            {tab === 'chat' && <ChatOrden key={d.order_id} detalle={d} />}
            {tab === 'archivos' && <Archivos ordenId={d.order_id} cerrada={Boolean(d.cancelled_at || d.delivered_at)} economia={d.economy?.visible} onChanged={recargar} />}
          </>
        )}
      </div>
  );

  if (enPagina) {
    const nombre = (d?.works || []).map((w) => w.name).join(' + ') || orden?.work;
    const paciente = d?.patient_reference || orden?.patient;
    return (
      <FichaRegistro
        testId="orden-pagina"
        volver={volver}
        codigo={d?.folio || orden?.code || '…'}
        insignias={<span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', pr.chip)}>{pr.label}</span>}
        titulo={[nombre, paciente].filter(Boolean).join(' · ') || 'Orden de trabajo'}
        subtitulo={SEDES_ACTIVAS && d?.site_name ? d.site_name : undefined}
        acciones={<>
          {acciones}
          <Button variant="ghost" size="sm" className="h-9 w-9 p-0" onClick={recargar} title="Actualizar" aria-label="Actualizar"><RefreshCw className="h-3.5 w-3.5" /></Button>
        </>}
        pestanas={TABS.map((t) => ({ id: t.id, label: <><t.icon className={cn('h-4 w-4', t.lock && 'text-violet-600')} strokeWidth={1.9} aria-hidden="true" />{t.label}{t.lock && <span className="text-xs" aria-hidden="true">🔒</span>}</>, contador: counts[t.id] > 0 ? counts[t.id] : undefined }))}
        pestana={tab}
        onPestana={setTab}
        etiquetaPestanas="Secciones de la orden"
        idBase="orden"
        testIdPestana={(id) => `orden-pestana-${id}`}
        relleno={false}
      >
        {cuerpo}
      </FichaRegistro>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          {onBack && (
            <>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={onBack}>
                <ArrowLeft className="h-4 w-4" /> Volver
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
            </>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-bold text-foreground">{d?.folio || orden?.code || '…'}</span>
              <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', pr.chip)}>{pr.label}</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {(d?.works || []).map((w) => w.name).join(' + ') || orden?.work} · {d?.patient_reference || orden?.patient}{SEDES_ACTIVAS && d?.site_name ? ` · ${d.site_name}` : ''}
            </p>
          </div>
        </div>
        <div className={cn('flex items-center gap-2', fijo && 'pr-8')}>
          {!fijo && (
            <div className="space-y-2"><Input aria-label="Buscar orden para detalle" value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Buscar orden o paciente…" /><Select value={ordenId} onValueChange={(v) => { setOrdenId(v); setTab('resumen'); }}>
              <SelectTrigger className="h-8 w-[180px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-80">
                {orders.map((o) => <SelectItem key={o.id} value={o.id}>{o.code} · {o.patient}</SelectItem>)}
              </SelectContent>
            </Select><Paginacion pagina={pagina} /></div>
          )}
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={recargar} title="Actualizar" aria-label="Actualizar"><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
      </div>

      <div className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-card px-3 sm:px-5">
        {TABS.map((t) => {
          const active = t.id === tab;
          const count = counts[t.id];
          return (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={cn('relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors', active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
              <t.icon className={cn('h-4 w-4', t.lock && 'text-violet-600')} strokeWidth={1.9} />
              {t.label}
              {t.lock && <span className="text-xs" aria-hidden>🔒</span>}
              {typeof count === 'number' && count > 0 && (
                <span className={cn('rounded-full px-1.5 py-0.5 text-xs font-semibold', active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{count}</span>
              )}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </div>

      {cuerpo}
    </div>
  );
};

export default OrdenDetalle;
