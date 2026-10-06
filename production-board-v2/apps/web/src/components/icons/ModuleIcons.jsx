import { forwardRef } from 'react';

const baseSvgProps = (size, strokeWidth, className, props, ref) => ({
  ref,
  xmlns: 'http://www.w3.org/2000/svg',
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  className,
  'aria-hidden': 'true',
  ...props,
});

/** Clipboard with centered tooth + list lines — Órdenes de trabajo */
export const OrdenesIcon = forwardRef(function OrdenesIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      {/* Board body */}
      <rect x="4.5" y="4.25" width="12.25" height="16.5" rx="2.35" />
      {/* Clip / binder */}
      <path d="M8.35 2.85h4.55c.85 0 1.55.7 1.55 1.55v.95H6.8v-.95c0-.85.7-1.55 1.55-1.55Z" />
      <path d="M10.1 3.55h1.05a.55.55 0 0 1 .55.55v.55h-2.15v-.55a.55.55 0 0 1 .55-.55Z" />
      {/* Centered tooth */}
      <path d="M10.62 8.35c1.05 0 1.9.88 1.9 1.98 0 .58-.2 1.08-.55 1.52l-.48.62c-.18.24-.28.5-.28.78v1.55c0 .38-.3.68-.68.68h-.1c-.38 0-.68-.3-.68-.68v-1.55c0-.28-.1-.54-.28-.78l-.48-.62c-.35-.44-.55-.94-.55-1.52 0-1.1.85-1.98 1.9-1.98Z" />
      {/* List lines to the right of board */}
      <path d="M18.35 9.35h3.15M18.35 12.15h3.15M18.35 14.95h2.15" />
    </svg>
  );
});

/** Gear with tooth center — Producción */
export const ProduccionIcon = forwardRef(function ProduccionIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <path d="M12 3.2 13.15 5.1l2.15-.35.95 1.95 2 .95-.35 2.15L19.8 12l-1.9 1.15.35 2.15-2 .95-.95 1.95-2.15-.35L12 20.8l-1.15-1.9-2.15.35-.95-1.95-2-.95.35-2.15L3.2 12l1.9-1.15-.35-2.15 2-.95.95-1.95 2.15.35L12 3.2Z" />
      <circle cx="12" cy="12" r="3.15" />
      {/* Inner tooth hint */}
      <path d="M11.15 10.55c0-.55.4-1 1-1s1 .45 1 1c0 .28-.1.5-.28.72l-.27.35c-.1.14-.15.28-.15.42v.55c0 .2-.15.35-.35.35s-.35-.15-.35-.35v-.55c0-.14-.05-.28-.15-.42l-.27-.35c-.18-.22-.28-.44-.28-.72Z" />
    </svg>
  );
});

/** Shield with check — Calidad */
export const CalidadIcon = forwardRef(function CalidadIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <path d="M12 3.25 5.5 5.75v5.2c0 4.05 2.75 7.45 6.5 8.8 3.75-1.35 6.5-4.75 6.5-8.8v-5.2L12 3.25Z" />
      <path d="m8.75 12 2.2 2.2 4.3-4.45" />
    </svg>
  );
});

/** Dental handpiece + explorer — Equipos */
export const EquiposIcon = forwardRef(function EquiposIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      {/* Handpiece body */}
      <path d="M7.2 4.5c0-.55.45-1 1-1h1.1c.55 0 1 .45 1 1v9.2c0 .7-.45 1.3-1.1 1.5l-.9.25c-.7.2-1.2-.3-1.2-1V4.5Z" />
      <path d="M8.25 15.45v2.8c0 .55.35 1 .85 1.2l.9.35" />
      <path d="M7.2 7.2h3.1M7.2 9.6h3.1" />
      {/* Explorer / probe */}
      <path d="M14.2 4.8c0-.4.35-.75.8-.75h.9c.4 0 .75.35.75.75v8.4l1.35 2.1c.25.4.2.9-.15 1.2l-.55.45" />
      <path d="M14.2 8.2h2.45M14.2 10.6h2.45" />
      {/* Mirror / second tool tip */}
      <path d="M18.6 5.2v7.8c0 .35.15.7.4.95l.7.7" />
    </svg>
  );
});

/** Package with motion lines — Logística */
export const LogisticaIcon = forwardRef(function LogisticaIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      {/* Motion lines */}
      <path d="M3.5 9.5h2.8M3.5 12h2.2M3.5 14.5h2.8" />
      {/* Cube / package */}
      <path d="M9.5 8.2 14 5.8l4.5 2.4v7.2L14 18.2l-4.5-2.4V8.2Z" />
      <path d="M9.5 8.2 14 10.6l4.5-2.4" />
      <path d="M14 10.6v7.6" />
      {/* Accent face highlight */}
      <path d="M16.2 12.2v3.2" opacity="0.85" />
    </svg>
  );
});

/** Warehouse shelves with boxes — Inventarios */
export const InventariosIcon = forwardRef(function InventariosIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      {/* Shelf frame */}
      <path d="M5 5.5v13.5M19 5.5v13.5" />
      <path d="M5 10h14M5 15h14M5 19h14" />
      {/* Top shelf boxes */}
      <rect x="7" y="6.2" width="3.2" height="3" rx="0.4" />
      <rect x="11.4" y="6.2" width="3.2" height="3" rx="0.4" />
      {/* Middle shelf boxes */}
      <rect x="7" y="11.2" width="3.2" height="3" rx="0.4" />
      <rect x="13.8" y="11.2" width="3.2" height="3" rx="0.4" />
    </svg>
  );
});

/** Bars + dollar coin — Finanzas */
export const FinanzasIcon = forwardRef(function FinanzasIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <path d="M5 16.5v3" />
      <path d="M8.5 13v6.5" />
      <path d="M12 9v10.5" />
      <path d="M15.5 11.5v8" />
      <circle cx="18.2" cy="7.2" r="3.1" />
      <path d="M18.2 5.55v3.3M17.15 6.35c.3-.35.7-.55 1.15-.55.85 0 1.4.5 1.4 1.15 0 .7-.55 1.05-1.4 1.25-.85.2-1.4.55-1.4 1.25 0 .7.6 1.2 1.5 1.2.5 0 .95-.2 1.25-.55" />
    </svg>
  );
});

/** Chart bars + trend — Inteligencia de Negocios */
export const InteligenciaIcon = forwardRef(function InteligenciaIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <path d="M4.5 19.5h15" />
      <path d="M7 16.5v-4" />
      <path d="M12 16.5v-7" />
      <path d="M17 16.5V8" />
      <path d="M5.5 10.5 10 7.5l3.5 2.5 5-5" />
      <path d="M16.5 5h2.5v2.5" />
    </svg>
  );
});

/** Tooth with care mark — Dentistas */
export const DentistasIcon = forwardRef(function DentistasIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <path d="M12 4.2c2.35 0 4.25 1.85 4.25 4.15 0 1.15-.4 2.1-1.05 3.05l-1.15 1.55c-.4.55-.6 1.1-.6 1.7v3.1c0 .7-.55 1.25-1.25 1.25h-.4c-.7 0-1.25-.55-1.25-1.25v-3.1c0-.6-.2-1.15-.6-1.7l-1.15-1.55C8.15 10.45 7.75 9.5 7.75 8.35 7.75 6.05 9.65 4.2 12 4.2Z" />
      <path d="M10.2 8.1c.45-.55 1.05-.85 1.8-.85" />
    </svg>
  );
});

/** Sliders / gear settings — Configuración */
export const ConfiguracionIcon = forwardRef(function ConfiguracionIcon(
  { className, size = 24, strokeWidth = 1.75, ...props },
  ref
) {
  return (
    <svg {...baseSvgProps(size, strokeWidth, className, props, ref)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.75v2.4M12 18.85v2.4M2.75 12h2.4M18.85 12h2.4" />
      <path d="m5.4 5.4 1.7 1.7M16.9 16.9l1.7 1.7M5.4 18.6l1.7-1.7M16.9 7.1l1.7-1.7" />
      <circle cx="12" cy="12" r="7.25" />
    </svg>
  );
});
