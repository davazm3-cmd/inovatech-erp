import { useEffect, useState } from 'react';
import { tiempoRelativo } from '@/components/inteligencia/shared';

// Hora de la foto compartida con que respondió el servidor (P7 frescura): «Actualizado hace X», revisado cada 30 s.
export default function ActualizadoHace({ iso, className }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { setAhora(Date.now()); }, [iso]);
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  if (!iso) return null;
  return (
    <p className={className} data-testid="actualizado-hace" title={new Date(iso).toLocaleString('es-MX')}>
      Actualizado {tiempoRelativo(iso, ahora)}
    </p>
  );
}
