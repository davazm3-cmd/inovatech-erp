import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Copy, KeyRound, Lock, Plus, Search, Send, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import {
  Aviso, Campo, CompactTable, Confirmar, Consulta, ErrorState, EstadoPill, Fichas, LoadingState, NativeSelect, RestrictedState, RowMenu,
  avisarCambio, fechaHora, mensajeError, relativo, usePaginado, useRecargaAlCambiar,
} from './shared';
import { etiquetaPermiso, moduloPermiso } from './estructura';
import { origenDosLados, personasConDosLados, textoOrigen } from './conteosDosLados';
import PortalUsuarios from './PortalUsuarios';

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}$/;

// AUD-111 (David, 2026-10-08; H-42): aviso, sin bloquear, de quien reúne «Política de conteos» y «Ajustar inventario».
const DOS_LADOS = 'puede cambiar la política de los conteos y también contar, aprobar y ajustar el inventario. No se bloquea: el laboratorio decide si separa estos permisos.';

// ── Roles de un usuario ─────────────────────────────────────────────────────────────────────────────────────────────
function RolesUsuarioDialog({ usuario, roles, directos = [], onClose, onDone }) {
  const { enviarComando } = useCommand();
  const actuales = useMemo(() => new Set(usuario.roles.map((r) => r.id)), [usuario]);
  const [marcados, setMarcados] = useState(() => new Set(actuales));
  const [ocupado, setOcupado] = useState(false);
  const cambios = roles.filter((r) => marcados.has(r.id) !== actuales.has(r.id));
  // AUD-111: con los roles marcados (y lo concedido directo), ¿reuniría los dos lados de los conteos? Solo avisa.
  const dosLados = origenDosLados([...marcados], roles, directos.find((d) => d.user_id === usuario.id)?.permisos ?? []);
  const aplicar = async () => {
    setOcupado(true);
    const fallos = [];
    for (const r of cambios) {
      try { await enviarComando(`/configuracion/usuarios/${usuario.id}/roles`, { role_id: r.id, miembro: marcados.has(r.id) }); }
      catch (error) { fallos.push(`${r.label}: ${mensajeError(error)}`); }
    }
    setOcupado(false);
    if (fallos.length) toast.error('Algunos cambios de rol no se aplicaron', { description: fallos.join(' · ') });
    if (fallos.length < cambios.length) { toast.success('Roles actualizados', { description: `${usuario.display_name}: los permisos cambian en su siguiente solicitud.` }); avisarCambio(); }
    onDone();
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Roles de {usuario.display_name}</DialogTitle>
          <DialogDescription className="text-xs">Cada cambio se registra en auditoría y la sesión de la persona vuelve a leer sus permisos.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 space-y-1.5 overflow-y-auto">
          {roles.map((r) => {
            const bloqueado = !r.asignable && !actuales.has(r.id);
            return (
              <li key={r.id}>
                <label className={cn('flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs', bloqueado && 'opacity-60')} title={bloqueado ? 'Incluye permisos que solo concede el propietario' : undefined}>
                  <Checkbox checked={marcados.has(r.id)} disabled={bloqueado || ocupado} aria-label={r.label}
                    onCheckedChange={(v) => setMarcados((prev) => { const n = new Set(prev); if (v) n.add(r.id); else n.delete(r.id); return n; })} />
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground">{r.label}{bloqueado && <Lock className="ml-1 inline h-3 w-3 text-amber-700" />}</span>
                    <span className="block text-[11px] text-muted-foreground">{r.permisos.length} permisos · {r.miembros.length} miembros</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {dosLados && (
          <div data-testid="aviso-conteos-dos-lados-dialogo">
            <Aviso tono="ambar" icon={AlertTriangle}>
              Con estos roles, {usuario.display_name} reúne «Política de conteos» y «Ajustar inventario» ({textoOrigen(dosLados)}): {DOS_LADOS}
            </Aviso>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={aplicar} disabled={ocupado || !cambios.length}>{ocupado ? 'Aplicando…' : `Aplicar ${cambios.length || ''} cambio${cambios.length === 1 ? '' : 's'}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Enlace de invitación (AUD-18): se muestra una sola vez ────────────────────────────────────────────────────────────
// El servidor guarda solo la huella del código: si se cierra este recuadro sin copiarlo, se genera otro desde la lista.
function EnlaceInvitacion({ resultado, persona }) {
  const [copiado, setCopiado] = useState(false);
  if (!resultado?.enlace) {
    return (
      <Aviso tono="ambar" role="alert">
        La invitación quedó registrada, pero el enlace no se pudo mostrar (la respuesta se repitió o se perdió). Genera un enlace nuevo
        desde la lista de invitaciones: el anterior no se puede recuperar.
      </Aviso>
    );
  }
  const copiar = async () => {
    try { await navigator.clipboard.writeText(resultado.enlace); setCopiado(true); toast.success('Enlace copiado'); }
    catch { toast.error('No se pudo copiar: selecciona el enlace y cópialo a mano.'); }
  };
  return (
    <div className="space-y-2" data-testid="enlace-invitacion">
      <Aviso tono="ambar" icon={KeyRound}>
        <strong>Se muestra una sola vez.</strong> Copia este enlace y entrégalo a {persona} por un medio confiable (en persona o por un
        mensaje directo). Sirve una sola vez y vence el {fechaHora(resultado.vence_en)}. Al abrirlo, la persona entra con su cuenta del
        proveedor de identidad y queda dada de alta con los roles de la invitación.
      </Aviso>
      <Campo label="Enlace de invitación" htmlFor="inv-enlace">
        <div className="flex gap-2">
          <Input id="inv-enlace" readOnly value={resultado.enlace} onFocus={(e) => e.target.select()} className="h-8 font-mono text-[11px]" />
          <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={copiar}>
            <Copy className="h-3.5 w-3.5" />{copiado ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
      </Campo>
      <p className="text-[11px] text-muted-foreground">
        Si la persona no puede abrir el enlace, puede escribir este código en la página «Aceptar la invitación» (/auth/invitacion):
        <span className="ml-1 select-all break-all font-mono text-foreground">{resultado.codigo}</span>
      </p>
    </div>
  );
}

// ── Invitar usuario ─────────────────────────────────────────────────────────────────────────────────────────────────
function InvitarDialog({ roles, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const [form, setForm] = useState({ email: '', display_name: '', role_ids: [], recepcion_global: false });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const errores = {
    email: form.email && !EMAIL.test(form.email.trim()) ? 'Escribe un correo válido (nombre@dominio).' : null,
    display_name: form.display_name.trim().length > 160 ? 'Máximo 160 caracteres.' : null,
  };
  const valido = EMAIL.test(form.email.trim()) && form.display_name.trim() && !Object.values(errores).some(Boolean);
  const enviar = async () => {
    setOcupado(true); setError('');
    try {
      const r = await enviarComando('/configuracion/invitaciones', { email: form.email.trim(), display_name: form.display_name.trim(), role_ids: form.role_ids, recepcion_global: form.recepcion_global });
      toast.success('Invitación registrada', { description: `${form.email.trim()} · copia el enlace y entrégalo a la persona` });
      avisarCambio();
      setResultado(r ?? {});
      onDone();
    } catch (e) { setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{resultado ? 'Invitación registrada' : 'Invitar usuario'}</DialogTitle>
          <DialogDescription className="text-xs">{resultado ? form.email.trim() : 'Da de alta a una persona del laboratorio con su cuenta del proveedor de identidad.'}</DialogDescription>
        </DialogHeader>
        {resultado ? <EnlaceInvitacion resultado={resultado} persona={form.display_name.trim()} /> : (
          <>
            <Aviso tono="ambar">
              Este sistema no envía correos. Al registrar la invitación se genera un enlace de un solo uso que vence en 72 horas y se muestra
              una sola vez: cópialo y entrégalo a la persona. Ella lo abre, entra con su cuenta del proveedor de identidad y queda dada de alta
              con los roles que elijas aquí; el alta queda en la auditoría.
            </Aviso>
            {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo label="Correo" htmlFor="inv-email" error={errores.email}>
                <Input id="inv-email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} maxLength={255} className="h-8 text-xs" placeholder="persona@example.invalid" />
              </Campo>
              <Campo label="Nombre" htmlFor="inv-nombre" error={errores.display_name}>
                <Input id="inv-nombre" value={form.display_name} onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))} maxLength={160} className="h-8 text-xs" />
              </Campo>
            </div>
            <Campo label="Roles" hint="Se asignan al aceptar la invitación. Los roles con permisos que solo concede el propietario no se pueden proponer.">
              <Fichas ariaLabel="Roles propuestos" valor={form.role_ids} onChange={(v) => setForm((f) => ({ ...f, role_ids: v }))}
                opciones={roles.map((r) => ({ value: r.id, label: r.label, disabled: !r.asignable, title: r.asignable ? undefined : 'Incluye permisos que solo concede el propietario' }))} />
            </Campo>
            <label className="flex items-start gap-2 text-xs">
              <Checkbox id="inv-recepcion-global" checked={form.recepcion_global} disabled={ocupado}
                onCheckedChange={(v) => setForm((f) => ({ ...f, recepcion_global: v === true }))} className="mt-0.5" />
              <span><span className="font-medium">Recepción global</span>
                <span className="block text-muted-foreground">Puede capturar órdenes del laboratorio para cualquier cliente (Captura de orden). Se asigna al aceptar la invitación y se retira en «Retirar recepción global…».</span></span>
            </label>
          </>
        )}
        <DialogFooter className="gap-2">
          {resultado ? <Button size="sm" onClick={onClose}>Listo</Button> : (
            <>
              <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
              <Button size="sm" className="gap-1.5" onClick={enviar} disabled={ocupado || !valido}><Send className="h-3.5 w-3.5" />{ocupado ? 'Registrando…' : 'Registrar invitación'}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Enlace nuevo para una invitación pendiente: el anterior deja de servir.
function NuevoEnlaceDialog({ invitacion, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState(null);
  const generar = async () => {
    setOcupado(true);
    try {
      const r = await enviarComando(`/configuracion/invitaciones/${invitacion.id}/codigo`, {});
      setResultado(r ?? {});
      toast.success('Enlace nuevo generado', { description: invitacion.email });
      onDone();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Enlace nuevo de invitación</DialogTitle>
          <DialogDescription className="text-xs">{invitacion.display_name} · {invitacion.email}</DialogDescription>
        </DialogHeader>
        {resultado ? <EnlaceInvitacion resultado={resultado} persona={invitacion.display_name} /> : (
          <p className="text-xs text-foreground/80">
            Se genera un enlace nuevo de un solo uso (vence en 72 horas) y el anterior deja de servir. Úsalo si el enlace venció, se perdió o se
            entregó a quien no era.
          </p>
        )}
        <DialogFooter className="gap-2">
          {resultado ? <Button size="sm" onClick={onClose}>Listo</Button> : (
            <>
              <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
              <Button size="sm" className="gap-1.5" onClick={generar} disabled={ocupado}><KeyRound className="h-3.5 w-3.5" />{ocupado ? 'Generando…' : 'Generar enlace nuevo'}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function estadoCodigo(r) {
  if (r.status === 'vinculada') return <span className="text-[11px] text-muted-foreground">{r.linked_user ? `Cuenta de ${r.linked_user}` : 'Vinculada'}{r.linked_at ? ` · ${fechaHora(r.linked_at)}` : ''}</span>;
  if (r.status !== 'pendiente') return <span className="text-[11px] text-muted-foreground">—</span>;
  if (!r.code_expires_at) return <span className="text-[11px] text-amber-700">Sin enlace: genera uno</span>;
  if (!r.codigo_vigente) return <span className="text-[11px] text-amber-700">Enlace vencido · {fechaHora(r.code_expires_at)}</span>;
  return <span className="text-[11px] text-muted-foreground">Vence {fechaHora(r.code_expires_at)}</span>;
}

function Invitaciones({ puedeGestionar, version }) {
  const { enviarComando } = useCommand();
  const [estado, setEstado] = useState('pendiente');
  const query = useApiQuery(`/configuracion/invitaciones?estado=${estado}`);
  const [cancelar, setCancelar] = useState(null);
  const [enlace, setEnlace] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (version) query.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmar = async () => {
    setOcupado(true);
    try {
      await enviarComando(`/configuracion/invitaciones/${cancelar.id}/cancelacion`, {});
      toast.success('Invitación cancelada', { description: cancelar.email });
      avisarCambio();
      setCancelar(null);
      query.reload();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <div className="mt-4 rounded-lg border bg-background p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-foreground">Invitaciones</p>
        <NativeSelect value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado de las invitaciones" className="w-40">
          <option value="pendiente">Pendientes</option>
          <option value="todas">Todas</option>
          <option value="cancelada">Canceladas</option>
          <option value="vinculada">Vinculadas</option>
        </NativeSelect>
      </div>
      <Consulta query={query} label="Cargando invitaciones…">
        {(data) => (
          <CompactTable
            emptyText={estado === 'pendiente' ? 'No hay invitaciones pendientes.' : 'Sin invitaciones.'}
            rows={data.items}
            columns={[
              { key: 'email', label: 'Persona', render: (r) => (<div><p className="font-medium text-foreground">{r.display_name}</p><p className="text-[11px] text-muted-foreground">{r.email}</p></div>) },
              { key: 'roles', label: 'Roles propuestos', render: (r) => <span className="text-foreground/80">{[...r.roles.map((x) => x.label), ...(r.recepcion_global ? ['Recepción global'] : [])].join(', ') || '—'}</span> },
              { key: 'status', label: 'Estado', render: (r) => <EstadoPill estado={r.status} /> },
              { key: 'codigo', label: 'Enlace', render: estadoCodigo },
              { key: 'invited_by', label: 'Registrada', render: (r) => <span className="text-[11px] text-muted-foreground">{fechaHora(r.created_at)} · {r.invited_by}</span> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => r.status === 'pendiente' && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" disabled={!puedeGestionar}
                    title={puedeGestionar ? 'El enlace anterior deja de servir' : 'Requiere administrar accesos'} onClick={() => setEnlace(r)}>Enlace nuevo</Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-red-700 hover:bg-red-50" disabled={!puedeGestionar}
                    title={puedeGestionar ? undefined : 'Requiere administrar accesos'} onClick={() => setCancelar(r)}>Cancelar</Button>
                </div>
              ) },
            ]}
          />
        )}
      </Consulta>
      <Confirmar abierto={Boolean(cancelar)} titulo="Cancelar invitación" accion="Cancelar invitación" destructiva ocupado={ocupado}
        descripcion={<p>La invitación de {cancelar?.email} quedará cancelada y su enlace dejará de servir (no se borra: queda en el historial).</p>}
        onConfirmar={confirmar} onCancelar={() => setCancelar(null)} />
      {enlace && <NuevoEnlaceDialog invitacion={enlace} onClose={() => setEnlace(null)} onDone={() => { avisarCambio(); query.reload(); }} />}
    </div>
  );
}

// ── Usuarios ────────────────────────────────────────────────────────────────────────────────────────────────────────
export function UsuariosView() {
  const { enviarComando } = useCommand();
  const [estado, setEstado] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(busqueda.trim()), 300); return () => clearTimeout(t); }, [busqueda]);
  const lista = usePaginado(`/configuracion/usuarios?estado=${estado}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const roles = useApiQuery('/configuracion/roles');
  const invitaciones = useApiQuery('/configuracion/invitaciones?estado=pendiente');
  useRecargaAlCambiar(() => { roles.reload(); invitaciones.reload(); });
  const [dlgRoles, setDlgRoles] = useState(null);
  const [dlgEstado, setDlgEstado] = useState(null);
  const [dlgRecepcion, setDlgRecepcion] = useState(null);
  const [motivoRecepcion, setMotivoRecepcion] = useState('');
  const [dlgInvitar, setDlgInvitar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [version, setVersion] = useState(0);
  const extra = lista.extra ?? {};
  const puede = Boolean(extra.puede_gestionar);
  const politica = invitaciones.data?.politica;
  const invitar = puede && politica?.invitar_usuarios === true && roles.data;
  const dosLados = useMemo(() => new Map(roles.data ? personasConDosLados(roles.data.items, roles.data.directos).map((p) => [p.user_id, p.origen]) : []), [roles.data]);

  const cambiarEstado = async () => {
    setOcupado(true);
    try {
      const r = await enviarComando(`/configuracion/usuarios/${dlgEstado.id}/estado`, { activo: !dlgEstado.active });
      toast.success(dlgEstado.active ? 'Usuario suspendido' : 'Usuario reactivado', {
        description: dlgEstado.active ? `${dlgEstado.display_name} · sesiones cerradas: ${r.revoked_sessions}` : dlgEstado.display_name,
      });
      setDlgEstado(null);
      avisarCambio();
      lista.recargar();
      roles.reload();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };

  const cambiarRecepcion = async () => {
    if (!dlgRecepcion || !motivoRecepcion.trim()) return;
    setOcupado(true);
    try {
      const active = dlgRecepcion.recepcion_global?.active !== true;
      const result = await enviarComando(`/configuracion/usuarios/${dlgRecepcion.id}/recepcion-global`,
        {active, reason: motivoRecepcion.trim()});
      toast.success(active ? 'Recepción global asignada' : 'Recepción global retirada',
        {description: result.changed ? dlgRecepcion.display_name : 'El estado ya estaba actualizado.'});
      setDlgRecepcion(null); setMotivoRecepcion(''); avisarCambio(); lista.recargar();
    } catch (error) {toast.error(mensajeError(error));} finally {setOcupado(false);}
  };

  if (lista.error && !lista.items.length) {
    return lista.error.status === 403 ? <RestrictedState compact /> : <ErrorState compact description={mensajeError(lista.error)} onRetry={lista.recargar} />;
  }
  return (
    <div className="pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
        <p className="text-[11px] text-muted-foreground">
          {extra.resumen ? `${extra.resumen.total} usuarios · ${extra.resumen.activos} activos · ${extra.resumen.suspendidos} suspendidos` : 'Cargando…'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar nombre o correo" aria-label="Buscar usuarios" className="h-8 w-48 pl-7 text-xs" />
          </div>
          <NativeSelect value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado de los usuarios" className="w-32">
            <option value="todos">Todos</option>
            <option value="activos">Activos</option>
            <option value="suspendidos">Suspendidos</option>
          </NativeSelect>
          <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!invitar} onClick={() => setDlgInvitar(true)}
            title={!puede ? 'Requiere administrar accesos' : politica && !politica.invitar_usuarios ? 'La política de acceso no permite invitaciones' : undefined}>
            <Plus className="h-3.5 w-3.5" /> Invitar usuario
          </Button>
        </div>
      </div>
      {puede && politica && politica.invitar_usuarios !== true && (
        <Aviso tono="ambar" className="mb-2">{politica.configurada ? 'La política de acceso no permite invitaciones (Política de acceso → Permitir invitaciones).' : 'Configura la política de acceso para poder invitar.'}</Aviso>
      )}
      {lista.loading && !lista.items.length ? <LoadingState compact label="Cargando usuarios…" /> : (
        <CompactTable
          emptyText="Ningún usuario coincide con el filtro."
          rows={lista.items}
          columns={[
            { key: 'nombre', label: 'Nombre', render: (r) => (
              <div>
                <p className="font-medium text-foreground">
                  {r.display_name}
                  {r.id === extra.actor_id && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Tú</span>}
                </p>
                <p className="text-[11px] text-muted-foreground">{r.contact_email || 'Sin correo de contacto'}{r.position ? ` · ${r.position}` : ''}</p>
                {!r.identidad_vinculada && <p className="text-[10px] text-amber-700">Sin cuenta de acceso vinculada</p>}
              </div>
            ) },
            { key: 'rol', label: 'Rol', render: (r) => (
              <span className="text-foreground/80">
                {r.roles.length ? r.roles.map((x) => x.label).join(', ') : 'Sin rol'}
                {r.administra_accesos && <span className="ml-1 inline-flex items-center gap-0.5 text-[10px] text-amber-700"><Lock className="h-2.5 w-2.5" /> administra accesos</span>}
                {r.recepcion_global && <span className="block text-[10px] text-muted-foreground">
                  Recepción global: {r.recepcion_global.active ? 'activa' : 'retirada'}
                </span>}
                {dosLados.has(r.id) && (
                  <span className="mt-0.5 flex items-start gap-1 text-[10px] text-amber-700" data-testid="conteos-dos-lados" title={`${textoOrigen(dosLados.get(r.id))}. ${DOS_LADOS}`}>
                    <AlertTriangle className="mt-px h-2.5 w-2.5 shrink-0" /> Reúne política de conteos y ajustar inventario
                  </span>
                )}
              </span>
            ) },
            { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activo' : 'suspendido'} /> },
            { key: 'ultimo', label: 'Último acceso', render: (r) => <span className="whitespace-nowrap text-muted-foreground" title={fechaHora(r.last_seen_at)}>{relativo(r.last_seen_at)}</span> },
            { key: 'acciones', label: '', className: 'w-10', render: (r) => {
              const propio = r.id === extra.actor_id;
              const motivo = !puede ? 'Requiere administrar accesos' : propio ? 'No puedes modificar tu propia cuenta' : null;
              return (
                <RowMenu label={`Acciones de ${r.display_name}`} acciones={[
                  { label: 'Gestionar roles…', disabled: Boolean(motivo) || !roles.data, title: motivo, onSelect: () => setDlgRoles(r) },
                  { label: r.recepcion_global?.active ? 'Retirar recepción global…' : 'Asignar recepción global…',
                    disabled: Boolean(motivo) || (!r.active && !r.recepcion_global?.active),
                    title: motivo || (!r.active && !r.recepcion_global?.active ? 'Reactive primero al usuario' : undefined),
                    onSelect: () => {setMotivoRecepcion('');setDlgRecepcion(r);} },
                  r.active
                    ? { label: 'Suspender acceso', destructive: true, disabled: Boolean(motivo) || r.administra_accesos, title: motivo || (r.administra_accesos ? 'Un administrador de accesos solo lo suspende el propietario' : undefined), onSelect: () => setDlgEstado(r) }
                    : { label: 'Reactivar acceso', disabled: Boolean(motivo), title: motivo, onSelect: () => setDlgEstado(r) },
                ]} />
              );
            } },
          ]}
        />
      )}
      {lista.next && (
        <div className="flex justify-center pt-2">
          <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={lista.loading} onClick={lista.cargarMas}>{lista.loading ? 'Cargando…' : 'Cargar más'}</Button>
        </div>
      )}
      <Invitaciones puedeGestionar={puede} version={version} />
      {puede && <PortalUsuarios />}
      {dlgRoles && roles.data && (
        <RolesUsuarioDialog usuario={dlgRoles} roles={roles.data.items} directos={roles.data.directos ?? []} onClose={() => setDlgRoles(null)}
          onDone={() => { setDlgRoles(null); lista.recargar(); roles.reload(); }} />
      )}
      {dlgInvitar && roles.data && (
        <InvitarDialog roles={roles.data.items} onClose={() => setDlgInvitar(false)} onDone={() => { setVersion((v) => v + 1); invitaciones.reload(); }} />
      )}
      <Dialog open={Boolean(dlgRecepcion)} onOpenChange={(open) => {if (!open && !ocupado) setDlgRecepcion(null);}}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{dlgRecepcion?.recepcion_global?.active ? 'Retirar recepción global' : 'Asignar recepción global'}</DialogTitle>
            <DialogDescription>
              {dlgRecepcion?.display_name} podrá capturar para cualquier cliente activo solo si también tiene el permiso de crear órdenes.
              Cada alta requiere elegir y validar al cliente y al dentista.
            </DialogDescription>
          </DialogHeader>
          <Campo label="Motivo" htmlFor="motivo-recepcion-global">
            <Input id="motivo-recepcion-global" value={motivoRecepcion} maxLength={500}
              onChange={(event) => setMotivoRecepcion(event.target.value)} disabled={ocupado} />
          </Campo>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDlgRecepcion(null)} disabled={ocupado}>Cancelar</Button>
            <Button onClick={cambiarRecepcion} disabled={ocupado || !motivoRecepcion.trim()}>
              {ocupado ? 'Aplicando…' : dlgRecepcion?.recepcion_global?.active ? 'Retirar' : 'Asignar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Confirmar
        abierto={Boolean(dlgEstado)}
        titulo={dlgEstado?.active ? 'Suspender acceso' : 'Reactivar acceso'}
        accion={dlgEstado?.active ? 'Suspender' : 'Reactivar'}
        destructiva={dlgEstado?.active}
        ocupado={ocupado}
        descripcion={dlgEstado?.active
          ? <p>{dlgEstado?.display_name} no podrá entrar al sistema y se cerrarán sus sesiones abiertas. Sus registros y su historial se conservan.</p>
          : <p>{dlgEstado?.display_name} podrá volver a entrar con sus roles actuales.</p>}
        onConfirmar={cambiarEstado}
        onCancelar={() => setDlgEstado(null)}
      />
    </div>
  );
}

// ── Roles y permisos ────────────────────────────────────────────────────────────────────────────────────────────────
const MOTIVOS = {
  PERMISO_PROTEGIDO: 'Incluye permisos que solo concede el propietario.',
  ALCANCE_NO_LABORATORIO: 'Tiene permisos con un alcance distinto al del laboratorio.',
  MIEMBRO_PROPIO: 'Eres miembro de este rol: no puedes modificarlo.',
  SOLO_LECTURA: 'Solo lectura: administrar roles requiere el permiso de administración de accesos.',
};

function RolDialog({ rol, permisos, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const [label, setLabel] = useState(rol?.label ?? '');
  const [marcados, setMarcados] = useState(() => new Set(rol?.permisos ?? []));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const soloLectura = rol && !rol.administrable;
  const grupos = useMemo(() => {
    const m = new Map();
    for (const p of permisos) { const g = moduloPermiso(p.code); m.set(g, [...(m.get(g) ?? []), p]); }
    return [...m.entries()];
  }, [permisos]);
  const valido = label.trim().length > 0 && label.trim().length <= 80;
  const guardar = async () => {
    setOcupado(true); setError('');
    const body = { label: label.trim(), permisos: [...marcados].sort() };
    try {
      if (rol) await enviarComando(`/configuracion/roles/${rol.id}`, { ...body, expected_firma: rol.firma });
      else await enviarComando('/configuracion/roles', body);
      toast.success(rol ? 'Rol actualizado' : 'Rol creado', { description: `${body.label} · ${body.permisos.length} permisos` });
      avisarCambio();
      onDone();
    } catch (e) {
      setError(e.status === 409 && e.code === 'REVISION_CAMBIO' ? 'El rol cambió mientras lo editabas. Cierra y vuelve a abrirlo para ver la versión vigente.' : mensajeError(e));
    } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{rol ? (soloLectura ? `Rol: ${rol.label}` : `Editar rol: ${rol.label}`) : 'Nuevo rol'}</DialogTitle>
          <DialogDescription className="text-xs">Permisos con alcance de laboratorio. Los cambios aplican a todos los miembros en su siguiente solicitud.</DialogDescription>
        </DialogHeader>
        {soloLectura && <Aviso tono="ambar" icon={Lock}>{MOTIVOS[rol.motivo_no_administrable]}</Aviso>}
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <Campo label="Nombre del rol" htmlFor="rol-label" error={label && !valido ? 'Entre 1 y 80 caracteres.' : null}>
          <Input id="rol-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} disabled={soloLectura} className="h-8 text-xs" />
        </Campo>
        <div className="space-y-2">
          <p className="text-[11px] font-medium">Permisos <span className="text-muted-foreground">({marcados.size} seleccionados)</span></p>
          <div className="grid gap-2 sm:grid-cols-2">
            {grupos.map(([grupo, lista]) => (
              <fieldset key={grupo} className="rounded-md border p-2">
                <legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{grupo}</legend>
                <div className="space-y-1">
                  {lista.map((p) => (
                    <label key={p.code} className={cn('flex items-center gap-2 text-[11px]', (p.protegido || soloLectura) && 'opacity-60')}
                      title={p.protegido ? 'Solo lo concede el propietario' : undefined}>
                      <Checkbox checked={marcados.has(p.code)} disabled={p.protegido || soloLectura || ocupado} aria-label={p.code}
                        onCheckedChange={(v) => setMarcados((prev) => { const n = new Set(prev); if (v) n.add(p.code); else n.delete(p.code); return n; })} />
                      <span className="min-w-0">{etiquetaPermiso(p.code)} <span className="font-mono text-[10px] text-muted-foreground">{p.code}</span>
                        {p.protegido && <Lock className="ml-1 inline h-2.5 w-2.5 text-amber-700" />}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>{soloLectura ? 'Cerrar' : 'Cancelar'}</Button>
          {!soloLectura && <Button size="sm" onClick={guardar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : rol ? 'Guardar rol' : 'Crear rol'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MiembrosDialog({ rol, actorId, puedeGestionar, onClose, onChanged }) {
  const { enviarComando } = useCommand();
  const usuarios = useApiQuery('/configuracion/usuarios?estado=activos&limit=200');
  const [nuevo, setNuevo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const cambiar = async (userId, miembro, nombre) => {
    setOcupado(true);
    try {
      await enviarComando(`/configuracion/usuarios/${userId}/roles`, { role_id: rol.id, miembro });
      toast.success(miembro ? 'Miembro agregado' : 'Miembro retirado', { description: `${nombre} · ${rol.label}` });
      avisarCambio();
      setNuevo('');
      await onChanged();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  const miembros = new Set(rol.miembros.map((m) => m.user_id));
  const candidatos = (usuarios.data?.items ?? []).filter((u) => !miembros.has(u.id) && u.id !== actorId);
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Miembros de {rol.label}</DialogTitle>
          <DialogDescription className="text-xs">Nadie puede cambiar sus propios roles.</DialogDescription>
        </DialogHeader>
        {!rol.asignable && <Aviso tono="ambar" icon={Lock}>Este rol incluye permisos que solo concede el propietario: no se pueden agregar miembros desde aquí.</Aviso>}
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {rol.miembros.length === 0 && <li className="text-[11px] text-muted-foreground">Sin miembros.</li>}
          {rol.miembros.map((m) => (
            <li key={m.user_id} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
              <span>{m.display_name}{!m.active && <span className="ml-1.5"><EstadoPill estado="suspendido" /></span>}</span>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-red-700 hover:bg-red-50" disabled={!puedeGestionar || ocupado || m.user_id === actorId}
                title={m.user_id === actorId ? 'No puedes cambiar tus propios roles' : undefined} onClick={() => cambiar(m.user_id, false, m.display_name)}>
                Quitar
              </Button>
            </li>
          ))}
        </ul>
        {puedeGestionar && rol.asignable && (
          <div className="flex items-end gap-2">
            <Campo label="Agregar miembro" htmlFor="rol-nuevo-miembro" className="flex-1">
              <NativeSelect id="rol-nuevo-miembro" value={nuevo} onChange={(e) => setNuevo(e.target.value)} disabled={ocupado || !usuarios.data}>
                <option value="">{usuarios.data ? 'Selecciona una persona…' : 'Cargando…'}</option>
                {candidatos.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
              </NativeSelect>
            </Campo>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!nuevo || ocupado}
              onClick={() => cambiar(nuevo, true, candidatos.find((u) => u.id === nuevo)?.display_name ?? '')}>
              <UserPlus className="h-3.5 w-3.5" /> Agregar
            </Button>
          </div>
        )}
        <DialogFooter><Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cerrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RolesView() {
  const query = useApiQuery('/configuracion/roles');
  useRecargaAlCambiar(query.reload);
  const [editar, setEditar] = useState(null); // {rol|null}
  const [miembros, setMiembros] = useState(null); // id del rol
  return (
    <Consulta query={query} label="Cargando roles…">
      {(data) => {
        const rolMiembros = data.items.find((r) => r.id === miembros);
        const dosLados = personasConDosLados(data.items, data.directos);
        return (
          <div className="pb-3">
            <div className="flex items-center justify-between px-1 pb-3 pt-2">
              <p className="text-[11px] text-muted-foreground">{data.items.length} roles · {data.permisos.length} permisos en el catálogo</p>
              <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_gestionar} title={data.puede_gestionar ? undefined : 'Requiere administrar accesos'}
                onClick={() => setEditar({ rol: null })}>
                <Plus className="h-3.5 w-3.5" /> Nuevo rol
              </Button>
            </div>
            {dosLados.length > 0 && (
              <div className="mb-2" data-testid="aviso-conteos-dos-lados">
                <Aviso tono="ambar" icon={AlertTriangle}>
                  <p className="font-medium">
                    {dosLados.length === 1 ? 'Una persona reúne' : `${dosLados.length} personas reúnen`} «Política de conteos» y «Ajustar inventario»: {DOS_LADOS}
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {dosLados.map((p) => <li key={p.user_id}><b>{p.display_name}</b>: {textoOrigen(p.origen)}.</li>)}
                  </ul>
                </Aviso>
              </div>
            )}
            <CompactTable
              rows={data.items}
              columns={[
                { key: 'rol', label: 'Rol', render: (r) => (
                  <div>
                    <p className="font-medium text-foreground">{r.label}{!r.administrable && <Lock className="ml-1 inline h-3 w-3 text-amber-700" />}</p>
                    {!r.administrable && <p className="text-[10px] text-amber-700">{MOTIVOS[r.motivo_no_administrable]}</p>}
                  </div>
                ) },
                { key: 'permisos', label: 'Permisos', render: (r) => (
                  <span className="text-muted-foreground">
                    {r.permisos.length} · {[...new Set(r.permisos.map(moduloPermiso))].join(', ') || 'sin permisos'}
                  </span>
                ) },
                { key: 'miembros', label: 'Miembros', render: (r) => (
                  <span className="text-foreground/80" title={r.miembros.map((m) => m.display_name).join(', ')}>
                    <Users className="mr-1 inline h-3 w-3 text-muted-foreground" />{r.miembros.length}
                  </span>
                ) },
                { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                  <RowMenu label={`Acciones del rol ${r.label}`} acciones={[
                    { label: r.administrable && data.puede_gestionar ? 'Editar rol…' : 'Ver permisos…', onSelect: () => setEditar({ rol: r }) },
                    { label: 'Miembros…', onSelect: () => setMiembros(r.id) },
                  ]} />
                ) },
              ]}
            />
            {editar && (
              <RolDialog rol={editar.rol && (data.puede_gestionar ? editar.rol : { ...editar.rol, administrable: false, motivo_no_administrable: 'SOLO_LECTURA' })}
                permisos={data.permisos} onClose={() => setEditar(null)} onDone={() => { setEditar(null); query.reload(); }} />
            )}
            {rolMiembros && (
              <MiembrosDialog rol={rolMiembros} actorId={data.actor_id} puedeGestionar={data.puede_gestionar} onClose={() => setMiembros(null)} onChanged={query.reload} />
            )}
          </div>
        );
      }}
    </Consulta>
  );
}

