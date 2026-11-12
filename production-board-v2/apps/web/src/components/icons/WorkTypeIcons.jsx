import { useId } from 'react';

/** Soft 3D-style dental product icons for Kanban order cards */

const base = {
  width: 40,
  height: 40,
  viewBox: '0 0 40 40',
  fill: 'none',
  xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': true,
};

export function CrownIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="10" ry="2.2" fill="#94A3B8" opacity="0.25" />
      <path
        d="M12.5 14c0-4.2 3.2-7.5 7.5-7.5s7.5 3.3 7.5 7.5c0 1.4-.3 2.7-.8 3.9l-1.4 8.6c-.2 1.3-1.3 2.2-2.6 2.2h-5.4c-1.3 0-2.4-.9-2.6-2.2l-1.4-8.6c-.5-1.2-.8-2.5-.8-3.9z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.8"
      />
      <path d="M15.2 15.5c.4-2.8 2.3-4.8 4.8-4.8" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
      <path d="M17 28.5h6" stroke="#94A3B8" strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
      <defs>
        <linearGradient id={id} x1="20" y1="6" x2="20" y2="34" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8FAFC" />
          <stop offset="0.55" stopColor="#E2E8F0" />
          <stop offset="1" stopColor="#CBD5E1" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function VeneerIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="9" ry="2" fill="#94A3B8" opacity="0.22" />
      <path
        d="M14 10.5c0-2.5 2.5-4.5 6-4.5s6 2 6 4.5c0 1-.2 1.9-.6 2.7l-1.2 9.2c-.15 1.1-1.1 1.9-2.2 1.9h-4c-1.1 0-2.05-.8-2.2-1.9l-1.2-9.2c-.4-.8-.6-1.7-.6-2.7z"
        fill={`url(#${id})`}
        stroke="#BAE6FD"
        strokeWidth="0.8"
      />
      <path d="M16.5 12c.3-1.8 1.8-3.1 3.5-3.1" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity="0.75" />
      <path d="M18 26h4" stroke="#7DD3FC" strokeWidth="1" strokeLinecap="round" opacity="0.55" />
      <defs>
        <linearGradient id={id} x1="20" y1="6" x2="20" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F0F9FF" />
          <stop offset="1" stopColor="#E0F2FE" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function BridgeIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="12" ry="2" fill="#94A3B8" opacity="0.22" />
      <path
        d="M6.5 14c0-3.2 2.4-5.8 5.5-5.8 1.8 0 3.4.9 4.4 2.2.9-1.3 2.5-2.2 4.3-2.2 1.8 0 3.4.9 4.3 2.2 1-1.3 2.6-2.2 4.4-2.2 3.1 0 5.5 2.6 5.5 5.8 0 1.1-.2 2.1-.6 3l-1 6.2c-.2 1.1-1.1 1.9-2.2 1.9h-3.2c-.9 0-1.7-.6-2-1.4l-.6-2.2c-.2-.6-.8-1-1.4-1h-1.6c-.6 0-1.2.4-1.4 1l-.6 2.2c-.3.8-1.1 1.4-2 1.4H9.3c-1.1 0-2-.8-2.2-1.9l-1-6.2c-.4-.9-.6-1.9-.6-3z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.7"
      />
      <path
        d="M10 13.5c.3-1.6 1.5-2.8 3-2.8M19 11.2c.2-1 1-1.7 2-1.7M28 13.5c-.3-1.6-1.5-2.8-3-2.8"
        stroke="#fff"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.65"
      />
      <defs>
        <linearGradient id={id} x1="20" y1="8" x2="20" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8FAFC" />
          <stop offset="1" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DentureIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="11" ry="2.2" fill="#94A3B8" opacity="0.22" />
      <path
        d="M8 18c0-5.5 5.4-10 12-10s12 4.5 12 10c0 1.2-.3 2.3-.8 3.3-1.2 2.4-3.2 4.2-5.7 5.2-.8.3-1.5-.3-1.5-1.2v-2.8c0-.6-.4-1.1-1-1.1h-6c-.6 0-1 .5-1 1.1v2.8c0 .9-.7 1.5-1.5 1.2-2.5-1-4.5-2.8-5.7-5.2C8.3 20.3 8 19.2 8 18z"
        fill={`url(#${id})`}
        stroke="#F9A8D4"
        strokeWidth="0.7"
      />
      <path d="M12.5 16.5c.5-2.8 3.5-5 7.5-5s7 2.2 7.5 5" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity="0.55" />
      <path
        d="M13 17.2c0-1.4.9-2.4 2-2.4s2 1 2 2.4v3.2c0 .5-.4.9-.9.9h-2.2c-.5 0-.9-.4-.9-.9v-3.2z"
        fill="#F8FAFC"
        stroke="#E2E8F0"
        strokeWidth="0.5"
      />
      <path
        d="M18 16.5c0-1.5 1-2.6 2-2.6s2 1.1 2 2.6v3.5c0 .5-.4.9-.9.9h-2.2c-.5 0-.9-.4-.9-.9v-3.5z"
        fill="#F8FAFC"
        stroke="#E2E8F0"
        strokeWidth="0.5"
      />
      <path
        d="M23 17.2c0-1.4.9-2.4 2-2.4s2 1 2 2.4v3.2c0 .5-.4.9-.9.9h-2.2c-.5 0-.9-.4-.9-.9v-3.2z"
        fill="#F8FAFC"
        stroke="#E2E8F0"
        strokeWidth="0.5"
      />
      <defs>
        <linearGradient id={id} x1="20" y1="8" x2="20" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FCE7F3" />
          <stop offset="1" stopColor="#FBCFE8" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function PartialDentureIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="11" ry="2" fill="#94A3B8" opacity="0.2" />
      <path d="M9 20c1.5-5 5.5-8.5 11-8.5 4.2 0 7.8 2 9.8 5.2" stroke="#94A3B8" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M9 20c.8 2.5 2.5 4.5 4.8 5.8" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <path
        d="M14 16.5c0-1.5 1.1-2.6 2.4-2.6 1.3 0 2.4 1.1 2.4 2.6v4c0 .55-.45 1-1 1h-2.8c-.55 0-1-.45-1-1v-4z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.6"
      />
      <path
        d="M19.5 15.8c0-1.6 1.2-2.8 2.6-2.8 1.4 0 2.6 1.2 2.6 2.8v4.4c0 .55-.45 1-1 1h-3.2c-.55 0-1-.45-1-1v-4.4z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.6"
      />
      <path
        d="M25.5 16.8c0-1.3 1-2.3 2.2-2.3 1.2 0 2.2 1 2.2 2.3v3.4c0 .5-.4.9-.9.9h-2.6c-.5 0-.9-.4-.9-.9v-3.4z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.6"
      />
      <defs>
        <linearGradient id={id} x1="20" y1="12" x2="20" y2="26" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function ImplantIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="8" ry="1.8" fill="#94A3B8" opacity="0.22" />
      <path
        d="M14.5 11c0-3 2.4-5.5 5.5-5.5s5.5 2.5 5.5 5.5c0 .9-.2 1.7-.5 2.5l-.8 4.2c-.15.8-.85 1.4-1.7 1.4h-5c-.85 0-1.55-.6-1.7-1.4l-.8-4.2c-.3-.8-.5-1.6-.5-2.5z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.7"
      />
      <path d="M16.5 11.5c.3-1.8 1.6-3.1 3.5-3.1" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <rect x="17.2" y="18.5" width="5.6" height="3.2" rx="0.8" fill="#A8A29E" stroke="#78716C" strokeWidth="0.5" />
      <path
        d="M16.5 22h7c.4 0 .7.3.7.7v1.1c0 .2-.1.4-.2.5l-2.5 2.8c-.3.35-.8.55-1.3.55h-1.4c-.5 0-1-.2-1.3-.55l-2.5-2.8c-.1-.1-.2-.3-.2-.5v-1.1c0-.4.3-.7.7-.7z"
        fill="#D6D3D1"
        stroke="#A8A29E"
        strokeWidth="0.5"
      />
      <path d="M17.2 24.2h5.6M17.5 25.6h5M18 27h4" stroke="#A8A29E" strokeWidth="0.7" strokeLinecap="round" />
      <path d="M18.2 28.5c0 0 .8 2.5 1.8 2.5s1.8-2.5 1.8-2.5" stroke="#A8A29E" strokeWidth="1.2" strokeLinecap="round" fill="none" />
      <defs>
        <linearGradient id={id} x1="20" y1="5" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8FAFC" />
          <stop offset="1" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function ImplantBarIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="12" ry="2" fill="#94A3B8" opacity="0.2" />
      <rect x="6" y="14" width="28" height="5" rx="2" fill={`url(#${id})`} stroke="#A8A29E" strokeWidth="0.6" />
      <circle cx="11" cy="16.5" r="2.2" fill="#E7E5E4" stroke="#78716C" strokeWidth="0.5" />
      <circle cx="20" cy="16.5" r="2.2" fill="#E7E5E4" stroke="#78716C" strokeWidth="0.5" />
      <circle cx="29" cy="16.5" r="2.2" fill="#E7E5E4" stroke="#78716C" strokeWidth="0.5" />
      <path d="M11 18.8v6M20 18.8v6M29 18.8v6" stroke="#A8A29E" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M11 25.5c0 0 .5 2 1.2 2s1.2-2 1.2-2M8.6 25.5c0 0 .5 2 1.2 2M20 25.5c0 0 .5 2 1.2 2s1.2-2 1.2-2M17.6 25.5c0 0 .5 2 1.2 2M29 25.5c0 0 .5 2 1.2 2s1.2-2 1.2-2M26.6 25.5c0 0 .5 2 1.2 2"
        stroke="#A8A29E"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <defs>
        <linearGradient id={id} x1="6" y1="16.5" x2="34" y2="16.5" gradientUnits="userSpaceOnUse">
          <stop stopColor="#E7E5E4" />
          <stop offset="0.5" stopColor="#D6D3D1" />
          <stop offset="1" stopColor="#E7E5E4" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function ModelIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="11" ry="2" fill="#94A3B8" opacity="0.2" />
      <path
        d="M10 26c0-1 0.5-2 1.5-2.5L18 8.5c.8-1.8 3.2-1.8 4 0L28.5 23.5c1 .5 1.5 1.5 1.5 2.5v1c0 1.1-.9 2-2 2H12c-1.1 0-2-.9-2-2v-1z"
        fill={`url(#${id})`}
        stroke="#FCD34D"
        strokeWidth="0.7"
      />
      <path d="M14 24h12M15.5 20.5h9M17 17h6" stroke="#F59E0B" strokeWidth="0.9" strokeLinecap="round" opacity="0.45" />
      <path d="M16 12.5c1-2 2.5-3.5 4-3.5" stroke="#FEF3C7" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
      <defs>
        <linearGradient id={id} x1="20" y1="6" x2="20" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FEF9C3" />
          <stop offset="0.6" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#FCD34D" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DocumentIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="9" ry="1.8" fill="#94A3B8" opacity="0.2" />
      <path
        d="M12 7h12l6 6v16c0 1.1-.9 2-2 2H12c-1.1 0-2-.9-2-2V9c0-1.1.9-2 2-2z"
        fill={`url(#${id})`}
        stroke="#93C5FD"
        strokeWidth="0.7"
      />
      <path d="M24 7v5c0 .6.4 1 1 1h5" fill="#DBEAFE" stroke="#93C5FD" strokeWidth="0.6" />
      <path d="M15 18h10M15 22h10M15 26h7" stroke="#60A5FA" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <defs>
        <linearGradient id={id} x1="20" y1="7" x2="20" y2="31" gradientUnits="userSpaceOnUse">
          <stop stopColor="#EFF6FF" />
          <stop offset="1" stopColor="#DBEAFE" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function PackageIcon({ className }) {
  const id = useId();
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="11" ry="2" fill="#94A3B8" opacity="0.22" />
      <path d="M8 15l12-6 12 6v12l-12 6-12-6V15z" fill={`url(#${id})`} stroke="#86EFAC" strokeWidth="0.7" />
      <path d="M8 15l12 6 12-6" stroke="#4ADE80" strokeWidth="0.8" fill="none" />
      <path d="M20 21v12" stroke="#4ADE80" strokeWidth="0.8" />
      <path d="M14 12.5l6 3 6-3" fill="#DCFCE7" stroke="#86EFAC" strokeWidth="0.5" opacity="0.9" />
      <path d="M17 24h6" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
      <defs>
        <linearGradient id={id} x1="20" y1="9" x2="20" y2="33" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F0FDF4" />
          <stop offset="1" stopColor="#BBF7D0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function InlayIcon({ className }) {
  const id = useId();
  const id2 = `${id}-i`;
  return (
    <svg {...base} className={className}>
      <ellipse cx="20" cy="34" rx="9" ry="2" fill="#94A3B8" opacity="0.2" />
      <path
        d="M13 13c0-3.5 3-6.5 7-6.5s7 3 7 6.5c0 1.2-.3 2.3-.8 3.3l-1.5 9c-.2 1.2-1.2 2-2.4 2h-4.6c-1.2 0-2.2-.8-2.4-2l-1.5-9c-.5-1-.8-2.1-.8-3.3z"
        fill={`url(#${id})`}
        stroke="#CBD5E1"
        strokeWidth="0.7"
      />
      <ellipse cx="20" cy="16" rx="4.2" ry="5" fill={`url(#${id2})`} stroke="#A5B4FC" strokeWidth="0.6" />
      <path d="M17.5 14c.4-1.5 1.5-2.5 2.8-2.5" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
      <defs>
        <linearGradient id={id} x1="20" y1="6" x2="20" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8FAFC" />
          <stop offset="1" stopColor="#E2E8F0" />
        </linearGradient>
        <linearGradient id={id2} x1="20" y1="11" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#EEF2FF" />
          <stop offset="1" stopColor="#C7D2FE" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/**
 * Pick a product icon from free-text work description + category + station.
 */
export function getWorkIcon(order) {
  const w = (order.work || '').toLowerCase();
  const cat = order.category;
  const station = order.station;

  if (station === 'entrega') {
    return PackageIcon;
  }
  if (/documentaci[oó]n|folio/.test(w)) {
    return DocumentIcon;
  }
  if (/modelo|yeso|antagonista|gu[ií]a quir/.test(w)) {
    return ModelIcon;
  }
  if (/barra/.test(w) || cat === 'barras') {
    return ImplantBarIcon;
  }
  if (/implante|implantolog|atornillad|h[ií]brid/.test(w) || cat === 'implantologia') {
    return ImplantIcon;
  }
  if (
    /pr[oó]tesis total|pr[oó]tesis parcial|esquel[eé]tico|rebase|acr[ií]lic|flexible/.test(w) ||
    cat === 'removible'
  ) {
    if (/parcial|esquel|flexible/.test(w)) return PartialDentureIcon;
    return DentureIcon;
  }
  if (/puente/.test(w)) {
    return BridgeIcon;
  }
  if (/carilla/.test(w)) {
    return VeneerIcon;
  }
  if (/inlay|onlay/.test(w)) {
    return InlayIcon;
  }
  if (/corona|zirconio|metal-cer[aá]mica/.test(w) || cat === 'fija') {
    return CrownIcon;
  }
  return CrownIcon;
}
