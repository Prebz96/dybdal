// Leser en IFC-fil med web-ifc og henter ut det DYBDAL trenger:
// lengdeenhet, vegger og stendere (IfcColumn).
//
// Hvert tall lagres som et "felt" med kilde, slik at appen kan vise
// nøyaktig hvor tallet kommer fra (entitet, GlobalId, egenskap).
//
//   felt = { mm, raw, rawUnit, source: { entity, expressId, globalId, path } }
//   mangler = null  (appen viser da «Mangler i modellen»)

import * as WebIFC from 'web-ifc';

// ---------- små hjelpere ----------

// web-ifc pakker verdier inn som { type, value }. Denne pakker dem ut.
// Tall kan også komme som { _representationValue }.
const v = (x) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
  if ('_representationValue' in x) return x._representationValue;
  if ('value' in x) return x.value;
  return x;
};

// Referanse til en annen linje i fila: { type: 5, value: <id> }
const ref = (x) => (x && typeof x === 'object' && x.type === 5 ? x.value : null);

const list = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);

// Lesbare entitetsnavn (IFCWALL -> IfcWall)
const ENTITY_NAMES = {
  IFCWALL: 'IfcWall',
  IFCWALLSTANDARDCASE: 'IfcWallStandardCase',
  IFCWALLELEMENTEDCASE: 'IfcWallElementedCase',
  IFCCOLUMN: 'IfcColumn',
  IFCSIUNIT: 'IfcSIUnit',
  IFCCONVERSIONBASEDUNIT: 'IfcConversionBasedUnit',
  IFCUNITASSIGNMENT: 'IfcUnitAssignment',
  IFCELEMENTQUANTITY: 'IfcElementQuantity',
  IFCPROPERTYSET: 'IfcPropertySet',
  IFCMATERIALLAYERSET: 'IfcMaterialLayerSet',
  IFCSHAPEREPRESENTATION: 'IfcShapeRepresentation',
  IFCEXTRUDEDAREASOLID: 'IfcExtrudedAreaSolid',
  IFCPOLYLINE: 'IfcPolyline',
  IFCWALLTYPE: 'IfcWallType',
};

const SI_PREFIX_TO_MM = {
  null: 1000, // meter
  DECI: 100,
  CENTI: 10,
  MILLI: 1,
  KILO: 1000000,
};

const WALL_TYPES = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE'];

// ---------- oppstart ----------

/**
 * Lager og starter web-ifc.
 * I nettleseren må wasmPath peke til mappen med web-ifc.wasm.
 * I Node (tester) kan den utelates.
 */
export async function createIfcApi(wasmPath) {
  const api = new WebIFC.IfcAPI();
  if (wasmPath) api.SetWasmPath(wasmPath, true);
  await api.Init();
  return api;
}

// ---------- hovedfunksjon ----------

/**
 * Leser en IFC-fil (Uint8Array) og returnerer:
 * { schema, unit, walls, columns, warnings }
 */
export function readIfc(api, bytes) {
  const modelID = api.OpenModel(bytes);
  try {
    const ctx = makeContext(api, modelID);
    const schema = api.GetModelSchema(modelID);
    const unit = readLengthUnit(ctx);
    const idx = buildIndexes(ctx);

    const walls = [];
    for (const t of WALL_TYPES) {
      if (WebIFC[t] === undefined) continue;
      for (const id of ids(ctx, WebIFC[t])) walls.push(readWall(ctx, idx, unit, id));
    }

    const columns = ids(ctx, WebIFC.IFCCOLUMN).map((id) => readColumn(ctx, idx, id));

    const warnings = [];
    if (!unit.fromModel) warnings.push('Fant ikke lengdeenhet i IfcUnitAssignment. Bruker mm.');

    return { schema, unit, walls, columns, warnings };
  } finally {
    api.CloseModel(modelID);
  }
}

// ---------- kontekst ----------

function makeContext(api, modelID) {
  const cache = new Map();
  return {
    api,
    modelID,
    line(id) {
      if (id == null) return null;
      if (!cache.has(id)) cache.set(id, api.GetLine(modelID, id, false));
      return cache.get(id);
    },
    // Alltid store bokstaver (IFCWALL), uansett web-ifc-versjon.
    typeName(id) {
      const code = api.GetLineType(modelID, id);
      return String(api.GetNameFromTypeCode(code) || '').toUpperCase();
    },
    // Lesbart navn (IfcWall), slik web-ifc skriver det.
    entityName(id) {
      const code = api.GetLineType(modelID, id);
      const name = api.GetNameFromTypeCode(code) || '';
      return name === name.toUpperCase() ? ENTITY_NAMES[name] || name : name;
    },
  };
}

function ids(ctx, typeCode) {
  const vec = ctx.api.GetLineIDsWithType(ctx.modelID, typeCode);
  const out = [];
  for (let i = 0; i < vec.size(); i++) out.push(vec.get(i));
  return out;
}


// ---------- enheter ----------

/**
 * Finner lengdeenheten i IfcProject -> IfcUnitAssignment.
 * Returnerer { name, toMm, fromModel, source }.
 */
export function readLengthUnit(ctx) {
  const fallback = { name: 'mm', toMm: 1, fromModel: false, source: null };
  const project = ids(ctx, WebIFC.IFCPROJECT)[0];
  if (project == null) return fallback;
  const assignId = ref(ctx.line(project).UnitsInContext);
  if (assignId == null) return fallback;

  for (const u of list(ctx.line(assignId).Units)) {
    const uid = ref(u);
    const unit = ctx.line(uid);
    if (!unit || v(unit.UnitType) !== 'LENGTHUNIT') continue;
    const entity = ctx.typeName(uid);
    const source = {
      entity: ctx.entityName(uid),
      expressId: uid,
      globalId: null,
      path: 'IfcUnitAssignment → LENGTHUNIT',
    };

    if (entity === 'IFCSIUNIT') {
      const prefix = v(unit.Prefix) ?? null;
      const toMm = SI_PREFIX_TO_MM[prefix];
      if (toMm == null) continue;
      const names = { null: 'm', DECI: 'dm', CENTI: 'cm', MILLI: 'mm', KILO: 'km' };
      return { name: names[prefix], toMm, fromModel: true, source };
    }

    if (entity === 'IFCCONVERSIONBASEDUNIT') {
      const name = String(v(unit.Name) || '').toUpperCase();
      // Faktor fra IfcMeasureWithUnit (verdi × underliggende SI-enhet)
      const mwu = ctx.line(ref(unit.ConversionFactor));
      if (mwu) {
        const factor = Number(v(mwu.ValueComponent));
        const base = ctx.line(ref(mwu.UnitComponent));
        const baseMm = base ? SI_PREFIX_TO_MM[v(base.Prefix) ?? null] : null;
        if (factor && baseMm) return { name: name.toLowerCase(), toMm: factor * baseMm, fromModel: true, source };
      }
      if (name.includes('FOOT')) return { name: 'ft', toMm: 304.8, fromModel: true, source };
      if (name.includes('INCH')) return { name: 'in', toMm: 25.4, fromModel: true, source };
    }
  }
  return fallback;
}

// ---------- indekser over relasjoner ----------
// Vi går gjennom relasjonene én gang, i stedet for å lete for hver vegg.

function buildIndexes(ctx) {
  const psets = new Map(); // elementId -> [sett]
  const types = new Map(); // elementId -> typeId
  const materials = new Map(); // elementId -> materialId
  const storeys = new Map(); // elementId -> storeyId

  const push = (map, key, val) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(val);
  };

  for (const rid of ids(ctx, WebIFC.IFCRELDEFINESBYPROPERTIES)) {
    const rel = ctx.line(rid);
    const defId = ref(rel.RelatingPropertyDefinition);
    for (const o of list(rel.RelatedObjects)) push(psets, ref(o), defId);
  }
  for (const rid of ids(ctx, WebIFC.IFCRELDEFINESBYTYPE)) {
    const rel = ctx.line(rid);
    for (const o of list(rel.RelatedObjects)) types.set(ref(o), ref(rel.RelatingType));
  }
  for (const rid of ids(ctx, WebIFC.IFCRELASSOCIATESMATERIAL)) {
    const rel = ctx.line(rid);
    for (const o of list(rel.RelatedObjects)) materials.set(ref(o), ref(rel.RelatingMaterial));
  }
  for (const rid of ids(ctx, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
    const rel = ctx.line(rid);
    for (const o of list(rel.RelatedElements)) storeys.set(ref(o), ref(rel.RelatingStructure));
  }
  return { psets, types, materials, storeys };
}

/**
 * Finner en egenskap eller mengde i et navngitt sett.
 * Ser først på selve elementet, deretter på typen.
 * Returnerer { value, setName, setId, owner } eller null.
 */
function findProp(ctx, idx, elementId, setName, propName) {
  const fromElement = (idx.psets.get(elementId) || []).map((id) => ({ id, owner: elementId }));
  const typeId = idx.types.get(elementId);
  const fromType = typeId
    ? list(ctx.line(typeId).HasPropertySets).map((r) => ({ id: ref(r), owner: typeId }))
    : [];

  for (const { id, owner } of [...fromElement, ...fromType]) {
    const set = ctx.line(id);
    if (!set || v(set.Name) !== setName) continue;
    const items = set.HasProperties ?? set.Quantities;
    for (const r of list(items)) {
      const p = ctx.line(ref(r));
      if (!p || v(p.Name) !== propName) continue;
      const value =
        p.NominalValue !== undefined ? v(p.NominalValue)
        : p.LengthValue !== undefined ? v(p.LengthValue)
        : undefined;
      if (value === undefined || value === null) continue;
      return { value, setName, setId: id, owner };
    }
  }
  return null;
}

// ---------- felt med kilde ----------

function sourceFor(ctx, ownerId, path) {
  const line = ctx.line(ownerId);
  return {
    entity: ctx.entityName(ownerId),
    expressId: ownerId,
    globalId: line ? v(line.GlobalId) ?? null : null,
    path,
  };
}

function lengthField(raw, unit, source) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return { mm: n * unit.toMm, raw: n, rawUnit: unit.name, source };
}

function lengthFromProp(ctx, idx, unit, elementId, setName, propName) {
  const hit = findProp(ctx, idx, elementId, setName, propName);
  if (!hit) return null;
  const via = hit.owner === elementId ? '' : ' (fra typen)';
  return lengthField(hit.value, unit, sourceFor(ctx, hit.owner, `${setName}.${propName}${via}`));
}

// IFC4 bruker 'Qto_WallBaseQuantities'. IFC2x3 (Revit og Archicad) bruker ofte 'BaseQuantities'.
const QTO_SETS = ['Qto_WallBaseQuantities', 'BaseQuantities'];

function qtoLength(ctx, idx, unit, elementId, propName) {
  for (const set of QTO_SETS) {
    const f = lengthFromProp(ctx, idx, unit, elementId, set, propName);
    if (f) return f;
  }
  return null;
}

// ---------- geometri (reserve når mengder mangler) ----------

function representations(ctx, product) {
  const shape = ctx.line(ref(product.Representation));
  if (!shape) return [];
  return list(shape.Representations).map((r) => ctx.line(ref(r))).filter(Boolean);
}

/** Lengde fra veggens akse (IfcPolyline i 'Axis'-representasjonen). */
function axisLength(ctx, wallId, unit) {
  const wall = ctx.line(wallId);
  for (const rep of representations(ctx, wall)) {
    if (v(rep.RepresentationIdentifier) !== 'Axis') continue;
    for (const it of list(rep.Items)) {
      const itemId = ref(it);
      if (ctx.typeName(itemId) !== 'IFCPOLYLINE') continue;
      const pts = list(ctx.line(itemId).Points).map((p) => list(ctx.line(ref(p)).Coordinates).map(v));
      let len = 0;
      for (let i = 1; i < pts.length; i++) {
        len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      }
      if (len > 0) {
        return lengthField(len, unit, sourceFor(ctx, wallId, `Axis → IfcPolyline #${itemId} (beregnet)`));
      }
    }
  }
  return null;
}

/** Høyde fra ekstruderingsdybden i 'Body' (går gjennom avskjæringer). */
function findSolid(ctx, id, depth = 0) {
  if (id == null || depth > 10) return null;
  const t = ctx.typeName(id);
  if (t === 'IFCEXTRUDEDAREASOLID') return id;
  if (t === 'IFCBOOLEANCLIPPINGRESULT' || t === 'IFCBOOLEANRESULT') {
    return findSolid(ctx, ref(ctx.line(id).FirstOperand), depth + 1);
  }
  return null;
}

function extrusionHeight(ctx, wallId, unit) {
  const wall = ctx.line(wallId);
  for (const rep of representations(ctx, wall)) {
    if (v(rep.RepresentationIdentifier) !== 'Body') continue;
    for (const it of list(rep.Items)) {
      const solidId = findSolid(ctx, ref(it));
      if (solidId == null) continue;
      const solid = ctx.line(solidId);
      const dir = ctx.line(ref(solid.ExtrudedDirection));
      const ratios = dir ? list(dir.DirectionRatios).map(v) : [0, 0, 1];
      if (Math.abs(ratios[2] ?? 0) < 0.99) continue; // ikke loddrett – stoler ikke på den
      return lengthField(
        v(solid.Depth),
        unit,
        sourceFor(ctx, wallId, `Body → IfcExtrudedAreaSolid #${solidId}.Depth (beregnet)`),
      );
    }
  }
  return null;
}

// ---------- plassering og senterlinje (for gruppering av sjikt) ----------
// Alle koordinater regnes om til mm i prosjektets koordinatsystem.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const add = (...vs) => vs.reduce((s, a) => [s[0] + a[0], s[1] + a[1], s[2] + a[2]], [0, 0, 0]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(...a);
  return l > 0 ? scale(a, 1 / l) : a;
};
const IDENTITY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const apply = (M, p) => add(M.o, scale(M.x, p[0]), scale(M.y, p[1]), scale(M.z, p[2] ?? 0));
const compose = (A, B) => ({
  o: apply(A, B.o),
  x: add(scale(A.x, B.x[0]), scale(A.y, B.x[1]), scale(A.z, B.x[2])),
  y: add(scale(A.x, B.y[0]), scale(A.y, B.y[1]), scale(A.z, B.y[2])),
  z: add(scale(A.x, B.z[0]), scale(A.y, B.z[1]), scale(A.z, B.z[2])),
});

const coords = (ctx, pointId, unit) => {
  const c = list(ctx.line(pointId)?.Coordinates).map((n) => Number(v(n)) * unit.toMm);
  return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
};
const direction = (ctx, dirId, fallback) => {
  if (dirId == null) return fallback;
  const r = list(ctx.line(dirId)?.DirectionRatios).map((n) => Number(v(n)));
  return norm([r[0] ?? 0, r[1] ?? 0, r[2] ?? 0]);
};

/** IfcAxis2Placement3D eller 2D -> matrise. */
function axisPlacement(ctx, id, unit) {
  const p = ctx.line(id);
  if (!p) return IDENTITY;
  const o = coords(ctx, ref(p.Location), unit);
  const z = direction(ctx, ref(p.Axis), [0, 0, 1]);
  const refDir = direction(ctx, ref(p.RefDirection), [1, 0, 0]);
  const x = norm(sub(refDir, scale(z, dot(refDir, z))));
  return { o, x, y: cross(z, x), z };
}

/** IfcLocalPlacement-kjede -> matrise i prosjektkoordinater. */
function placementMatrix(ctx, id, unit, depth = 0) {
  const p = ctx.line(id);
  if (!p || depth > 50) return IDENTITY;
  const parent = ref(p.PlacementRelTo) != null ? placementMatrix(ctx, ref(p.PlacementRelTo), unit, depth + 1) : IDENTITY;
  return compose(parent, axisPlacement(ctx, ref(p.RelativePlacement), unit));
}

/** Hvor ligger senteret av veggkroppen på tvers (lokal y), ut fra profilet i 'Body'? */
function bodyCenterY(ctx, wall, unit) {
  for (const rep of representations(ctx, wall)) {
    if (v(rep.RepresentationIdentifier) !== 'Body') continue;
    for (const it of list(rep.Items)) {
      const solidId = findSolid(ctx, ref(it));
      if (solidId == null) continue;
      const solid = ctx.line(solidId);
      const Ms = ref(solid.Position) != null ? axisPlacement(ctx, ref(solid.Position), unit) : IDENTITY;
      const profId = ref(solid.SweptArea);
      const kind = ctx.typeName(profId);
      const prof = ctx.line(profId);
      let pts = [];
      if (kind === 'IFCRECTANGLEPROFILEDEF') {
        const P = ref(prof.Position) != null ? axisPlacement(ctx, ref(prof.Position), unit) : IDENTITY;
        const hx = (Number(v(prof.XDim)) * unit.toMm) / 2;
        const hy = (Number(v(prof.YDim)) * unit.toMm) / 2;
        pts = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map((q) => apply(P, [q[0], q[1], 0]));
      } else if (kind === 'IFCARBITRARYCLOSEDPROFILEDEF') {
        const curveId = ref(prof.OuterCurve);
        if (ctx.typeName(curveId) === 'IFCPOLYLINE') {
          pts = list(ctx.line(curveId).Points).map((q) => coords(ctx, ref(q), unit));
        }
      }
      if (!pts.length) continue;
      const ys = pts.map((q) => apply(Ms, q)[1]);
      return (Math.min(...ys) + Math.max(...ys)) / 2;
    }
  }
  return null;
}

/**
 * Veggens senterlinje i prosjektkoordinater (mm):
 * { p0, p1, z, curved, approx, centerFromBody }
 * curved = buet vegg (grupperes ikke automatisk).
 */
function wallGeometry(ctx, wallId, unit, length) {
  const wall = ctx.line(wallId);
  if (ref(wall.ObjectPlacement) == null) return null;
  const M = placementMatrix(ctx, ref(wall.ObjectPlacement), unit);

  let pts = null;
  let curved = false;
  for (const rep of representations(ctx, wall)) {
    if (v(rep.RepresentationIdentifier) !== 'Axis') continue;
    for (const it of list(rep.Items)) {
      const itemId = ref(it);
      const t = ctx.typeName(itemId);
      if (t === 'IFCPOLYLINE') {
        pts = list(ctx.line(itemId).Points).map((q) => coords(ctx, ref(q), unit));
      } else if (t === 'IFCTRIMMEDCURVE' || t === 'IFCCOMPOSITECURVE') {
        curved = true;
      }
    }
  }
  if (curved && !pts) return { curved: true };

  let approx = false;
  if (!pts || pts.length < 2) {
    // Ingen akse: anta at veggen går langs lokal x fra origo (vanlig i Revit og Archicad).
    if (!length) return null;
    pts = [[0, 0, 0], [length.mm, 0, 0]];
    approx = true;
  }
  if (pts.length > 2) curved = true; // knekt akse: ikke rett vegg

  const a = pts[0];
  const b = pts[pts.length - 1];
  const centerY = bodyCenterY(ctx, wall, unit);
  const dy = centerY == null ? 0 : centerY - (a[1] + b[1]) / 2;
  const w0 = apply(M, [a[0], a[1] + dy, 0]);
  const w1 = apply(M, [b[0], b[1] + dy, 0]);
  return {
    p0: [w0[0], w0[1]],
    p1: [w1[0], w1[1]],
    z: w0[2],
    vertical: Math.abs(M.z[2]) > 0.99,
    curved,
    approx,
    centerFromBody: centerY != null,
  };
}

// ---------- materialsjikt ----------

function readLayers(ctx, idx, unit, elementId) {
  let matId = idx.materials.get(elementId);
  // Ingen materiale på veggen? Prøv typen.
  if (matId == null) {
    const typeId = idx.types.get(elementId);
    if (typeId != null) matId = idx.materials.get(typeId);
  }
  if (matId == null) return null;

  let setId = matId;
  if (ctx.typeName(matId) === 'IFCMATERIALLAYERSETUSAGE') setId = ref(ctx.line(matId).ForLayerSet);
  if (ctx.typeName(setId) !== 'IFCMATERIALLAYERSET') return null;

  const set = ctx.line(setId);
  const layers = list(set.MaterialLayers).map((r, i) => {
    const layerId = ref(r);
    const layer = ctx.line(layerId);
    const matId = ref(layer.Material);
    const mat = ctx.line(matId);
    const raw = Number(v(layer.LayerThickness));
    return {
      index: i + 1,
      name: mat ? v(mat.Name) ?? null : null,
      materialId: matId,
      layerId,
      thickness: lengthField(raw, unit, {
        entity: 'IfcMaterialLayer',
        expressId: layerId,
        globalId: null,
        path: `IfcMaterialLayerSet #${setId} → sjikt ${i + 1}.LayerThickness`,
      }),
      raw,
    };
  });
  const totalRaw = layers.reduce((s, l) => s + l.raw, 0);
  return {
    setName: v(set.LayerSetName) ?? null,
    setId,
    layers,
    total: lengthField(totalRaw, unit, {
      entity: 'IfcMaterialLayerSet',
      expressId: setId,
      globalId: null,
      path: 'Sum av MaterialLayers.LayerThickness',
    }),
  };
}

// ---------- vegg og stender ----------

function storeyName(ctx, idx, id) {
  const sid = idx.storeys.get(id);
  return sid != null ? v(ctx.line(sid).Name) ?? null : null;
}

function typeName(ctx, idx, id) {
  const tid = idx.types.get(id);
  return tid != null ? v(ctx.line(tid).Name) ?? null : null;
}

function readWall(ctx, idx, unit, id) {
  const line = ctx.line(id);
  const layers = readLayers(ctx, idx, unit, id);
  const length = qtoLength(ctx, idx, unit, id, 'Length') ?? axisLength(ctx, id, unit);

  const isExtHit = findProp(ctx, idx, id, 'Pset_WallCommon', 'IsExternal');
  const isExternal = isExtHit
    ? {
        value: isExtHit.value === true || isExtHit.value === 'T' || isExtHit.value === '.T.',
        source: sourceFor(ctx, isExtHit.owner, `Pset_WallCommon.IsExternal${isExtHit.owner === id ? '' : ' (fra typen)'}`),
      }
    : null;

  return {
    expressId: id,
    globalId: v(line.GlobalId) ?? null,
    entity: ctx.entityName(id),
    name: v(line.Name) ?? null,
    typeName: typeName(ctx, idx, id),
    storey: storeyName(ctx, idx, id),
    isExternal,
    typeId: idx.types.get(id) ?? null,
    length,
    height: qtoLength(ctx, idx, unit, id, 'Height') ?? extrusionHeight(ctx, id, unit),
    thickness: qtoLength(ctx, idx, unit, id, 'Width') ?? layers?.total ?? null,
    layers,
    geom: wallGeometry(ctx, id, unit, length),
  };
}

function readColumn(ctx, idx, id) {
  const line = ctx.line(id);
  return {
    expressId: id,
    globalId: v(line.GlobalId) ?? null,
    entity: 'IfcColumn',
    name: v(line.Name) ?? null,
    typeName: typeName(ctx, idx, id),
    storey: storeyName(ctx, idx, id),
  };
}
