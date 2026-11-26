import ReactDOM from 'react-dom/client';
import App from '@/App';
import '@/index.css';
import { instalarSalidaSesion } from '@/lib/salidaSesion';
import { instalarDetectorCambios } from '@/lib/recargaSegura';

instalarSalidaSesion();
instalarDetectorCambios();

ReactDOM.createRoot(document.getElementById('root')).render(
	<App />
);
