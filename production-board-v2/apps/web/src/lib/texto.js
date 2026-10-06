// Normaliza texto para búsquedas sin distinguir mayúsculas ni acentos.
export const normalizarTexto = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
