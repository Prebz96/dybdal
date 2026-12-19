import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIfcApi, readIfc } from '../src/ifc-reader.js';

const bytes = new Uint8Array(readFileSync(new URL('./fixtures/test-cm.ifc', import.meta.url)));
const api = await createIfcApi();
const model = readIfc(api, bytes);
const byName = (n) => model.walls.find((w) => w.name.startsWith(n));

test('leser enhet cm fra IfcUnitAssignment', () => {
  assert.equal(model.unit.name, 'cm');
  assert.equal(model.unit.toMm, 10);
  assert.equal(model.unit.fromModel, true);
});

test('finner 3 vegger og 1 stender', () => {
  assert.equal(model.walls.length, 3);
  assert.equal(model.columns.length, 1);
});

test('yttervegg: mengder fra Qto, regnet om fra cm til mm', () => {
  const w = byName('Basic Wall:Yttervegg');
  assert.equal(w.isExternal.value, true);
  assert.equal(w.length.mm, 9100);
  assert.equal(w.height.mm, 2400);
  assert.equal(w.thickness.mm, 198);
  assert.equal(w.length.source.path, 'Qto_WallBaseQuantities.Length');
  assert.equal(w.length.source.globalId, '3vB2YO$MX4xv5uCqZZG05x');
  assert.equal(w.typeName, 'Basic Wall:Yttervegg 48x198');
  assert.equal(w.storey, 'Plan 1');
});

test('innervegg: reserve fra geometri, materialsjikt og typens Pset', () => {
  const w = byName('Basic Wall:Innervegg');
  assert.equal(w.isExternal.value, false);
  assert.match(w.isExternal.source.path, /fra typen/);
  assert.equal(w.length.mm, 3650);
  assert.match(w.length.source.path, /Axis/);
  assert.equal(w.height.mm, 2400);
  assert.ok(Math.abs(w.thickness.mm - 123) < 1e-9);
  assert.equal(w.layers.layers.length, 3);
});

test('vegg uten data: alt mangler (null), ingen gjetting', () => {
  const w = byName('Vegg uten data');
  assert.equal(w.length, null);
  assert.equal(w.height, null);
  assert.equal(w.thickness, null);
  assert.equal(w.isExternal, null);
});
