import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

// Contextos de captura del usuario (ACC-01: capturan el dentista o Recepción autorizados, en el contexto del cliente).
// Deciden qué acciones de captura ofrece el tablero:
// - «Nueva orden»: algún contexto con alta;
// - «Duplicar» y «Corregir y reenviar»: alta y lectura en el contexto del cliente de la orden.
// Un permiso de laboratorio como `ordenes.crear` no basta sin contexto. Solo presentación: el servidor vuelve a autorizar
// cada alta y cada corrección con el contexto elegido. Se consulta una vez por usuario y sesión.
const cache = new Map();

export function useContextosCaptura() {
  const { session } = useSession();
  const uid = session?.user_id ?? null;
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!uid) { setItems(null); return undefined; }
    let activo = true;
    if (!cache.has(uid)) cache.set(uid, api('/order-contexts').then((r) => r.items ?? []).catch((e) => { cache.delete(uid); throw e; }));
    cache.get(uid).then((x) => { if (activo) setItems(x); }, () => { if (activo) setItems([]); });
    return () => { activo = false; };
  }, [uid]);
  const conAlta = (items ?? []).filter((c) => c.can_capture === true);
  return {
    cargado: items !== null,
    puedeCapturar: conAlta.length > 0,
    puedeCapturarPara: (customerId) => Boolean(customerId) && conAlta.some((c) =>
      c.permissions.includes('orders.read') && (c.customer?.id === customerId || c.kind === 'lab_staff' && c.capture_all_customers === true)),
    // El contexto con alta y lectura con el que se corrige una orden de Captura del cliente, o null.
    contextoAlta: (customerId) => conAlta.find((c) => Boolean(customerId) && c.permissions.includes('orders.read')
      && (c.customer?.id === customerId || c.kind === 'lab_staff' && c.capture_all_customers === true))?.context_id ?? null,
    // Revisión de una orden de Captura: la acepta o devuelve el laboratorio en un contexto de personal (lab_staff) con lectura
    // del cliente de la orden. Devuelve el id de ese contexto o null.
    contextoRevision: (customerId) => (items ?? []).find((c) => c.kind === 'lab_staff' && c.permissions.includes('orders.read')
      && (c.customer?.id === customerId || c.capture_all_customers === true))?.context_id ?? null,
    // Anticipo de la orden (C2): un contexto interno propio con la facultad de pago manual, del cliente de la orden o sin cliente.
    contextoPago: (customerId) => (items ?? []).find((c) => ['lab_admin', 'lab_staff', 'technician'].includes(c.kind)
      && c.permissions.includes('payments.manual.record') && (!c.customer?.id || c.customer.id === customerId))?.context_id ?? null,
  };
}
