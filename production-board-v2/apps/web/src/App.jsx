import { Route, createBrowserRouter, createRoutesFromElements, RouterProvider, Outlet } from 'react-router-dom';
import { Toaster } from 'sonner';
import ScrollToTop from './components/ScrollToTop';
import DashboardPage from './pages/DashboardPage';
import OrdenesCapturaPage, { RedirigirAOrdenes } from './pages/OrdenesCapturaPage';
import BandejaPorAceptarPage from './pages/BandejaPorAceptarPage';
import RecepcionLocalPage from './pages/RecepcionLocalPage';
import CuarentenaPage from './pages/CuarentenaPage';
import EstacionPage from './pages/EstacionPage';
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
const Estacion = () => <SessionProvider><LoginGate><EstacionPage /></LoginGate></SessionProvider>;
// /ordenes es la Captura de orden; la antigua alta local se retiró (2026-10-18) y sus direcciones llevan aquí.
const Ordenes = ({ seguimiento = false }) => <SessionProvider><LoginGate><OrdenesCapturaPage seguimiento={seguimiento} /></LoginGate></SessionProvider>;

// Data router: supports the capture page's SPA blocker without changing route authority.
const Layout = () => <><ScrollToTop /><Outlet /><Toaster position="bottom-right" richColors closeButton /></>;
const router = createBrowserRouter(createRoutesFromElements(
    <Route element={<Layout />}>
                <Route path="/captura/por-aceptar" element={<Bandeja />} />
                <Route path="/ordenes" element={<Ordenes />} />
                <Route path="/ordenes/:id" element={<Ordenes />} />
                <Route path="/ordenes/orders/:id" element={<Ordenes seguimiento />} />
                <Route path="/captura/ordenes" element={<RedirigirAOrdenes />} />
                <Route path="/captura/ordenes/:id" element={<RedirigirAOrdenes />} />
                <Route path="/alta-local" element={<RedirigirAOrdenes />} />
                <Route path="/alta-local/orders/:id" element={<RedirigirAOrdenes seguimiento />} />
                <Route path="/inventario/recepcion" element={<RecepcionLocalPage />} />
                <Route path="/inventario/cuarentena" element={<CuarentenaPage />} />
                <Route path="/inventario/cuarentena/:eventId" element={<CuarentenaPage />} />
                <Route path="/estacion" element={<Estacion />} />
                <Route path="/" element={<Tablero />} />
                <Route path="*" element={<Tablero />} />
    </Route>
));
function App() { return <RouterProvider router={router} />; }

export default App;
