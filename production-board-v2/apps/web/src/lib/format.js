// Un dato faltante se muestra como «—»: nunca como $0.00, que se confundiría con un saldo o importe en cero.
export const formatCurrency = (amount, { currency = 'MXN', locale = 'es-MX', ...options } = {}) =>
	amount === null || amount === undefined || amount === '' ? '—' : Number(amount).toLocaleString(locale, { style: 'currency', currency, ...options });

export const formatNumber = (value, { locale, ...options } = {}) =>
	Number(value || 0).toLocaleString(locale, options);

export const formatDate = (date, { locale, ...options } = {}) => {
	if (!date) return '';

	const parsed = new Date(date);

	if (Number.isNaN(parsed.getTime())) return '';

	return parsed.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', ...options });
};

export const truncate = (text, max = 120) => {
	if (!text) return '';

	return text.length <= max ? text : `${text.slice(0, max).trimEnd()}…`;
};

export const slugify = (text) =>
	String(text || '')
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9\s_-]/g, '')
		.replace(/[\s_-]+/g, '-')
		.replace(/^-+|-+$/g, '');

// Edad de una foto de lista (LIS-30, hasta 30 s) en segundos: «hace un momento» bajo 5 s, «hace N s» bajo un minuto; null
// desde el minuto, para que quien llama use su formato en minutos u horas.
export const segundosRelativos = (iso, ahora = Date.now()) => {
  if (!iso) return null;
  const s = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 1000));
  if (s < 5) return 'hace un momento';
  return s < 60 ? `hace ${s} s` : null;
};
