import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NoDisponible } from '@/components/inventarios/ui';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { MENSAJE_INCIERTO } from '@/lib/intentos';
import { esBuena, esGafeteManual, horaLectura, lecturasVisibles, revisarManual, textoLectura, tonoDe } from '@/components/produccion/estacion.mjs';

// Pantalla de la tablet de una estación (paso 4 de la hoja de ruta). La estación sale de la tablet registrada (cookie del
// servidor) y el técnico del último gafete leído: la pantalla no elige ninguno de los dos. El campo de lectura conserva el
// foco para el lector de códigos (que teclea y manda Enter); el modo manual y la cámara son respaldo.

// Tonos con Web Audio: corto (lectura buena), doble (salida), grave (rechazo). Sin audio disponible, solo se ve el color.
let audio = null;
function sonar(tipo) {
  if (!tipo) return;
  try {
    audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    const pitidos = tipo === 'doble' ? [[880, 0], [880, 0.18]] : tipo === 'error' ? [[220, 0]] : [[880, 0]];
    const largo = tipo === 'error' ? 0.4 : 0.12;
    for (const [frecuencia, inicio] of pitidos) {
      const osc = audio.createOscillator(), vol = audio.createGain();
      osc.frequency.value = frecuencia; osc.type = tipo === 'error' ? 'square' : 'sine';
      vol.gain.value = 0.2; osc.connect(vol).connect(audio.destination);
      const t = audio.currentTime + inicio; osc.start(t); osc.stop(t + largo);
    }
  } catch { /* sin audio: el color basta */ }
}

const camaraDisponible = () => typeof globalThis.BarcodeDetector === 'function' && Boolean(navigator.mediaDevices?.getUserMedia);

function Lecturas({ scans }) {
  const filas = lecturasVisibles(scans);
  if (filas.length === 0) return <p role="status" className="text-sm text-slate-600">Todavía no hay lecturas en esta tablet.</p>;
  return (
    <ol aria-label="Últimas lecturas" className="space-y-2" data-testid="estacion-lecturas">
      {filas.map((s, i) => (
        <li key={`${s.at}-${i}`} data-resultado={s.result}
          className={`flex items-center justify-between rounded-md border px-3 py-2 text-base ${esBuena(s.result) ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-red-300 bg-red-50 text-red-800'}`}>
          <span>{textoLectura(s)}</span>
          <time className="ml-3 shrink-0 text-sm tabular-nums">{horaLectura(s.at)}</time>
        </li>
      ))}
    </ol>
  );
}

function Camara({ alLeer, ocupado }) {
  const video = useRef(null);
  const [activa, setActiva] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!activa) return undefined;
    let vivo = true, flujo = null, temporizador = null;
    // BarcodeDetector (API del navegador): formatos de la etiqueta, QR y Code128.
    const detector = new globalThis.BarcodeDetector({ formats: ['qr_code', 'code_128'] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async (f) => {
      flujo = f;
      if (!vivo) return;
      video.current.srcObject = f; await video.current.play();
      const buscar = async () => {
        if (!vivo) return;
        try {
          const [hallado] = await detector.detect(video.current);
          if (hallado?.rawValue) { setActiva(false); alLeer(hallado.rawValue); return; }
        } catch { /* cuadro sin imagen todavía */ }
        temporizador = setTimeout(buscar, 250);
      };
      buscar();
    }).catch(() => { if (vivo) { setError('No se pudo abrir la cámara.'); setActiva(false); } });
    return () => { vivo = false; clearTimeout(temporizador); flujo?.getTracks().forEach((t) => t.stop()); };
  }, [activa, alLeer]);
  if (!camaraDisponible()) return <NoDisponible>La lectura con cámara no está disponible en este navegador. Use el lector o el modo manual.</NoDisponible>;
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={ocupado} onClick={() => { setError(''); setActiva((a) => !a); }}>
        {activa ? 'Cerrar cámara' : 'Leer con la cámara'}
      </Button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {activa && <video ref={video} muted playsInline className="w-full max-w-md rounded-md border" aria-label="Vista de la cámara" />}
    </div>
  );
}

function Manual({ alEnviar, ocupado, alCerrar }) {
  const [codigo, setCodigo] = useState('');
  const [pin, setPin] = useState('');
  const [revision, setRevision] = useState(null);
  const gafete = esGafeteManual(codigo);
  const revisar = (e) => { e.preventDefault(); setRevision(revisarManual(codigo, pin)); };
  const confirmar = async () => {
    const enviado = await alEnviar({ codigo: codigo.trim(), origen: 'manual', ...(gafete ? { pin } : {}) });
    if (enviado) { setCodigo(''); setPin(''); setRevision(null); }
  };
  return (
    <section aria-label="Captura manual" className="space-y-3 rounded-md border border-slate-300 p-4">
      <h2 className="text-lg font-semibold">Captura manual</h2>
      <form onSubmit={revisar} className="space-y-3">
        <label className="block text-sm">Código corto de la etiqueta o gafete
          <input value={codigo} onChange={(e) => { setCodigo(e.target.value); setRevision(null); }} autoComplete="off"
            className="mt-1 block min-h-11 w-full rounded-md border px-3 text-base" data-testid="manual-codigo" placeholder="123-4 o GAF-…" />
        </label>
        {gafete && (
          <label className="block text-sm">PIN del gafete
            <input value={pin} onChange={(e) => { setPin(e.target.value); setRevision(null); }} type="password" inputMode="numeric" autoComplete="off"
              className="mt-1 block min-h-11 w-full rounded-md border px-3 text-base" data-testid="manual-pin" />
          </label>
        )}
        <div className="flex gap-2">
          <Button type="submit" className="min-h-11" disabled={ocupado || !codigo.trim()}>Revisar</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={alCerrar}>Volver al lector</Button>
        </div>
      </form>
      {revision && !revision.ok && <p role="alert" className="text-sm text-red-700">{revision.motivo}</p>}
      {revision?.ok && (
        <div className="space-y-2 rounded-md border border-amber-400 bg-amber-50 p-3" data-testid="manual-confirmar">
          <p className="text-base">{revision.resumen}</p>
          <Button type="button" className="min-h-11" disabled={ocupado} onClick={confirmar}>Confirmar</Button>
        </div>
      )}
    </section>
  );
}

export default function EstacionPage() {
  const { data, error, loading, reload } = useApiQuery('/produccion/escaneo/estado');
  const { enviarComando } = useCommand();
  const [estado, setEstado] = useState(null);
  const [lectura, setLectura] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  const [manual, setManual] = useState(false);
  const campo = useRef(null);

  useEffect(() => { if (data) setEstado(data); }, [data]);
  const enfocar = useCallback(() => { if (!manual) setTimeout(() => campo.current?.focus(), 0); }, [manual]);
  useEffect(() => { enfocar(); }, [enfocar, estado?.registered]);

  // Devuelve true si el servidor respondió (aunque sea un rechazo de la lectura); false si no se pudo registrar.
  const enviar = useCallback(async (cuerpo) => {
    setOcupado(true); setAviso('');
    try {
      const r = await enviarComando('/produccion/escaneo', cuerpo);
      if (r.result !== 'duplicada') {
        sonar(tonoDe(r.result));
        setEstado((e) => ({ ...e, technician: r.result === 'gafete' ? r.technician : (e?.technician ?? null), scans: r.scans }));
      }
      return true;
    } catch (e) {
      sonar('error');
      if (e?.code === 'DISPOSITIVO_NO_REGISTRADO') { reload(); return false; }
      setAviso(e?.incierto ? MENSAJE_INCIERTO : describeError(e));
      return false;
    } finally { setOcupado(false); enfocar(); }
  }, [enviarComando, enfocar, reload]);

  const leerLector = async (e) => {
    e.preventDefault();
    const codigo = lectura.trim();
    if (!codigo || ocupado) return;
    setLectura('');
    await enviar({ codigo, origen: 'lector' });
  };
  const leerCamara = useCallback((codigo) => enviar({ codigo: String(codigo).trim().slice(0, 64), origen: 'camara' }), [enviar]);

  if (loading && !estado) return <main aria-label="Estación" className="p-6"><p role="status">Consultando la tablet…</p></main>;
  if (error && !estado) return <main aria-label="Estación" className="p-6"><p role="alert" className="text-red-700">{describeError(error)}</p></main>;
  if (estado && !estado.registered) {
    return (
      <main aria-label="Estación" className="min-h-screen bg-background p-6">
        <h1 className="text-2xl font-semibold">Estación</h1>
        <p role="alert" className="mt-4 max-w-xl rounded-md border border-amber-400 bg-amber-50 p-4 text-base" data-testid="estacion-sin-registro">
          Esta tablet no está registrada en una estación. Un administrador la registra desde Configuración → Estaciones → Tablets, abriendo Configuración en esta misma tablet.
        </p>
      </main>
    );
  }

  return (
    <main aria-label="Estación" className="min-h-screen bg-background p-4 md:p-6" onClick={(e) => { if (e.target === e.currentTarget) enfocar(); }}>
      <header className="mb-4">
        <p className="text-sm text-slate-600">{estado?.device}</p>
        <h1 className="text-2xl font-semibold" data-testid="estacion-nombre">{estado?.station?.label}</h1>
      </header>
      <section aria-label="Técnico activo" className="mb-4 rounded-md border p-4">
        <p className="text-sm text-slate-600">Técnico</p>
        <p className="text-3xl font-bold" data-testid="estacion-tecnico">{estado?.technician ?? 'Escanee su gafete'}</p>
      </section>
      {!manual && (
        <form onSubmit={leerLector} className="mb-4 flex flex-wrap items-end gap-2">
          <label className="block grow text-sm">Lectura
            <input ref={campo} value={lectura} onChange={(e) => setLectura(e.target.value)} onBlur={enfocar} autoComplete="off" autoFocus
              maxLength={64} className="mt-1 block min-h-11 w-full rounded-md border px-3 text-base" data-testid="estacion-lectura" aria-describedby="estacion-ayuda" />
          </label>
          <Button type="submit" className="min-h-11" disabled={ocupado || !lectura.trim()}>Registrar</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setManual(true)}>Captura manual</Button>
          <p id="estacion-ayuda" className="w-full text-xs text-slate-600">Escanee el gafete y después la etiqueta de la UP: la primera lectura inicia, la segunda registra la salida.</p>
        </form>
      )}
      {manual && <div className="mb-4"><Manual alEnviar={enviar} ocupado={ocupado} alCerrar={() => { setManual(false); enfocar(); }} /></div>}
      {aviso && <p role="alert" className="mb-4 rounded-md border border-red-300 p-3 text-red-700">{aviso}</p>}
      <div className="mb-4"><Camara alLeer={leerCamara} ocupado={ocupado} /></div>
      <section aria-label="Lecturas recientes">
        <h2 className="mb-2 text-lg font-semibold">Últimas lecturas</h2>
        <Lecturas scans={estado?.scans ?? []} />
      </section>
    </main>
  );
}
