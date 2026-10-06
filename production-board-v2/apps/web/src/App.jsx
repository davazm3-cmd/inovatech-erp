import React from 'react';
import { Route, Routes, BrowserRouter as Router } from 'react-router-dom';
import { Toaster } from 'sonner';
import ScrollToTop from './components/ScrollToTop';
import DashboardPage from './pages/DashboardPage';
import AltaLocalPage from './pages/AltaLocalPage';
import DentalPreviewPage from './pages/DentalPreviewPage';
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

function App() {
    return (
        <Router>
            <ScrollToTop />
            <Routes>
                <Route path="/captura-dental-preview" element={<DentalPreviewPage />} />
                <Route path="/ordenes" element={<AltaLocalPage />} />
                <Route path="/ordenes/orders/:id" element={<AltaLocalPage />} />
                <Route path="/alta-local" element={<AltaLocalPage />} />
                <Route path="/inventario/recepcion" element={<RecepcionLocalPage />} />
                <Route path="/inventario/cuarentena" element={<CuarentenaPage />} />
                <Route path="/inventario/cuarentena/:eventId" element={<CuarentenaPage />} />
                <Route path="/alta-local/orders/:id" element={<AltaLocalPage />} />
                <Route path="/" element={<Tablero />} />
                <Route path="*" element={<Tablero />} />
            </Routes>
            <Toaster position="bottom-right" richColors closeButton />
        </Router>
    );
}

export default App;
