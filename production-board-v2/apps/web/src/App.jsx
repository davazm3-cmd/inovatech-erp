import { Route, createBrowserRouter, createRoutesFromElements, RouterProvider, Outlet } from 'react-router-dom';
import { Toaster } from 'sonner';
import ScrollToTop from './components/ScrollToTop';
import DashboardPage from './pages/DashboardPage';
import AltaLocalPage from './pages/AltaLocalPage';
import CapturaOrdenPage from './pages/CapturaOrdenPage';
import BandejaPorAceptarPage from './pages/BandejaPorAceptarPage';
import RecepcionLocalPage from './pages/RecepcionLocalPage';
import CuarentenaPage from './pages/CuarentenaPage';
import { SessionProvider } from './lib/session';
import LoginGate from './components/auth/LoginGate';

// Tablero del laboratorio: exige sesión (OIDC) antes de mostrar cualquier dato.
const Tablero = () => (
    <SessionProvider>
        <LoginGate>
            <DashboardPage />
        </LoginGate>
    </SessionProvider>
);

const Bandeja = () => <SessionProvider><LoginGate><BandejaPorAceptarPage /></LoginGate></SessionProvider>;
const Captura = () => <SessionProvider><LoginGate><CapturaOrdenPage /></LoginGate></SessionProvider>;

// Data router: supports the capture page's SPA blocker without changing route authority.
const Layout = () => <><ScrollToTop /><Outlet /><Toaster position="bottom-right" richColors closeButton /></>;
const router = createBrowserRouter(createRoutesFromElements(
    <Route element={<Layout />}>
                <Route path="/captura/por-aceptar" element={<Bandeja />} />
                <Route path="/captura/ordenes" element={<Captura />} />
                <Route path="/captura/ordenes/:id" element={<Captura />} />
                <Route path="/ordenes" element={<AltaLocalPage />} />
                <Route path="/ordenes/orders/:id" element={<AltaLocalPage />} />
                <Route path="/alta-local" element={<AltaLocalPage />} />
                <Route path="/inventario/recepcion" element={<RecepcionLocalPage />} />
                <Route path="/inventario/cuarentena" element={<CuarentenaPage />} />
                <Route path="/inventario/cuarentena/:eventId" element={<CuarentenaPage />} />
                <Route path="/alta-local/orders/:id" element={<AltaLocalPage />} />
                <Route path="/" element={<Tablero />} />
                <Route path="*" element={<Tablero />} />
    </Route>
));
function App() { return <RouterProvider router={router} />; }

export default App;
