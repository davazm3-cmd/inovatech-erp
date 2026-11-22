import { Link } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import { useEntorno } from '@/lib/session';

// Aviso del entorno de DESARROLLO: lo que se ve son datos de ejemplo. En producción no aparece (el entorno lo informa la
// API: GET /api/v1/entorno y la sesión).
export default function AvisoEntorno() {
  if (useEntorno() !== 'desarrollo') return null;
  return (
    <div data-testid="aviso-entorno" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[12px] text-amber-950">
      <span className="inline-flex items-center gap-1.5 font-semibold"><FlaskConical className="h-3.5 w-3.5" /> Entorno de desarrollo</span>
      <span className="text-amber-900/80">Datos de ejemplo · no captures información real de pacientes ni clientes.</span>
      <Link to="/ordenes" className="ms-auto font-medium underline underline-offset-2">Captura de órdenes</Link>
    </div>
  );
}
