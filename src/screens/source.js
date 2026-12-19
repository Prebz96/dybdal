// Viser hvor et tall kommer fra i IFC-fila: entitet, GlobalId, linje og egenskap.
import { esc } from '../html.js';
import { fmtMm } from '../walls.js';

function sourceRows(field) {
  const s = field.source ?? {};
  const rows = [
    ['Entitet', s.entity],
    ['GlobalId', s.globalId ? `<code>${esc(s.globalId)}</code>` : null, true],
    ['Linje i fila', s.expressId != null ? `#${s.expressId}` : null],
    ['Egenskap', s.path],
  ];
  if (field.raw != null) {
    rows.push(['Verdi i fila', `${field.raw.toLocaleString('nb-NO', { maximumFractionDigits: 6, useGrouping: false })} ${field.rawUnit}${field.rawUnit !== 'mm' ? ` → ${fmtMm(field.mm)}` : ''}`]);
  }
  return rows
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v, raw]) => `<dt>${k}</dt><dd>${raw ? v : esc(v)}</dd>`)
    .join('');
}

export function showSource(item) {
  if (!item) return;
  const { label, text, field, note } = item;
  const parts = field.parts
    ? `<h4>Består av</h4><ol class="parts">${field.parts
        .map((p) => `<li><strong>${esc(p.label)}</strong>: ${p.field ? esc(fmtMm(p.field.mm)) : 'Mangler'}<dl>${p.field ? sourceRows(p.field) : ''}</dl></li>`)
        .join('')}</ol>`
    : '';

  const box = document.createElement('div');
  box.className = 'overlay';
  box.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Kilde for ${esc(label)}">
      <p class="muted small">Hvor kommer tallet fra?</p>
      <h3>${esc(label)}: ${esc(text)}</h3>
      ${note ? `<p class="small">${esc(note)}</p>` : ''}
      <dl class="src">${sourceRows(field)}</dl>
      ${parts}
      <div class="sheet-actions">
        ${field.source?.globalId ? '<button type="button" class="ghost" data-copy>Kopier GlobalId</button>' : ''}
        <button type="button" data-close>Lukk</button>
      </div>
    </div>`;

  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  box.addEventListener('click', async (e) => {
    if (e.target === box || e.target.closest('[data-close]')) return close();
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      try {
        await navigator.clipboard.writeText(field.source.globalId);
        copy.textContent = 'Kopiert ✓';
      } catch {
        copy.textContent = 'Kunne ikke kopiere';
      }
    }
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(box);
  box.querySelector('[data-close]').focus();
}
