import { useState } from 'react';
import { toast } from 'sonner';
import { BellRing } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { Aviso, CompactTable, Consulta, NativeSelect, mensajeError } from './shared';
import { AVISOS, AVISOS_SIN_EMISOR, AVISOS_DESTINATARIO_FIJO, AVISOS_NOTA, etiquetaPermiso } from './estructura';

// Reglas de aviso (notification_rules). El tipo de aviso lo define el código de cada módulo; aquí se ajustan el canal y
// la audiencia (un permiso). Cada cambio se guarda al momento con su revisión esperada y queda en auditoría.
// AUD-47 (David, 2026-10-07): la instalación crea una regla por cada tipo de aviso que emite el código, con el comportamiento de
// hoy. Un aviso dirigido a una persona, o el que emite la base de datos, no cambia de destinatario: se muestra quién lo recibe en
// lugar del selector (la regla sí lo enciende o lo apaga). AUD-64: cada actualización crea las reglas que falten (un tipo nuevo
// aparece aquí con el comportamiento de fábrica) sin tocar las ajustadas. AUD-61: «Compra por aprobar» y «OC aprobada» son dos
// filas, cada una con su destinatario y sus canales, sin la nota de las dos audiencias.
export function EventosNotifView() {
  const { enviarComando } = useCommand();
  const query = useApiQuery('/configuracion/avisos/reglas');
  const [ocupado, setOcupado] = useState(null);
  const guardar = async (regla, cambio) => {
    setOcupado(regla.kind);
    try {
      await enviarComando(`/configuracion/avisos/reglas/${regla.kind}`, {
        expected_revision: regla.revision, panel: regla.panel, email: regla.email, audience_permission: regla.audience_permission, ...cambio,
      });
      toast.success('Regla de aviso actualizada', { description: AVISOS[regla.kind] ?? regla.kind });
    } catch (e) {
      toast.error('No se actualizó la regla', { description: e.status === 409 ? `${mensajeError(e)}. Se recargó la regla vigente.` : mensajeError(e) });
    } finally {
      setOcupado(null);
      query.reload();
    }
  };
  return (
    <Consulta query={query} label="Cargando reglas de aviso…">
      {(data) => (
        <div className="pb-3">
          <p className="px-1 pb-2 pt-2 text-[11px] text-muted-foreground">Activa o desactiva cada evento por canal y elige quién lo recibe (permiso de audiencia).</p>
          <Aviso tono="ambar" className="mb-2">Este entorno no envía correo: el canal «Correo» solo guarda la preferencia. Los avisos del panel se registran según su regla.</Aviso>
          <CompactTable
            rowKey={(r) => r.kind}
            rows={data.items}
            emptyText="No hay reglas de aviso registradas."
            columns={[
              { key: 'evento', label: 'Evento', render: (r) => (
                <span className="block">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <BellRing className="h-3.5 w-3.5 text-primary" /> {AVISOS[r.kind] ?? r.kind}
                    <span className="font-mono text-[10px] font-normal text-muted-foreground">{r.kind}</span>
                  </span>
                  {AVISOS_SIN_EMISOR[r.kind] && (
                    <span className="mt-0.5 block text-[10px] text-amber-700" data-sin-emisor={r.kind}>{AVISOS_SIN_EMISOR[r.kind]}</span>
                  )}
                  {AVISOS_NOTA[r.kind] && (
                    <span className="mt-0.5 block text-[10px] text-muted-foreground" data-nota-aviso={r.kind}>{AVISOS_NOTA[r.kind]}</span>
                  )}
                </span>
              ) },
              { key: 'destinatario', label: 'Destinatario', render: (r) => (AVISOS_DESTINATARIO_FIJO[r.kind] ? (
                <span className="block w-56 text-[11px] text-muted-foreground" data-destinatario-fijo={r.kind}>{AVISOS_DESTINATARIO_FIJO[r.kind]}</span>
              ) : (
                <NativeSelect value={r.audience_permission ?? ''} disabled={!data.puede_gestionar || ocupado === r.kind} aria-label={`Destinatario de ${AVISOS[r.kind] ?? r.kind}`}
                  onChange={(e) => guardar(r, { audience_permission: e.target.value || null })} className="w-56">
                  <option value="">Predeterminado del módulo</option>
                  {data.audiencias.map((p) => <option key={p} value={p}>{etiquetaPermiso(p)}</option>)}
                </NativeSelect>
              )) },
              { key: 'panel', label: 'Panel', className: 'w-20 text-center', render: (r) => (
                <div className="flex justify-center">
                  <Switch checked={r.panel} disabled={!data.puede_gestionar || ocupado === r.kind} onCheckedChange={(v) => guardar(r, { panel: v })} aria-label={`Panel: ${AVISOS[r.kind] ?? r.kind}`} />
                </div>
              ) },
              { key: 'correo', label: 'Correo', className: 'w-20 text-center', render: (r) => (
                <div className="flex justify-center">
                  <Switch checked={r.email} disabled={!data.puede_gestionar || ocupado === r.kind} onCheckedChange={(v) => guardar(r, { email: v })} aria-label={`Correo: ${AVISOS[r.kind] ?? r.kind}`} />
                </div>
              ) },
            ]}
          />
          {!data.puede_gestionar && <p className="mt-2 px-1 text-[10px] text-muted-foreground">Solo lectura: modificar reglas requiere gestionar la configuración.</p>}
        </div>
      )}
    </Consulta>
  );
}
