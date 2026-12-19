// Gjør IFC-vegger om til tømrervegger på byggeplass-språk.
//
// 1. groupWalls(): slår sammen vegger som er sjikt av samme vegg
//    (Revit-modeller der hvert sjikt er en egen IfcWall).
// 2. carpenterWall(): lager én tømrervegg av en gruppe, med kilde på hvert tall.
//    Virker også for Archicad, der én IfcWall har sjiktene inni (IfcMaterialLayerSet).

// ---------- tallformat ----------

const nb = (n, maxDecimals) =>
  n.toLocaleString('nb-NO', { maximumFractionDigits: maxDecimals, useGrouping: false });

/** 9100 -> "9,1 m", 3650 -> "3,65 m" */
export const fmtM = (mm) => `${nb(Math.round(mm / 10) / 100, 2)} m`;

/** 198 -> "198 mm", 12.5 -> "12,5 mm" */
export const fmtMm = (mm) => `${nb(Math.round(mm * 10) / 10, 1)} mm`;

// ---------- dimensjon fra navn ----------

const DIM_RE = /(\d{2,3}(?:[.,]\d)?)\s*[x×X*]\s*(\d{2,3}(?:[.,]\d)?)/;

/** "Bindingsverk 48x198" -> "48×198". Returnerer null hvis navnet ikke har dimensjon. */
export function parseDim(text) {
  const m = DIM_RE.exec(String(text ?? ''));
  return m ? `${m[1].replace('.', ',')}×${m[2].replace('.', ',')}` : null;
}

// Ord som tyder på at et sjikt er bindingsverket (stendersjiktet).
const FRAME_RE = /stender|bindingsverk|reisverk|konstruksjonsvirke|k-virke|stud|framing|timber|\bc24\b|\bc18\b|\btre\b/i;
// Ord som tyder på at et sjikt IKKE er bindingsverket, selv om det har en dimensjon.
const NOT_FRAME_RE = /kledning|panel|lekt|gips|plate|isolasjon|mineralull|sperre|membran|puss|mur/i;

const looksLikeFrame = (text) => FRAME_RE.test(text ?? '') && !NOT_FRAME_RE.test(text ?? '');

// ---------- gruppering av sjikt ----------

const DEFAULTS = {
  toleranceMm: 20, // slark mellom sjiktene
  angleDeg: 2, // hvor parallelle de må være
  minOverlap: 0.5, // minst halve lengden av den korteste må overlappe
};

/**
 * Foreslår hvilke vegger som er sjikt av samme tømrervegg.
 * Returnerer en liste med grupper; hver gruppe er en liste med indekser i walls.
 */
export function groupWalls(walls, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const parent = walls.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => (parent[find(a)] = find(b));

  const seg = walls.map((w) => {
    const g = w.geom;
    if (!g || g.curved || !g.p0 || g.vertical === false) return null;
    const dx = g.p1[0] - g.p0[0];
    const dy = g.p1[1] - g.p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) return null;
    return { p0: g.p0, d: [dx / len, dy / len], len, t: w.thickness?.mm ?? 0, storey: w.storey ?? null, z: g.z };
  });

  const sinMax = Math.sin((o.angleDeg * Math.PI) / 180);

  for (let i = 0; i < walls.length; i++) {
    const a = seg[i];
    if (!a) continue;
    for (let j = i + 1; j < walls.length; j++) {
      const b = seg[j];
      if (!b || a.storey !== b.storey) continue;
      if (Math.abs(a.z - b.z) > 500) continue; // ulike høyder (f.eks. etasjer uten egen storey)
      // parallelle?
      if (Math.abs(a.d[0] * b.d[1] - a.d[1] * b.d[0]) > sinMax) continue;
      // avstand mellom senterlinjene på tvers
      const rx = b.p0[0] - a.p0[0];
      const ry = b.p0[1] - a.p0[1];
      const across = Math.abs(rx * a.d[1] - ry * a.d[0]);
      if (across > (a.t + b.t) / 2 + o.toleranceMm) continue;
      // overlapp på langs
      const s0 = rx * a.d[0] + ry * a.d[1];
      const s1 = s0 + b.len * (a.d[0] * b.d[0] + a.d[1] * b.d[1]);
      const overlap = Math.min(a.len, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
      if (overlap < o.minOverlap * Math.min(a.len, b.len)) continue;
      union(i, j);
    }
  }

  const groups = new Map();
  walls.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  });
  return [...groups.values()];
}

// ---------- én tømrervegg ----------

const typeSource = (w, path) => ({
  entity: w.typeId != null ? 'IfcWallType' : w.entity,
  expressId: w.typeId ?? w.expressId,
  globalId: w.typeId != null ? null : w.globalId,
  path,
});
const wallSource = (w, path) => ({ entity: w.entity, expressId: w.expressId, globalId: w.globalId, path });
const layerSource = (l, path) => ({ entity: 'IfcMaterial', expressId: l.materialId, globalId: null, path });

/** Finn stendersjiktet blant materialsjiktene i én IfcWall (Archicad-stil). */
function frameLayer(wall) {
  const layers = wall.layers?.layers ?? [];
  if (layers.length < 2) return null;
  const named = layers.filter((l) => looksLikeFrame(l.name));
  if (named.length) {
    return { layer: named.reduce((a, b) => (b.raw > a.raw ? b : a)), chosenBy: 'navn' };
  }
  return { layer: layers.reduce((a, b) => (b.raw > a.raw ? b : a)), chosenBy: 'tykkest' };
}

/** Finn hvilken vegg i gruppa som er bindingsverket (Revit-stil). */
function frameMember(members) {
  if (members.length === 1) return { wall: members[0], chosenBy: 'eneste' };
  const label = (w) => `${w.typeName ?? ''} ${w.name ?? ''}`;
  const named = members.filter((w) => looksLikeFrame(label(w)));
  const pool = named.length ? named : members;
  const wall = pool.reduce((a, b) => ((b.thickness?.mm ?? 0) > (a.thickness?.mm ?? 0) ? b : a));
  return { wall, chosenBy: named.length ? 'navn' : 'tykkest' };
}

/** Byggeplass-dimensjon (48×198). Leses fra navn, aldri gjettet. */
function findDimension(wall, layer) {
  const tries = [];
  if (layer) tries.push([layer.name, layerSource(layer, `IfcMaterial.Name (sjikt ${layer.index}: «${layer.name}»)`)]);
  tries.push([wall.typeName, typeSource(wall, `Typenavn: «${wall.typeName}»`)]);
  tries.push([wall.name, wallSource(wall, `${wall.entity}.Name: «${wall.name}»`)]);
  for (const [text, source] of tries) {
    const dim = parseDim(text);
    if (dim) return { text: dim, source };
  }
  return null;
}

/**
 * Lager én tømrervegg av en gruppe IFC-vegger.
 * Alle verdier er { ... , source } eller null («Mangler i modellen»).
 */
export function carpenterWall(members) {
  const { wall: frame, chosenBy: memberChosenBy } = frameMember(members);
  const fl = frameLayer(frame);

  // Yttervegg hvis minst ett sjikt er merket IsExternal = true.
  const ext = members.find((w) => w.isExternal?.value === true) ?? members.find((w) => w.isExternal);
  const kind = ext?.isExternal
    ? { label: ext.isExternal.value ? 'Yttervegg' : 'Innervegg', source: ext.isExternal.source }
    : null;

  // Total tykkelse: én vegg = dens tykkelse; flere sjikt = summen.
  let total = null;
  if (members.length === 1) total = frame.thickness;
  else if (members.every((w) => w.thickness)) {
    total = {
      mm: members.reduce((s, w) => s + w.thickness.mm, 0),
      derived: true,
      source: {
        entity: 'Beregnet',
        expressId: null,
        globalId: null,
        path: `Sum av tykkelsen på ${members.length} sjikt-vegger`,
      },
      parts: members.map((w) => ({ label: w.typeName ?? w.name, field: w.thickness })),
    };
  }

  // Sjiktliste: Revit-stil = én linje per vegg; Archicad-stil = materialsjiktene.
  const layers =
    members.length > 1
      ? members.map((w) => ({
          label: w.typeName ?? w.name ?? `${w.entity} #${w.expressId}`,
          thickness: w.thickness,
          isFrame: w === frame,
          wall: w,
        }))
      : (frame.layers?.layers ?? []).map((l) => ({
          label: l.name ?? `Sjikt ${l.index}`,
          thickness: l.thickness,
          isFrame: fl?.layer === l,
          wall: null,
        }));

  return {
    id: frame.globalId ?? `#${frame.expressId}`,
    members,
    frame,
    frameChosenBy: fl ? fl.chosenBy : memberChosenBy,
    kind,
    dimension: findDimension(frame, fl?.layer),
    length: frame.length,
    height: frame.height,
    frameThickness: fl ? fl.layer.thickness : frame.thickness,
    totalThickness: total,
    storey: frame.storey,
    layers,
    approxGeometry: members.some((w) => w.geom?.approx),
  };
}

/** Grupperer og lager tømrervegger, sortert: etasje, yttervegger først, lengst først. */
export function carpenterWalls(walls, groups = groupWalls(walls)) {
  const list = groups.map((g) => carpenterWall(g.map((i) => walls[i])));
  const rank = (w) => (w.kind?.label === 'Yttervegg' ? 0 : w.kind ? 1 : 2);
  return list.sort(
    (a, b) =>
      String(a.storey ?? '').localeCompare(String(b.storey ?? ''), 'nb') ||
      rank(a) - rank(b) ||
      (b.length?.mm ?? 0) - (a.length?.mm ?? 0),
  );
}
