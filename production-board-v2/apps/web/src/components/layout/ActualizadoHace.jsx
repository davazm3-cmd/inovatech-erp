import { useEffect, useState } from 'react';
import { tiempoRelativo } from '@/components/inteligencia/shared';
import { segundosRelativos } from '@/lib/format';
import { fechaHora } from '@/lib/fechas';

// Hora de la foto compartida con que respondió el servidor (P7 frescura): «Actualizado hace X».
// `segundos` (listas de LIS-30, David 2026-11-20: foto de hasta 30 s): cuenta en segundos durante el primer minuto y se
// revisa cada 5 s; sin él, en minutos y cada 30 s, como en el panel y los reportes.
export default function ActualizadoHace({ iso, className, segundos = false }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { setAhora(Date.now()); }, [iso]);
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), segundos ? 5000 : 30000);
    return () => clearInterval(t);
  }, [segundos]);
  if (!iso) return null;
  return (
    <p className={className} data-testid="actualizado-hace" title={fechaHora(iso)}>
      Actualizado {(segundos && segundosRelativos(iso, ahora)) || tiempoRelativo(iso, ahora)}
    </p>
  );
}
