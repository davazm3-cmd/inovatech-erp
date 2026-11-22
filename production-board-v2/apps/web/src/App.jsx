import { Route, createBrowserRouter, createRoutesFromElements, RouterProvider, Outlet } from 'react-router-dom';
import { Toaster } from 'sonner';
import ScrollToTop from './components/ScrollToTop';
import { Suspense } from 'react';
import { lazySegura as lazy } from './lib/recargaSegura';
import AvisoParteNoCargada from './components/AvisoParteNoCargada';
import { Loader2 } from 'lucide-react';
import { RedirigirAOrdenes } from './pages/RedirigirAOrdenes';
// Hoja de ruta, fila 28: cada pantalla se descarga al abrirla, no todas en el primer paquete.
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const OrdenesCapturaPage = lazy(() => import('./pages/OrdenesCapturaPage'));
const BandejaPorAceptarPage = lazy(() => import('./pages/BandejaPorAceptarPage'));
const RecepcionLocalPage = lazy(() => import('./pages/RecepcionLocalPage'));
const CuarentenaPage = lazy(() => import('./pages/CuarentenaPage'));
const EstacionPage = lazy(() => import('./pages/EstacionPage'));
const Cargando = () => (
    <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
    </div>
);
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
const Layout = () => <><ScrollToTop /><Suspense fallback={<Cargando />}><Outlet /></Suspense><Toaster position="bottom-right" richColors closeButton /><AvisoParteNoCargada /></>;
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
