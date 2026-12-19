// Dra og slipp en IFC-fil og les den. Kaller onLoaded(filnavn, modell) når den er lest.
import { createIfcApi, readIfc } from '../ifc-reader.js';
import { esc } from '../html.js';

let apiPromise = null;
const getApi = () => (apiPromise ??= createIfcApi(new URL('./wasm/', document.baseURI).href));

export function showUpload(root, onLoaded) {
  root.innerHTML = `
    <section>
      <label class="drop" id="drop">
        <input type="file" accept=".ifc" id="file" hidden />
        <span class="drop-big">Dra IFC-fila hit</span>
        <span class="muted">eller trykk for å velge fil · Revit og Archicad · IFC2x3 og IFC4</span>
      </label>
      <div id="status"></div>
    </section>`;

  const drop = root.querySelector('#drop');
  const input = root.querySelector('#file');
  const status = root.querySelector('#status');

  const load = async (file) => {
    if (!file.name.toLowerCase().endsWith('.ifc')) {
      status.innerHTML = `<p class="error">Det er ikke en .ifc-fil: ${esc(file.name)}</p>`;
      return;
    }
    status.innerHTML = `<p>Leser <strong>${esc(file.name)}</strong> …</p>`;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const model = readIfc(await getApi(), bytes);
      onLoaded(file.name, model);
    } catch (err) {
      console.error(err);
      status.innerHTML = `<p class="error">Klarte ikke å lese fila: ${esc(err.message)}</p>`;
    }
  };

  input.addEventListener('change', () => input.files[0] && load(input.files[0]));
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
  });
}
