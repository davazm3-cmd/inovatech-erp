import { useRef, useState } from 'react';
import { FileUp, Download, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { consultaPost, download, describeError } from '@/lib/api';
import { useCommand } from '@/lib/useApi';

// ARR-06 (docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md §2): los dentistas existentes vienen en un Excel y el ERP lo
// importa. El servidor filtra el archivo antes de leerlo (solo .xlsx sin macros, fórmulas, vínculos ni objetos) y la carga
// entra completa o no entra. Sin valores de fábrica: lo que el archivo no trae queda vacío.
const MAX_BYTES = 5 * 1024 * 1024;
const aBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export default function ImportarDentistas() {
  const { run, busy } = useCommand();
  const entrada = useRef(null);
  const [archivo, setArchivo] = useState(null);
  const [validacion, setValidacion] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [validando, setValidando] = useState(false);

  const elegir = async (file) => {
    setValidacion(null); setError(''); setAviso('');
    if (!file) { setArchivo(null); return; }
    if (file.size > MAX_BYTES) { setArchivo(null); setError('El archivo excede 5 MB: divídelo en varias cargas.'); return; }
    setArchivo({ nombre: file.name, base64: aBase64(await file.arrayBuffer()) });
  };
  const cuerpo = () => ({ file_name: archivo.nombre, contenido_base64: archivo.base64 });
  const plantilla = async () => {
    setError('');
    try { await download('/dentistas/doctores/importacion/plantilla', 'plantilla-dentistas.xlsx'); } catch (e) { setError(describeError(e)); }
  };
  const validar = async () => {
    setValidando(true); setError(''); setAviso('');
    try { setValidacion(await consultaPost('/dentistas/doctores/importacion/validacion', cuerpo())); } catch (e) { setValidacion(null); setError(describeError(e)); }
    setValidando(false);
  };
  const cargar = async () => {
    const r = await run('/dentistas/doctores/importacion', cuerpo(), { onError: (e) => setError(describeError(e)) });
    if (r) { setAviso(`Se importaron ${r.creados} dentistas.`); setArchivo(null); setValidacion(null); if (entrada.current) entrada.current.value = ''; }
  };
  const listo = validacion && validacion.general_errors.length === 0;

  return (
    <section className="grid gap-3 py-3 text-xs" aria-label="Importar dentistas desde Excel" data-testid="importar-dentistas">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-prose text-[11px] text-muted-foreground">
          Suba un libro de Excel (.xlsx) con un dentista por fila. Primero se revisa el archivo y cada fila sin registrar nada; la carga entra completa o no entra.
          No se aceptan archivos con macros (.xlsm), formato antiguo (.xls), fórmulas, vínculos externos ni objetos incrustados.
        </p>
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={plantilla} data-testid="importar-dentistas-plantilla">
          <Download className="mr-1 h-3.5 w-3.5" />Plantilla Excel
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 text-xs" onClick={() => entrada.current?.click()}>
          <FileUp className="mr-1 h-3.5 w-3.5" />Elegir archivo
        </Button>
        <span className="truncate text-muted-foreground" data-testid="importar-dentistas-nombre">{archivo ? archivo.nombre : 'Ningún archivo elegido'}</span>
        <input ref={entrada} type="file" className="hidden" aria-label="Archivo de Excel"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-testid="importar-dentistas-archivo"
          onChange={(e) => elegir(e.target.files?.[0])} />
      </div>
      {error && <p className="text-[11px] text-red-700" role="alert" data-testid="importar-dentistas-error">{error}</p>}
      {aviso && <p className="text-[11px] text-emerald-700" role="status" data-testid="importar-dentistas-aviso">{aviso}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="h-8 text-xs" disabled={!archivo || validando} onClick={validar} data-testid="importar-dentistas-validar">
          {validando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <FileUp className="mr-1 h-3.5 w-3.5" />}Validar
        </Button>
        <Button size="sm" className="h-8 text-xs" disabled={!listo || validacion.summary.with_errors > 0 || busy} onClick={cargar} data-testid="importar-dentistas-cargar">
          {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Confirmar importación{listo ? ` de ${validacion.summary.lines} dentistas` : ''}
        </Button>
      </div>
      {validacion && (
        <div className="grid gap-2" data-testid="importar-dentistas-resultado">
          {validacion.general_errors.map((e) => <p key={e} className="text-[11px] text-red-700">{e}</p>)}
          {listo && (
            <>
              <p className="text-[11px]" data-testid="importar-dentistas-resumen">
                {validacion.summary.lines} dentistas · <span className={validacion.summary.with_errors ? 'font-semibold text-red-700' : 'text-emerald-700'}>{validacion.summary.with_errors} con errores</span>
              </p>
              <div className="max-h-[360px] overflow-y-auto rounded-md border">
                <table className="w-full text-left text-[11px]">
                  <thead><tr className="border-b"><th className="p-2">Fila</th><th className="p-2">Nombre</th><th className="p-2">Clínicas</th><th className="p-2">Resultado</th></tr></thead>
                  <tbody>{validacion.lines.map((l) => (
                    <tr key={l.line} className="border-b last:border-b-0" data-testid="importar-dentistas-linea" data-estado={l.errors.length ? 'error' : 'ok'}>
                      <td className="p-2">{l.line}</td><td className="p-2">{l.nombre || '—'}</td><td className="p-2">{l.independiente ? 'Independiente' : (l.clinicas?.length ? l.clinicas.join('; ') : '—')}</td>
                      <td className="p-2">{l.errors.length
                        ? <span className="inline-flex items-center gap-1 text-red-700"><XCircle className="h-3.5 w-3.5" />{l.errors.join(' ')}</span>
                        : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />{l.ejemplo ? 'Ejemplo' : 'Lista'}</span>}
                        {l.warnings?.length > 0 && <span className="block text-amber-700" data-testid="importar-dentistas-advertencia">{l.warnings.join(' ')}</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
