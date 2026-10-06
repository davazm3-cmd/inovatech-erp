import { Link } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';

// Aviso permanente del entorno: todo lo que se ve y se guarda es SINTÉTICO (ensayo local, sin datos reales).
export default function SyntheticBanner() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[12px] text-amber-950">
      <span className="inline-flex items-center gap-1.5 font-semibold"><FlaskConical className="h-3.5 w-3.5" /> Entorno local sintético</span>
      <span className="text-amber-900/80">Datos de ejemplo · no capture información real de pacientes ni clientes.</span>
      <Link to="/ordenes" className="ms-auto font-medium underline underline-offset-2">Captura de órdenes</Link>
    </div>
  );
}
