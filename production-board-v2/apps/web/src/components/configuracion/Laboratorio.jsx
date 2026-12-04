import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { Aviso, Campo, CompactTable, Confirmar, Consulta, EstadoPill, Fichas, NativeSelect, RowMenu, avisarCambio, mensajeError, useRecargaAlCambiar } from './shared';
import { ESPECIALIDADES, ROLES_OPERATIVOS } from './estructura';

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}$/;
const nulo = (v) => (v.trim() ? v.trim() : null);

// Guarda con el comando y avisa; devuelve true si se aplicó. El comando va por useCommand (clave conservada mientras el
// resultado sea incierto).
function useGuardar() {
  const { enviarComando } = useCommand();
  return useCallback(async (path, body, exito, setError) => {
    try {
      await enviarComando(path, body);
      toast.success(exito);
      avisarCambio();
      return true;
    } catch (e) {
      setError(e.status === 409 && e.code === 'REVISION_CAMBIO' ? `${mensajeError(e)}. Cierra y vuelve a abrir para ver la versión vigente.` : mensajeError(e));
      return false;
    }
  }, [enviarComando]);
}

// ── Sedes ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function SedeDialog({ sede, onClose, onDone }) {
  const guardar = useGuardar();
  const [form, setForm] = useState({ code: sede?.code ?? '', display_name: sede?.display_name ?? '', address: sede?.address ?? '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const codigoOk = /^[a-z0-9][a-z0-9_-]{0,39}$/.test(form.code.trim());
  const valido = (sede || codigoOk) && form.display_name.trim().length >= 1 && form.display_name.trim().length <= 120 && form.address.length <= 500;
  const enviar = async () => {
    setOcupado(true); setError('');
    const ok = sede
      ? await guardar(`/configuracion/sedes/${sede.id}`, { expected_revision: sede.revision, display_name: form.display_name.trim(), address: nulo(form.address), active: sede.active }, 'Sede actualizada', setError)
      : await guardar('/configuracion/sedes', { code: form.code.trim(), display_name: form.display_name.trim(), address: nulo(form.address) }, 'Sede agregada', setError);
    setOcupado(false);
    if (ok) onDone();
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{sede ? `Editar sede ${sede.code}` : 'Agregar sede'}</DialogTitle>
          <DialogDescription className="text-xs">El código es la identidad estable de la sede y no se edita.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        {!sede && (
          <Campo label="Código" htmlFor="sede-code" hint="Minúsculas, números, guion o guion bajo (máx. 40)." error={form.code && !codigoOk ? 'Formato no válido.' : null}>
            <Input id="sede-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} maxLength={40} className="h-8 font-mono text-xs" />
          </Campo>
        )}
        <Campo label="Nombre" htmlFor="sede-nombre">
          <Input id="sede-nombre" value={form.display_name} onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))} maxLength={120} className="h-8 text-xs" />
        </Campo>
        <Campo label="Dirección (opcional)" htmlFor="sede-dir">
          <Textarea id="sede-dir" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} maxLength={500} rows={2} className="text-xs" />
        </Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : sede ? 'Guardar sede' : 'Agregar sede'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SedesView() {
  const guardar = useGuardar();
  const query = useApiQuery('/configuracion/sedes');
  const [dialogo, setDialogo] = useState(null);
  const [baja, setBaja] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const cambiarEstado = async () => {
    setOcupado(true);
    const ok = await guardar(`/configuracion/sedes/${baja.id}`, { expected_revision: baja.revision, display_name: baja.display_name, address: baja.address, active: !baja.active },
      baja.active ? 'Sede dada de baja' : 'Sede reactivada', (m) => toast.error(m));
    setOcupado(false);
    if (ok) { setBaja(null); query.reload(); }
  };
  return (
    <Consulta query={query} label="Cargando sedes…">
      {(data) => (
        <div className="pb-3">
          <div className="flex items-center justify-between px-1 pb-3 pt-2">
            <p className="text-[11px] text-muted-foreground">{data.items.filter((s) => s.active).length} sedes activas · {data.items.length} registradas</p>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_gestionar} title={data.puede_gestionar ? undefined : 'Requiere gestionar la configuración'} onClick={() => setDialogo({ sede: null })}>
              <Plus className="h-3.5 w-3.5" /> Agregar sede
            </Button>
          </div>
          <CompactTable
            emptyText="Sin sedes registradas: el laboratorio opera con una sola ubicación."
            rows={data.items}
            columns={[
              { key: 'code', label: 'Clave', render: (r) => <span className="font-mono text-[11px] text-muted-foreground">{r.code}</span> },
              { key: 'nombre', label: 'Sede', render: (r) => (<div><p className="font-medium text-foreground">{r.display_name}</p><p className="text-[11px] text-muted-foreground">{r.address || 'Sin dirección'}</p></div>) },
              { key: 'uso', label: 'Uso', render: (r) => <span className="text-[11px] text-muted-foreground">{r.personal_activo} personas · {r.clientes} clientes</span> },
              { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activa' : 'baja'} /> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                <RowMenu label={`Acciones de ${r.display_name}`} acciones={[
                  { label: 'Editar…', disabled: !data.puede_gestionar, onSelect: () => setDialogo({ sede: r }) },
                  { label: r.active ? 'Dar de baja' : 'Reactivar', destructive: r.active, disabled: !data.puede_gestionar, onSelect: () => setBaja(r) },
                ]} />
              ) },
            ]}
          />
          {dialogo && <SedeDialog sede={dialogo.sede} onClose={() => setDialogo(null)} onDone={() => { setDialogo(null); query.reload(); }} />}
          <Confirmar abierto={Boolean(baja)} titulo={baja?.active ? 'Dar de baja la sede' : 'Reactivar la sede'} accion={baja?.active ? 'Dar de baja' : 'Reactivar'} destructiva={baja?.active}
            ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setBaja(null)}
            descripcion={baja?.active
              ? <p>{baja?.display_name} dejará de ofrecerse para nuevas asignaciones. Las referencias existentes ({baja?.personal_activo} personas, {baja?.clientes} clientes) se conservan.</p>
              : <p>{baja?.display_name} volverá a estar disponible.</p>} />
        </div>
      )}
    </Consulta>
  );
}

// ── Personal operativo ──────────────────────────────────────────────────────────────────────────────────────────────
function PersonaDialog({ persona, opciones, onClose, onDone }) {
  const guardar = useGuardar();
  const [form, setForm] = useState({
    employee_code: persona?.employee_code ?? '', display_name: persona?.display_name ?? '', position: persona?.position ?? '',
    operational_roles: persona?.operational_roles ?? [], specialties: persona?.specialties ?? [], site_id: persona?.site_id ?? '',
    phone: persona?.phone ?? '', email: persona?.email ?? '', user_id: persona?.user_id ?? '',
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const codigoOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(form.employee_code.trim());
  const errores = {
    employee_code: !persona && form.employee_code && !codigoOk ? 'Letras, números, punto, guion o guion bajo (máx. 40).' : null,
    email: form.email.trim() && !EMAIL.test(form.email.trim()) ? 'Correo no válido.' : null,
  };
  const valido = (persona || codigoOk) && form.display_name.trim() && !Object.values(errores).some(Boolean);
  const sedes = opciones.sedes.filter((s) => s.active || s.id === persona?.site_id);
  const usuarios = opciones.usuarios.filter((u) => !u.staff_id || u.id === persona?.user_id);
  const enviar = async () => {
    setOcupado(true); setError('');
    const campos = {
      display_name: form.display_name.trim(), position: nulo(form.position), operational_roles: form.operational_roles, specialties: form.specialties,
      site_id: form.site_id || null, phone: nulo(form.phone), email: nulo(form.email), user_id: form.user_id || null,
    };
    const ok = persona
      ? await guardar(`/configuracion/personal/${persona.id}`, { ...campos, expected_revision: persona.revision, active: persona.active }, 'Persona actualizada', setError)
      : await guardar('/configuracion/personal', { ...campos, employee_code: form.employee_code.trim() }, 'Persona agregada', setError);
    setOcupado(false);
    if (ok) onDone();
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{persona ? `Editar ${persona.employee_code}` : 'Agregar persona'}</DialogTitle>
          <DialogDescription className="text-xs">Vincular una cuenta de acceso no concede permisos: los permisos salen de los roles.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <div className="grid gap-3 sm:grid-cols-2">
          {!persona && (
            <Campo label="Código de empleado" htmlFor="per-code" error={errores.employee_code} hint="No se edita después del alta.">
              <Input id="per-code" value={form.employee_code} onChange={set('employee_code')} maxLength={40} className="h-8 font-mono text-xs" />
            </Campo>
          )}
          <Campo label="Nombre" htmlFor="per-nombre"><Input id="per-nombre" value={form.display_name} onChange={set('display_name')} maxLength={160} className="h-8 text-xs" /></Campo>
          <Campo label="Puesto" htmlFor="per-puesto"><Input id="per-puesto" value={form.position} onChange={set('position')} maxLength={120} className="h-8 text-xs" /></Campo>
          {SEDES_ACTIVAS && (
            <Campo label="Sede" htmlFor="per-sede">
              <NativeSelect id="per-sede" value={form.site_id} onChange={set('site_id')}>
                <option value="">Sin sede</option>
                {sedes.map((s) => <option key={s.id} value={s.id}>{s.display_name}{s.active ? '' : ' (baja)'}</option>)}
              </NativeSelect>
            </Campo>
          )}
          <Campo label="Teléfono" htmlFor="per-tel"><Input id="per-tel" value={form.phone} onChange={set('phone')} maxLength={40} className="h-8 text-xs" /></Campo>
          <Campo label="Correo" htmlFor="per-correo" error={errores.email}><Input id="per-correo" value={form.email} onChange={set('email')} maxLength={200} className="h-8 text-xs" /></Campo>
          <Campo label="Cuenta de acceso vinculada" htmlFor="per-usuario" className="sm:col-span-2" hint="Opcional. Una cuenta solo puede vincularse a una persona.">
            <NativeSelect id="per-usuario" value={form.user_id} onChange={set('user_id')}>
              <option value="">Sin cuenta</option>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{u.display_name}{u.active ? '' : ' (suspendido)'}</option>)}
            </NativeSelect>
          </Campo>
        </div>
        <Campo label="Roles operativos">
          <Fichas ariaLabel="Roles operativos" valor={form.operational_roles} onChange={(v) => setForm((f) => ({ ...f, operational_roles: v }))}
            opciones={opciones.roles_operativos.map((r) => ({ value: r, label: ROLES_OPERATIVOS[r] ?? r }))} />
        </Campo>
        <Campo label="Especialidades">
          <Fichas ariaLabel="Especialidades" valor={form.specialties} onChange={(v) => setForm((f) => ({ ...f, specialties: v }))}
            opciones={opciones.especialidades.map((r) => ({ value: r, label: ESPECIALIDADES[r] ?? r }))} />
        </Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : persona ? 'Guardar cambios' : 'Agregar persona'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// PIN del gafete (paso 2 de la hoja de ruta): lo pide la tablet cuando el gafete se teclea a mano. El servidor guarda
// solo su huella y nunca lo devuelve; aquí se consulta si existe y su revisión para cambiarlo sin pisar otro cambio.
function PinDialog({ persona, onClose }) {
  const guardar = useGuardar();
  const actual = useApiQuery(`/personal/${persona.id}/pin`);
  const [pin, setPin] = useState('');
  const [repetido, setRepetido] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const pinOk = /^[0-9]{4,8}$/.test(pin);
  const coincide = pin === repetido;
  const enviar = async () => {
    setOcupado(true); setError('');
    const ok = await guardar(`/personal/${persona.id}/pin`, { pin, expected_revision: actual.data.revision },
      actual.data.has_pin ? 'PIN del gafete cambiado' : 'PIN del gafete fijado', setError);
    setOcupado(false);
    if (ok) onClose();
    else actual.reload();
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">PIN del gafete · {persona.display_name}</DialogTitle>
          <DialogDescription className="text-xs">Se pide en la tablet cuando el gafete GAF-{persona.employee_code} se escribe a mano. Nadie puede consultarlo después; si se olvida, se fija uno nuevo.</DialogDescription>
        </DialogHeader>
        {actual.loading && !actual.data && <p role="status" className="text-xs text-muted-foreground">Consultando…</p>}
        {actual.error && <Aviso tono="ambar">No se pudo consultar el PIN: {mensajeError(actual.error)}</Aviso>}
        {actual.data && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground" data-testid="pin-estado">{actual.data.has_pin ? 'Ya tiene PIN. Guardar uno nuevo reemplaza el anterior.' : 'Todavía no tiene PIN.'}</p>
            <Campo label="PIN nuevo" htmlFor="pin-nuevo" hint="De 4 a 8 dígitos." error={pin && !pinOk ? 'Solo dígitos, de 4 a 8.' : null}>
              <Input id="pin-nuevo" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} maxLength={8} className="h-8 text-xs" />
            </Campo>
            <Campo label="Repite el PIN" htmlFor="pin-repetido" error={repetido && !coincide ? 'No coincide.' : null}>
              <Input id="pin-repetido" type="password" inputMode="numeric" autoComplete="new-password" value={repetido} onChange={(e) => setRepetido(e.target.value)} maxLength={8} className="h-8 text-xs" />
            </Campo>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !actual.data || !pinOk || !coincide}>{ocupado ? 'Guardando…' : 'Guardar PIN'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PersonalView() {
  const guardar = useGuardar();
  const [estado, setEstado] = useState('activos');
  const [rol, setRol] = useState('');
  const [q, setQ] = useState('');
  const params = new URLSearchParams({ estado, ...(rol ? { rol } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
  const query = useApiQuery(`/configuracion/personal?${params}`);
  useRecargaAlCambiar(query.reload);
  const [dialogo, setDialogo] = useState(null);
  const [baja, setBaja] = useState(null);
  const [pin, setPin] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const cambiarEstado = async () => {
    setOcupado(true);
    const b = baja;
    const ok = await guardar(`/configuracion/personal/${b.id}`, {
      expected_revision: b.revision, display_name: b.display_name, position: b.position, operational_roles: b.operational_roles, specialties: b.specialties,
      site_id: b.site_id, phone: b.phone, email: b.email, user_id: b.user_id, active: !b.active,
    }, b.active ? 'Persona dada de baja' : 'Persona reactivada', (m) => toast.error(m));
    setOcupado(false);
    if (ok) { setBaja(null); query.reload(); }
  };
  return (
    <div className="pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre o código" aria-label="Buscar personal" className="h-8 w-44 pl-7 text-xs" />
          </div>
          <NativeSelect value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado del personal" className="w-28">
            <option value="activos">Activos</option><option value="bajas">Bajas</option><option value="todos">Todos</option>
          </NativeSelect>
          <NativeSelect value={rol} onChange={(e) => setRol(e.target.value)} aria-label="Rol operativo" className="w-36">
            <option value="">Todos los roles</option>
            {Object.entries(ROLES_OPERATIVOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
        </div>
        <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!query.data?.puede_gestionar} onClick={() => setDialogo({ persona: null })}
          title={query.data && !query.data.puede_gestionar ? 'Requiere gestionar la configuración' : undefined}>
          <Plus className="h-3.5 w-3.5" /> Agregar persona
        </Button>
      </div>
      <Consulta query={query} label="Cargando personal…">
        {(data) => (
          <>
            <CompactTable
              emptyText="Nadie coincide con el filtro."
              rows={data.items}
              columns={[
                { key: 'code', label: 'Código', render: (r) => <span className="font-mono text-[11px] text-muted-foreground">{r.employee_code}</span> },
                { key: 'nombre', label: 'Persona', render: (r) => (<div><p className="font-medium text-foreground">{r.display_name}</p><p className="text-[11px] text-muted-foreground">{r.position || 'Sin puesto'}{SEDES_ACTIVAS && r.site_name ? ` · ${r.site_name}` : ''}</p></div>) },
                { key: 'roles', label: 'Roles operativos', render: (r) => <span className="text-foreground/80">{r.operational_roles.map((x) => ROLES_OPERATIVOS[x] ?? x).join(', ') || '—'}</span> },
                { key: 'esp', label: 'Especialidades', render: (r) => <span className="text-muted-foreground">{r.specialties.map((x) => ESPECIALIDADES[x] ?? x).join(', ') || '—'}</span> },
                { key: 'cuenta', label: 'Cuenta', render: (r) => <span className="text-[11px] text-muted-foreground">{r.user_display_name || 'Sin cuenta'}</span> },
                { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activo' : 'baja'} /> },
                { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                  <RowMenu label={`Acciones de ${r.display_name}`} acciones={[
                    { label: 'Editar…', disabled: !data.puede_gestionar, onSelect: () => setDialogo({ persona: r }) },
                    { label: 'Fijar PIN del gafete…', disabled: !data.puede_gestionar || !r.active, onSelect: () => setPin(r) },
                    { label: r.active ? 'Dar de baja' : 'Reactivar', destructive: r.active, disabled: !data.puede_gestionar, onSelect: () => setBaja(r) },
                  ]} />
                ) },
              ]}
            />
            {pin && <PinDialog persona={pin} onClose={() => setPin(null)} />}
            {dialogo && <PersonaDialog persona={dialogo.persona} opciones={data.opciones} onClose={() => setDialogo(null)} onDone={() => { setDialogo(null); query.reload(); }} />}
          </>
        )}
      </Consulta>
      <Confirmar abierto={Boolean(baja)} titulo={baja?.active ? 'Dar de baja' : 'Reactivar'} accion={baja?.active ? 'Dar de baja' : 'Reactivar'} destructiva={baja?.active}
        ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setBaja(null)}
        descripcion={baja?.active
          ? <p>{baja?.display_name} quedará como baja: no se borra y su historial (participaciones, retrabajos, entregas) se conserva.</p>
          : <p>{baja?.display_name} volverá a estar disponible para asignaciones.</p>} />
    </div>
  );
}
