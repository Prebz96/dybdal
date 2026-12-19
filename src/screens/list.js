// Steg 2: vegglisten på byggeplass-språk.
// - Hvert tall kan klikkes for å se hvor det kommer fra i IFC-en.
// - Sjikt-vegger er gruppert automatisk. Du kan slå sammen og dele for hånd.

import { carpenterWalls, groupWalls, fmtM, fmtMm } from '../walls.js';
import { esc, MISSING } from '../html.js';
import { showSource } from './source.js';

export function showList(root, state, onNewFile) {
  const selected = new Set(); // valgte grupper (indeks i state.groups)
  let sources = []; // klikkbare tall i siste visning

  // Et tall som kan klikkes. Mangler verdien: «Mangler i modellen».
  const val = (label, text, field, extra = {}) => {
    if (!field) return MISSING;
    sources.push({ label, text, field, ...extra });
    return `<button type="button" class="val" data-src="${sources.length - 1}">${esc(text)}</button>`;
  };

  function render() {
    sources = [];
    const { model } = state;
    const walls = carpenterWalls(model.walls, state.groups);
    const layered = walls.filter((w) => w.members.length > 1).length;

    const unitField = model.unit.fromModel
      ? { mm: null, unitName: model.unit.name, source: model.unit.source }
      : null;

    root.innerHTML = `
      <div class="card summary">
        <div class="summary-head">
          <h2>${esc(state.fileName)}</h2>
          <button type="button" class="ghost" id="new-file">Ny fil</button>
        </div>
        <ul class="facts">
          <li><strong>${walls.length}</strong> tømrervegger, laget av ${model.walls.length} IFC-vegger
            ${layered ? `<span class="muted">(${layered} er satt sammen av sjikt)</span>` : ''}</li>
          <li>Stendere (IfcColumn): <strong>${model.columns.length}</strong></li>
          <li>Lengdeenhet: ${unitField ? val('Lengdeenhet', model.unit.name, unitField) : `${MISSING} – bruker mm`}
            · ${esc(model.schema)}</li>
        </ul>
        ${model.warnings.map((w) => `<p class="error">${esc(w)}</p>`).join('')}
        <p class="muted small">Trykk på et tall for å se hvor det kommer fra.
          Sjikt som står inntil hverandre er slått sammen. Stemmer det ikke, kan du dele eller slå sammen selv.</p>
        <button type="button" class="ghost small-btn" id="reset">Tilbakestill gruppering</button>
      </div>

      <div class="walls">${walls.map((w) => card(w)).join('')}</div>

      <details class="raw">
        <summary>Rå IFC-data (${model.walls.length} vegger)</summary>
        ${rawTable(model)}
      </details>

      <div class="merge-bar ${selected.size >= 2 ? 'show' : ''}">
        <span>${selected.size} valgt</span>
        <button type="button" id="merge">Slå sammen</button>
        <button type="button" class="ghost" id="clear">Avbryt</button>
      </div>`;
  }

  function card(w) {
    const gi = state.groups.findIndex((g) => g.some((i) => state.model.walls[i] === w.frame));
    const title = w.kind ? val('Vegg', w.kind.label, w.kind) : 'Vegg';
    const multi = w.members.length > 1;

    const layerRows = w.layers
      .map((l) => {
        const idx = l.wall ? state.model.walls.indexOf(l.wall) : -1;
        return `<li class="${l.isFrame ? 'frame' : ''}">
          <span>${esc(l.label)}${l.isFrame ? ' <span class="tag">stendersjikt</span>' : ''}</span>
          <span class="layer-right">
            ${l.thickness ? val(`Tykkelse – ${l.label}`, fmtMm(l.thickness.mm), l.thickness) : MISSING}
            ${multi && idx >= 0 ? `<button type="button" class="ghost small-btn" data-split="${gi}:${idx}">Ta ut</button>` : ''}
          </span>
        </li>`;
      })
      .join('');

    return `
      <article class="wall ${selected.has(gi) ? 'picked' : ''}">
        <label class="pick" title="Velg for å slå sammen">
          <input type="checkbox" data-pick="${gi}" ${selected.has(gi) ? 'checked' : ''} />
        </label>
        <div class="wall-body">
          <h3>${title} <span class="muted">· ${w.storey ? esc(w.storey) : 'Etasje: ' + MISSING}</span></h3>
          ${w.kind ? '' : `<p class="small">Ute/inne: ${MISSING}</p>`}
          <div class="stats">
            <div><span class="lbl">Dimensjon</span>${w.dimension ? val('Dimensjon', w.dimension.text, w.dimension, { note: 'Lest fra navnet i modellen.' }) : MISSING}</div>
            <div><span class="lbl">Lengde</span>${val('Lengde', w.length ? fmtM(w.length.mm) : '', w.length)}</div>
            <div><span class="lbl">Høyde</span>${val('Høyde', w.height ? fmtM(w.height.mm) : '', w.height)}</div>
          </div>
          <p class="small">
            Stendersjikt ${val('Stendersjikt', w.frameThickness ? fmtMm(w.frameThickness.mm) : '', w.frameThickness)}
            · Total ${val('Total tykkelse', w.totalThickness ? fmtMm(w.totalThickness.mm) : '', w.totalThickness)}
          </p>
          ${w.frameChosenBy === 'tykkest' ? '<p class="warn small">Stendersjiktet er valgt som det tykkeste sjiktet. Navnene sier ikke hvilket som er bindingsverk.</p>' : ''}
          ${w.approxGeometry ? '<p class="warn small">Plasseringen er anslått (veggen mangler akse). Sjekk grupperingen.</p>' : ''}
          ${
            w.layers.length
              ? `<details class="layers"><summary>${multi ? 'Sjikt-vegger' : 'Sjikt'} (${w.layers.length})</summary><ul>${layerRows}</ul></details>`
              : ''
          }
          <p class="muted tiny">${esc(w.frame.typeName ?? w.frame.name ?? '')} · ${esc(w.frame.entity)} #${w.frame.expressId}</p>
        </div>
      </article>`;
  }

  // ---------- hendelser ----------

  root.onclick = (e) => {
    const t = e.target.closest('button, input');
    if (!t) return;
    if (t.dataset.src !== undefined) return showSource(sources[Number(t.dataset.src)]);
    if (t.dataset.split) {
      const [gi, idx] = t.dataset.split.split(':').map(Number);
      const g = state.groups[gi];
      g.splice(g.indexOf(idx), 1);
      state.groups.push([idx]);
      selected.clear();
      return render();
    }
    if (t.dataset.pick !== undefined) {
      const gi = Number(t.dataset.pick);
      t.checked ? selected.add(gi) : selected.delete(gi);
      return render();
    }
    if (t.id === 'merge') {
      const picked = [...selected].sort((a, b) => b - a);
      const merged = picked.flatMap((gi) => state.groups[gi]);
      for (const gi of picked) state.groups.splice(gi, 1);
      state.groups.push(merged);
      selected.clear();
      return render();
    }
    if (t.id === 'clear') {
      selected.clear();
      return render();
    }
    if (t.id === 'reset') {
      state.groups = groupWalls(state.model.walls);
      selected.clear();
      return render();
    }
    if (t.id === 'new-file') {
      root.onclick = null;
      onNewFile();
    }
  };

  render();
}

// Rå data fra steg 1, til kontroll.
function rawTable(model) {
  const mm = (f) => (f ? fmtMm(f.mm) : MISSING);
  const rows = model.walls
    .map(
      (w) => `<tr>
        <td>${esc(w.name) || MISSING}<div class="muted tiny">${esc(w.entity)} · #${w.expressId}</div></td>
        <td>${esc(w.typeName) || MISSING}</td>
        <td>${w.isExternal ? (w.isExternal.value ? 'Ja' : 'Nei') : MISSING}</td>
        <td class="num">${mm(w.length)}</td>
        <td class="num">${mm(w.height)}</td>
        <td class="num">${mm(w.thickness)}</td>
      </tr>`,
    )
    .join('');
  return `<div class="table-wrap"><table>
    <thead><tr><th>Navn</th><th>Type</th><th>Yttervegg</th><th>Lengde</th><th>Høyde</th><th>Tykkelse</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
