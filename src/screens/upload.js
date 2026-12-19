// Steg 1: dra og slipp en IFC-fil, les den, og vis hva som ble funnet.
import { createIfcApi, readIfc } from '../ifc-reader.js';

let apiPromise = null;
const getApi = () => (apiPromise ??= createIfcApi(new URL('./wasm/', document.baseURI).href));

const MISSING = '<span class="missing">Mangler i modellen</span>';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Midlertidig visning i hele mm. Byggeplass-språk kommer i steg 2.
const mm = (f) => (f ? `${Math.round(f.mm * 10) / 10} mm` : MISSING);
const ext = (f) => (f ? (f.value ? 'Ja' : 'Nei') : MISSING);

export function showUpload(root) {
  root.innerHTML = `
    <section>
      <label class="drop" id="drop">
        <input type="file" accept=".ifc" id="file" hidden />
        <span class="drop-big">Dra IFC-fila hit</span>
        <span class="muted">eller trykk for å velge fil</span>
      </label>
      <div id="result"></div>
    </section>`;

  const drop = root.querySelector('#drop');
  const input = root.querySelector('#file');
  const result = root.querySelector('#result');

  input.addEventListener('change', () => input.files[0] && load(input.files[0], result));
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const file = e.dataTransfer.files[0];
    if (file) load(file, result);
  });
}

async function load(file, result) {
  if (!file.name.toLowerCase().endsWith('.ifc')) {
    result.innerHTML = `<p class="error">Det er ikke en .ifc-fil: ${esc(file.name)}</p>`;
    return;
  }
  result.innerHTML = `<p>Leser <strong>${esc(file.name)}</strong> …</p>`;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const api = await getApi();
    const model = readIfc(api, bytes);
    result.innerHTML = render(file.name, model);
  } catch (err) {
    console.error(err);
    result.innerHTML = `<p class="error">Klarte ikke å lese fila: ${esc(err.message)}</p>`;
  }
}

function render(fileName, m) {
  const unitText = m.unit.fromModel
    ? `<strong>${esc(m.unit.name)}</strong> <span class="muted">(fra IfcUnitAssignment, #${m.unit.source.expressId})</span>`
    : `<span class="missing">Mangler i modellen</span> – bruker mm`;

  const rows = m.walls
    .map(
      (w) => `<tr>
        <td>${esc(w.name) || MISSING}<div class="muted small">${esc(w.entity)} · #${w.expressId}</div></td>
        <td>${esc(w.typeName) || MISSING}</td>
        <td>${ext(w.isExternal)}</td>
        <td class="num">${mm(w.length)}</td>
        <td class="num">${mm(w.height)}</td>
        <td class="num">${mm(w.thickness)}</td>
      </tr>`,
    )
    .join('');

  return `
    <div class="card">
      <h2>${esc(fileName)}</h2>
      <ul class="facts">
        <li>IFC-versjon: <strong>${esc(m.schema)}</strong></li>
        <li>Lengdeenhet: ${unitText}</li>
        <li>Vegger: <strong>${m.walls.length}</strong></li>
        <li>Stendere (IfcColumn): <strong>${m.columns.length}</strong></li>
      </ul>
      ${m.warnings.map((w) => `<p class="error">${esc(w)}</p>`).join('')}
    </div>
    <p class="muted">Rå data for kontroll. Byggeplass-språk kommer i steg 2.</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Navn</th><th>Type</th><th>Yttervegg</th><th>Lengde</th><th>Høyde</th><th>Tykkelse</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
