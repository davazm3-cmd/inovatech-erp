import { ClipboardList } from 'lucide-react';
import { cn } from '@/lib/utils';

// Recuadro de «datos que solo puede dar el laboratorio» (requisito de David, 2026-10-04). Toda pantalla que depende de esos
// datos dice qué falta, quién lo aporta y qué pasa mientras no esté, para que nadie se extrañe de que no haya nada precargado.
export const AvisoDatosLaboratorio = ({ children, mientras, titulo = 'Datos que da el laboratorio', className, testId = 'aviso-datos-laboratorio' }) => (
  <div role="note" data-testid={testId}
    className={cn('flex items-start gap-2 rounded-lg border border-violet-200 bg-violet-50/70 px-3 py-2 text-[11px] leading-relaxed text-violet-900', className)}>
    <ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <div className="min-w-0 flex-1">
      <p className="font-semibold">{titulo}</p>
      <p>{children} No vienen precargados: los captura el laboratorio (en una instalación de prueba pueden verse ejemplos).</p>
      {mientras && <p className="mt-0.5">Mientras falten: {mientras}</p>}
    </div>
  </div>
);

export default AvisoDatosLaboratorio;
