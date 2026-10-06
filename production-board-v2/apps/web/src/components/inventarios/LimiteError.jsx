import { Component } from 'react';
import { ErrorState } from '@/components/produccion/StateViews';

// Aísla una vista de otro módulo montada dentro de Inventarios (Equipos y mantenimiento): si falla, el resto del
// módulo sigue operando y se informa el motivo en lugar de dejar la pantalla en blanco.
export default class LimiteError extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <ErrorState title={this.props.titulo || 'Vista no disponible'} description={this.props.descripcion || String(this.state.error?.message || this.state.error)} />;
    }
    return this.props.children;
  }
}
