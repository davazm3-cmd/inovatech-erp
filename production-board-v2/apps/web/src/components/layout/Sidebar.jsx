import ContextualSidebar from './ContextualSidebar';

export function ToothMark({ className }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 4.6c-1.6-1.2-3.6-1.8-5.3-1.2C4.6 4.1 3.7 6 4.1 8.2c.4 2 1.2 3.7 1.6 5.6.3 1.7.5 3.5 1 5.1.3.9 1.5 1 1.9.1.7-1.6.7-3.6 1.3-5.2.2-.7 1-.7 1.2 0 .6 1.6.6 3.6 1.3 5.2.4.9 1.6.8 1.9-.1.5-1.6.7-3.4 1-5.1.4-1.9 1.2-3.6 1.6-5.6.4-2.2-.5-4.1-2.6-4.8-1.7-.6-3.7 0-5.3 1.2Z" />
    </svg>
  );
}

// Contenido del sidebar contextual (compartido por el aside fijo y el Sheet móvil).
export function SidebarContent(props) {
  return <ContextualSidebar {...props} />;
}

export default function Sidebar(props) {
  return (
    // H-108: región complementaria con nombre (el contenido principal es <main id="contenido"> en DashboardPage).
    <aside className="hidden w-64 shrink-0 border-r lg:block" aria-label="Resumen del laboratorio">
      <ContextualSidebar {...props} />
    </aside>
  );
}
