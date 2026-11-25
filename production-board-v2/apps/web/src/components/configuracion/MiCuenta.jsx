import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Loader2, LogOut, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { useCambiosSinGuardar } from '@/lib/recargaSegura';
import { Aviso, Confirmar, ConfigSection, Consulta, NativeSelect, SettingRow, fechaHora, mensajeError } from './shared';

// Mi cuenta: perfil, preferencias y sesiones PROPIAS. Disponible para cualquier usuario autenticado (no requiere permisos
// de Configuración): el servidor toma al titular de la sesión, nunca del formulario.
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}$/;
const TEMAS = [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['sistema', 'Seguir al sistema']];
const IDIOMAS = [['es-MX', 'Español (México)'], ['en-US', 'English (US)']];
const ZONAS = [['America/Mexico_City', 'Ciudad de México (GMT-6)'], ['America/Monterrey', 'Monterrey (GMT-6)']];

function BotonGuardar({ ocupado, disabled, onClick, children }) {
  return (
    <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={onClick} disabled={ocupado || disabled}>
      {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      {ocupado ? 'Guardando…' : children}
    </Button>
  );
}

function Perfil({ datos, onGuardado }) {
  const { enviarComando } = useCommand();
  const inicial = useMemo(() => ({
    display_name: datos.display_name ?? '', position: datos.perfil.position ?? '', phone: datos.perfil.phone ?? '', contact_email: datos.perfil.contact_email ?? '',
  }), [datos]);
  const [form, setForm] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  useEffect(() => { setForm(inicial); }, [inicial]);
  const errores = {
    display_name: !form.display_name.trim() ? 'El nombre visible es obligatorio.' : form.display_name.trim().length > 160 ? 'Máximo 160 caracteres.' : null,
    position: form.position.trim().length > 120 ? 'Máximo 120 caracteres.' : null,
    phone: form.phone.trim().length > 40 ? 'Máximo 40 caracteres.' : null,
    contact_email: form.contact_email.trim() && !EMAIL.test(form.contact_email.trim()) ? 'Escribe un correo válido (nombre@dominio).' : null,
  };
  const valido = !Object.values(errores).some(Boolean);
  const dirty = JSON.stringify(form) !== JSON.stringify(inicial);
  useCambiosSinGuardar('mi-cuenta-perfil', dirty, { etiqueta: 'tu perfil' }); // regla única (lib/recargaSegura.js)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const guardar = async () => {
    setOcupado(true); setAviso('');
    try {
      await enviarComando('/cuenta/perfil', {
        expected_revision: datos.perfil.revision, display_name: form.display_name.trim(),
        position: form.position.trim() || null, phone: form.phone.trim() || null, contact_email: form.contact_email.trim() || null,
      });
      toast.success('Perfil guardado');
      await onGuardado();
    } catch (error) {
      // El nombre visible repetido también es 409, pero no es una versión vieja: recargar no lo resuelve.
      const versionVieja = error.status === 409 && error.code !== 'NOMBRE_EN_USO';
      setAviso(versionVieja ? `${mensajeError(error)}. Recarga para ver la versión vigente.` : mensajeError(error));
    } finally { setOcupado(false); }
  };
  const fila = (field, input) => <SettingRow field={field} error={errores[field.id]}>{input}</SettingRow>;
  return (
    <ConfigSection section={{ title: 'Perfil', description: 'Datos de la persona que inicia sesión. No modifican la identidad del laboratorio.' }}>
      {aviso && <Aviso tono="rojo" className="mt-3">{aviso}</Aviso>}
      {fila({ id: 'display_name', label: 'Nombre visible', microcopy: 'Se muestra en la cabecera y en los registros de actividad.' },
        <Input value={form.display_name} onChange={set('display_name')} maxLength={160} aria-label="Nombre visible" className="h-8 w-full max-w-xs text-xs" />)}
      {fila({ id: 'position', label: 'Puesto', microcopy: 'Rol operativo visible para el equipo. No concede permisos.' },
        <Input value={form.position} onChange={set('position')} maxLength={120} aria-label="Puesto" className="h-8 w-full max-w-xs text-xs" />)}
      {fila({ id: 'phone', label: 'Teléfono', microcopy: 'Teléfono de contacto.' },
        <Input value={form.phone} onChange={set('phone')} maxLength={40} placeholder="Teléfono de contacto" aria-label="Teléfono" className="h-8 w-full max-w-xs text-xs" />)}
      {fila({ id: 'contact_email', label: 'Correo de contacto', microcopy: 'Correo para avisos y contacto. El correo con el que inicias sesión lo gestiona el proveedor de identidad.' },
        <Input value={form.contact_email} onChange={set('contact_email')} maxLength={255} aria-label="Correo de contacto" className="h-8 w-full max-w-xs text-xs" />)}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5">
        <span className="text-[10px] text-muted-foreground">
          {datos.perfil.revision === '0' ? 'Perfil sin guardar todavía' : `Revisión ${datos.perfil.revision} · ${fechaHora(datos.perfil.updated_at)}`}
        </span>
        <div className="flex gap-2">
          {dirty && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setForm(inicial)} disabled={ocupado}>Descartar</Button>}
          <BotonGuardar ocupado={ocupado} disabled={!dirty || !valido} onClick={guardar}>Guardar perfil</BotonGuardar>
        </div>
      </div>
    </ConfigSection>
  );
}

function Preferencias({ datos, onGuardado }) {
  const { enviarComando } = useCommand();
  const guardadas = datos.preferencias.payload;
  const inicial = useMemo(() => guardadas ?? {
    // Sin preferencias guardadas: punto de partida neutro (no se guarda hasta que la persona lo confirma).
    tema: 'sistema', idioma: 'es-MX', zona_horaria: ZONAS.some(([z]) => z === datos.laboratory_timezone) ? datos.laboratory_timezone : 'America/Mexico_City', atajos_teclado: false,
  }, [guardadas, datos.laboratory_timezone]);
  const [form, setForm] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  useEffect(() => { setForm(inicial); }, [inicial]);
  const dirty = !guardadas || JSON.stringify(form) !== JSON.stringify(inicial);
  // Sin preferencias guardadas el botón queda activo, pero solo cuenta como cambio lo que la persona modificó.
  useCambiosSinGuardar('mi-cuenta-preferencias', JSON.stringify(form) !== JSON.stringify(inicial), { etiqueta: 'tus preferencias' });
  const guardar = async () => {
    setOcupado(true); setAviso('');
    try {
      await enviarComando('/cuenta/preferencias', { expected_revision: datos.preferencias.revision, payload: form });
      toast.success('Preferencias guardadas');
      await onGuardado();
    } catch (error) {
      setAviso(error.status === 409 ? `${mensajeError(error)}. Recarga para ver la versión vigente.` : mensajeError(error));
    } finally { setOcupado(false); }
  };
  const select = (id, label, microcopy, opciones) => (
    <SettingRow field={{ id, label, microcopy }}>
      <NativeSelect value={form[id]} onChange={(e) => setForm((f) => ({ ...f, [id]: e.target.value }))} aria-label={label} className="max-w-xs">
        {opciones.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
    </SettingRow>
  );
  return (
    <ConfigSection section={{ title: 'Preferencias personales', description: 'Ajustes de tu sesión. No afectan al resto del laboratorio.' }}>
      <Aviso tono="ambar" className="mt-3">Se guardan en tu cuenta; la interfaz todavía no aplica el tema, el idioma ni la zona horaria (pendiente). Las fechas de negocio siempre usan la zona del laboratorio.</Aviso>
      {aviso && <Aviso tono="rojo" className="mt-2">{aviso}</Aviso>}
      {select('tema', 'Tema de la interfaz', 'Apariencia visual del panel.', TEMAS)}
      {select('idioma', 'Idioma', 'Idioma de la interfaz y los reportes. La interfaz solo está disponible en español.', IDIOMAS)}
      {select('zona_horaria', 'Zona horaria', 'Cómo se mostrarían las horas en tu sesión.', ZONAS)}
      <SettingRow field={{ id: 'atajos_teclado', label: 'Atajos de teclado activos', microcopy: 'Permitiría navegar módulos y abrir búsquedas con el teclado.' }}>
        <Switch checked={form.atajos_teclado} onCheckedChange={(v) => setForm((f) => ({ ...f, atajos_teclado: v }))} aria-label="Atajos de teclado activos" />
      </SettingRow>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5">
        <span className="text-[10px] text-muted-foreground">
          {guardadas ? `Revisión ${datos.preferencias.revision} · ${fechaHora(datos.preferencias.updated_at)}` : 'Aún no has guardado preferencias'}
        </span>
        <div className="flex gap-2">
          {guardadas && dirty && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setForm(inicial)} disabled={ocupado}>Descartar</Button>}
          <BotonGuardar ocupado={ocupado} disabled={!dirty} onClick={guardar}>Guardar preferencias</BotonGuardar>
        </div>
      </div>
    </ConfigSection>
  );
}

function Sesion({ datos, onCerradas }) {
  const { enviarComando } = useCommand();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const otras = Number(datos.sesiones.otras_activas);
  const cerrar = async () => {
    setOcupado(true);
    try {
      const r = await enviarComando('/cuenta/sesiones/cierre', { confirmar: true });
      toast.success(r.cerradas === '0' ? 'No había otras sesiones abiertas' : `Se cerraron ${r.cerradas} ${r.cerradas === '1' ? 'sesión' : 'sesiones'}`);
      setConfirmar(false);
      await onCerradas();
    } catch (error) {
      toast.error(mensajeError(error));
    } finally { setOcupado(false); }
  };
  const idp = 'Se gestiona en el proveedor de identidad; no está disponible desde el ERP en este entorno.';
  return (
    <ConfigSection section={{ title: 'Sesión y seguridad personal', description: 'Contraseña, verificación y sesiones abiertas.' }}>
      <SettingRow field={{ label: 'Contraseña y correo de acceso', microcopy: 'El ERP no guarda contraseñas: la identidad se valida en el proveedor de identidad.' }}>
        <span className="inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground"><KeyRound className="h-3.5 w-3.5" /> {idp}</span>
      </SettingRow>
      <SettingRow field={{ label: 'Verificación en dos pasos', microcopy: 'Código adicional al iniciar sesión desde un dispositivo nuevo.' }}>
        <span className="inline-flex max-w-xs items-center rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">{idp}</span>
      </SettingRow>
      <SettingRow field={{ label: 'Cerrar todas las demás sesiones', danger: true,
        microcopy: `Cierra tu sesión del ERP en los demás dispositivos; esta sesión sigue abierta. Otras sesiones activas: ${otras}. La sesión del proveedor de identidad no se cierra desde aquí.` }}>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 border-red-200 text-[11px] text-red-700 hover:bg-red-50" onClick={() => setConfirmar(true)}>
          <LogOut className="h-3.5 w-3.5" /> Cerrar las demás sesiones
        </Button>
      </SettingRow>
      <Confirmar
        abierto={confirmar}
        titulo="Cerrar las demás sesiones"
        descripcion={<p>Se cerrarán {otras === 1 ? 'una sesión abierta' : `${otras} sesiones abiertas`} en otros dispositivos. Esta acción no se puede deshacer; tu sesión actual sigue abierta.</p>}
        accion="Cerrar sesiones"
        destructiva
        ocupado={ocupado}
        onConfirmar={cerrar}
        onCancelar={() => setConfirmar(false)}
      />
    </ConfigSection>
  );
}

export default function MiCuenta({ onBack, embedded = false }) {
  const query = useApiQuery('/cuenta');
  const { reload: recargarSesion } = useSession();
  const recargar = async () => { await Promise.all([query.reload(), recargarSesion()]); };
  const contenido = (
    <Consulta query={query} label="Cargando tu cuenta…" compact={false}>
      {(datos) => (
        <div className="max-w-3xl space-y-3">
          <Perfil datos={datos} onGuardado={recargar} />
          <Preferencias datos={datos} onGuardado={query.reload} />
          <Sesion datos={datos} onCerradas={query.reload} />
          <p className="px-1 text-[11px] text-muted-foreground">
            Roles asignados: {datos.roles.length ? datos.roles.join(' · ') : 'ninguno'}. Los asigna quien administra los accesos del laboratorio.
          </p>
        </div>
      )}
    </Consulta>
  );
  if (embedded) return contenido;
  return (
    // Sin <main> propio: la región principal (#contenido) la pone el tablero, la misma para todos los módulos.
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
      {/* Sin `onBack` (la sesión no ve ningún módulo: Mi cuenta es su inicio) no hay adónde volver (AUD-66). */}
      {onBack && <Button variant="ghost" size="sm" className="mb-3 gap-1.5 px-2 text-muted-foreground" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Volver</Button>}
      <div className="mb-4 max-w-3xl">
        <h1 className="text-[15px] font-bold tracking-tight">Mi cuenta</h1>
        <p className="mt-1 text-[12px] text-muted-foreground">Tu perfil, preferencias personales y sesión dentro del laboratorio.</p>
      </div>
      {contenido}
    </div>
  );
}
