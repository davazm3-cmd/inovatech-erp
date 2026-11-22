import { Component, createElement } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Barrera de errores por módulo (David, 2026-11-22; ERP-PENDIENTES «Web · sin barrera de errores…», punto 1). Un fallo al
// dibujar una pantalla ya no tumba el portal completo con la pantalla en inglés de React Router: la barra de módulos y el resto
// siguen funcionando y la parte que falló muestra un aviso en español con «Reintentar», que la vuelve a dibujar.
// Solo atrapa fallos al dibujar (no los de un clic ni los de una consulta, que ya se avisan en su pantalla). Cuando cambia
// `reinicio` (el módulo en DashboardPage, la dirección en App) se olvida el fallo y se vuelve a dibujar; no usa `key` para no
// desmontar lo que está sano (p. ej. Captura al pasar de /ordenes a /ordenes/:id).
// La descarga fallida de una parte no llega aquí: la atiende lazySegura (lib/recargaSegura.js) con su propio aviso.
export default class BarreraErrores extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reintentar = () => this.setState({ error: null });
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.reinicio !== this.props.reinicio) this.reintentar();
  }

  componentDidCatch(error, info) {
    console.error(`[portal] Falló al mostrarse: ${this.props.nombre ?? 'pantalla'}`, error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return createElement(AvisoFallo, { nombre: this.props.nombre, pantallaCompleta: this.props.pantallaCompleta, onReintentar: this.reintentar });
  }
}

function AvisoFallo({ nombre, pantallaCompleta, onReintentar }) {
  return (
    <div role="alert" data-testid="barrera-error"
      className={pantallaCompleta ? 'flex min-h-screen items-center justify-center p-4' : 'flex flex-1 items-center justify-center p-4'}>
      <div className="max-w-md space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0" /> No se pudo mostrar {nombre ?? 'esta pantalla'}</p>
        <p className="text-xs leading-relaxed">
          Ocurrió un error al dibujarla. {pantallaCompleta ? '' : 'El resto del portal sigue funcionando. '}
          Puedes reintentar; si se repite, avisa al administrador del laboratorio y di qué estabas haciendo.
        </p>
        <Button size="sm" variant="outline" className="h-7 gap-1.5" onClick={onReintentar} data-testid="barrera-reintentar">
          <RefreshCw className="h-3.5 w-3.5" /> Reintentar
        </Button>
      </div>
    </div>
  );
}
