// Gjør tekst fra IFC-fila trygg å sette inn i HTML.
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const MISSING = '<span class="missing">Mangler i modellen</span>';
