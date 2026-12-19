import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIfcApi, readIfc } from '../src/ifc-reader.js';
import { fmtM, fmtMm, parseDim, groupWalls, carpenterWalls } from '../src/walls.js';

const api = await createIfcApi();
const load = (f) => readIfc(api, new Uint8Array(readFileSync(new URL(`./fixtures/${f}`, import.meta.url))));

test('byggeplass-tall', () => {
  assert.equal(fmtM(9100), '9,1 m');
  assert.equal(fmtM(3650), '3,65 m');
  assert.equal(fmtM(2400), '2,4 m');
  assert.equal(fmtMm(198), '198 mm');
  assert.equal(fmtMm(12.5), '12,5 mm');
});

test('dimensjon leses fra navn, ellers null', () => {
  assert.equal(parseDim('Basic Wall:Bindingsverk 48x198:1001'), '48×198');
  assert.equal(parseDim('Stendere 48 X 98'), '48×98');
  assert.equal(parseDim('Gips 12,5'), null);
  assert.equal(parseDim(null), null);
});

test('Revit-stil: 3 sjikt-vegger blir én tømrervegg, de andre står alene', () => {
  const m = load('revit-sjikt-cm.ifc');
  const groups = groupWalls(m.walls);
  assert.equal(groups.length, 3);
  const cw = carpenterWalls(m.walls, groups);
  const ytter = cw.find((w) => w.members.length === 3);
  assert.ok(ytter, 'fant ikke gruppa med 3 sjikt');
  assert.equal(ytter.kind.label, 'Yttervegg');
  assert.equal(ytter.dimension.text, '48×198');
  assert.equal(ytter.frame.name, 'Basic Wall:Bindingsverk 48x198:1001');
  assert.equal(ytter.frameChosenBy, 'navn');
  assert.equal(ytter.length.mm, 5000);
  assert.equal(ytter.frameThickness.mm, 198);
  assert.ok(Math.abs(ytter.totalThickness.mm - 233.5) < 1e-9);
  assert.equal(ytter.layers.length, 3);
  // yttervegg sorteres først
  assert.equal(cw[0], ytter);
});

test('Archicad-stil (IFC2x3, mm): sjikt inni veggen, stendersjikt funnet på navn', () => {
  const m = load('archicad-2x3-mm.ifc');
  assert.equal(m.unit.name, 'mm');
  const cw = carpenterWalls(m.walls);
  assert.equal(cw.length, 2, 'vinkelrette vegger skal ikke slås sammen');
  const [ytter, inner] = cw;
  assert.equal(ytter.kind.label, 'Yttervegg');
  assert.equal(ytter.length.mm, 4200);
  assert.equal(ytter.length.source.path, 'BaseQuantities.Length');
  assert.equal(ytter.dimension.text, '48×198');
  assert.equal(ytter.dimension.source.entity, 'IfcMaterial');
  assert.equal(ytter.frameThickness.mm, 198);
  assert.equal(ytter.totalThickness.mm, 250);
  assert.equal(ytter.layers.length, 5);
  assert.equal(ytter.layers.filter((l) => l.isFrame).length, 1);
  assert.equal(inner.kind.label, 'Innervegg');
  assert.equal(inner.dimension.text, '48×98');
  assert.equal(inner.length.mm, 3000); // fra aksen, ingen Qto
});

test('vegg uten data gir null-felt (Mangler i modellen)', () => {
  const m = load('test-cm.ifc');
  const cw = carpenterWalls(m.walls);
  const empty = cw.find((w) => w.frame.name === 'Vegg uten data');
  assert.equal(empty.kind, null);
  assert.equal(empty.length, null);
  assert.equal(empty.dimension, null);
});
