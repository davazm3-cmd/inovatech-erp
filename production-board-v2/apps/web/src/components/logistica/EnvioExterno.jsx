import { useState } from 'react';
import { ExternalLink, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const METODOS = { ruta: 'Ruta propia', paqueteria: 'Paquetería', recoge_cliente: 'Recoge la clínica' };

// Método de entrega de un envío abierto (paquetería o recogida) con guía y confirmación de entrega. El servidor valida todo:
// bultos sellados, paquetería de la configuración, guía obligatoria y evidencia si la configuración la exige.
const EnvioExterno = ({ s, paqueterias, operar, busy, listo, ejecutar }) => {
  const [carrier, setCarrier] = useState(s.carrier_code ?? '');
  const [guia, setGuia] = useState('');
  const [recibe, setRecibe] = useState('');
  // «Paquetería» se elige primero en pantalla; el servidor exige la paquetería junto con el método, así que el cambio se envía al elegirla.
  const [local, setLocal] = useState(null);
  const metodo = local ?? s.delivery_method ?? 'ruta';
  const salio = Boolean(s.handed_over_at);
  const code = s.code;
  const fijarMetodo = (delivery_method, carrier_code) => ejecutar(`/logistica/envios/${s.shipment_id}/metodo`,
    { expected_revision: s.revision, delivery_method, ...(carrier_code ? { carrier_code } : {}) }, { success: `${code}: ${METODOS[delivery_method]}` });
  const entregar = () => ejecutar(`/logistica/envios/${s.shipment_id}/entrega-externa`, { expected_revision: s.revision, recibe: recibe.trim() },
    { success: `${code} entregado` });
  const bloqueado = !operar || busy || Boolean(s.route_id) || salio;
  return (
    <div className="mt-2.5 space-y-2 border-t pt-2.5" data-testid={`externo-${code}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-[10px] text-muted-foreground">Entrega:</span>
        <Select value={metodo} disabled={bloqueado} onValueChange={(v) => { if (v === 'paqueteria') { setCarrier(''); setLocal(v); } else { setLocal(null); fijarMetodo(v); } }}>
          <SelectTrigger aria-label={`Método de entrega de ${code}`} className="h-9 min-w-0 flex-1 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`metodo-${code}`}><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(METODOS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {s.route_id && <p className="text-[10px] text-muted-foreground">Con ruta asignada: quítala para elegir otro método.</p>}
      {metodo === 'paqueteria' && (
        <div className="space-y-2">
          {paqueterias.length === 0 ? (
            <p className="text-[11px] text-amber-700" data-testid={`sin-paqueterias-${code}`}>Configura las paqueterías en Configuración → Logística.</p>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-[10px] text-muted-foreground">Paquetería:</span>
              <Select value={s.carrier_code ?? carrier} disabled={bloqueado}
                onValueChange={(v) => { setCarrier(v); setLocal(null); fijarMetodo('paqueteria', v); }}>
                <SelectTrigger aria-label={`Paquetería de ${code}`} className="h-9 min-w-0 flex-1 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`paqueteria-${code}`}><SelectValue placeholder="Elegir paquetería" /></SelectTrigger>
                <SelectContent>{paqueterias.map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {s.carrier_code && !salio && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input value={guia} onChange={(e) => setGuia(e.target.value)} placeholder="Número de guía" maxLength={80} aria-label={`Guía de ${code}`}
                className="h-9 min-w-0 flex-1 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`guia-${code}`} />
              <Button size="sm" className="h-9 gap-1 text-[12px] sm:h-7 sm:text-[11px]" disabled={!operar || busy || !listo || !guia.trim()} data-testid={`salida-${code}`}
                onClick={() => ejecutar(`/logistica/envios/${s.shipment_id}/salida-paqueteria`, { expected_revision: s.revision, tracking_number: guia.trim() },
                  { success: `${code} entregado a ${s.carrier_name}` })}>
                <Truck className="h-3 w-3" /> Entregar a paquetería
              </Button>
            </div>
          )}
          {salio && (
            <p className="text-[11px] text-foreground" data-testid={`guia-registrada-${code}`}>
              Guía <span className="font-mono">{s.tracking_number}</span> · {s.carrier_name}
              {s.tracking_url && (
                <> · <a href={s.tracking_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-primary underline" data-testid={`rastreo-${code}`}>
                  Rastrear <ExternalLink className="h-3 w-3" /></a></>
              )}
            </p>
          )}
        </div>
      )}
      {(metodo === 'recoge_cliente' || (metodo === 'paqueteria' && salio)) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Input value={recibe} onChange={(e) => setRecibe(e.target.value)} placeholder="Quién recibe" maxLength={160} aria-label={`Quién recibe ${code}`}
            className="h-9 min-w-0 flex-1 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`recibe-${code}`} />
          <Button size="sm" className="h-9 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`entrega-externa-${code}`}
            disabled={!operar || busy || !recibe.trim() || (metodo === 'recoge_cliente' && !listo)} onClick={entregar}>
            {metodo === 'recoge_cliente' ? 'Entregar a quien recoge' : 'Confirmar entrega'}
          </Button>
        </div>
      )}
    </div>
  );
};

export default EnvioExterno;
