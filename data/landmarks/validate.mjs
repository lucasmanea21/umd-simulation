import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const records = JSON.parse(readFileSync(new URL('./landmarks.json', import.meta.url), 'utf8'));
const text = value => typeof value === 'string' && value.trim().length > 0;
const https = value => {
  if (!text(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const positive = value => finite(value) && value > 0;
const positiveInt = value => Number.isInteger(value) && value > 0;
const nonnegativeInt = value => Number.isInteger(value) && value >= 0;
const year = value => positiveInt(value) && value >= 1700 && value <= 2100;
const list = (value, check) => Array.isArray(value) && value.every(check);
const optional = check => value => value === null || check(value);
const oneOf = (...values) => value => values.includes(value);
const color = value => text(value) && /^#[a-f0-9]{6}$/i.test(value);
const bool = value => typeof value === 'boolean';
const shape = (value, types, partial = false) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => Object.hasOwn(types, key)) &&
  Object.entries(types).every(([key, check]) => partial && !Object.hasOwn(value, key) || check(value[key]));

const porticoFields = {
  columns: oneOf(2, 4, 6), order: oneOf('doric', 'ionic'), pediment: bool, oculus: bool,
  width: positive, height: positive, depth: positive, stepRise: value => finite(value) && value >= 0,
};
const cupolaFields = {
  type: oneOf('octagonal', 'square', 'steeple'), roof: oneOf('dome', 'bell', 'spire'),
  finish: oneOf('white', 'copper'), width: positive, height: positive, weathervane: bool,
  offsetTowardFront: finite, clock: bool,
};
const facadeFields = {
  floors: positiveInt, bays: positiveInt, height: positive, floorHeight: positive,
  windowSpacing: positive, windowWidth: positive, windowHeight: positive,
  frontEdge: nonnegativeInt, frontBearing: value => finite(value) && value >= 0 && value < 360,
  brickColor: color, trimColor: color, brickBond: oneOf('running', 'flemish'),
  panes: oneOf(6, 12), shutters: oneOf('green', 'black'), lintel: oneOf('flat', 'keystone'),
  roofType: oneOf('gable', 'hip', 'flat'), roofRise: positive, dormers: nonnegativeInt, chimneys: nonnegativeInt,
  balustrade: bool, quoins: bool, lod: oneOf('high', 'low'),
  portico: value => value === false || shape(value, porticoFields, true) && porticoFields.columns(value.columns),
  cupola: value => value === false || shape(value, cupolaFields, true) && cupolaFields.type(value.type),
};

const sourceFields = {
  url: https, title: text, accessed: date, fields: value => list(value, text) && value.length > 0,
};
const photoFields = {
  title: value => text(value) && value.startsWith('File:'),
  pageUrl: value => https(value) && new URL(value).hostname === 'commons.wikimedia.org',
  fileUrl: value => https(value) && new URL(value).hostname === 'upload.wikimedia.org',
  author: text,
  license: value => shape(value, {
    shortName: name => text(name) && /^(?:CC BY(?:-SA)? \d\.\d|CC0|CC 0|Public domain)$/.test(name),
    url: https,
  }),
  attributionRequired: bool,
};

const landmarkFields = {
  id: value => text(value) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value),
  name: text,
  aliases: value => list(value, text),
  kind: oneOf('building', 'venue', 'landscape', 'sculpture', 'fountain'),
  umdBuildingNumber: optional(value => text(value) && /^\d{3}$/.test(value)),
  approxLatLon: value => list(value, finite) && value.length === 2 &&
    value[0] >= 38.980 && value[0] <= 38.998 && value[1] >= -76.956 && value[1] <= -76.925,
  osmIds: value => list(value, item => text(item) && /^(?:node|way|relation)\/[1-9]\d*$/.test(item)),
  yearBuilt: optional(year),
  yearsRenovated: value => list(value, year),
  architect: optional(text),
  style: optional(text),
  floors: optional(positiveInt),
  heightM: optional(positive),
  whatsInside: optional(text),
  notableFeatures: value => list(value, text),
  facadeHints: optional(value => shape(value, facadeFields, true)),
  confidence: oneOf('low', null),
  notes: value => list(value, text),
  sources: value => list(value, entry => shape(entry, sourceFields)) && value.length > 0,
  referencePhotos: value => list(value, entry => shape(entry, photoFields)) && value.length <= 4,
};

assert(Array.isArray(records) && records.length >= 25 && records.length <= 40, 'Expected 25–40 landmarks');
const ids = new Set();
const osmIds = new Set();
const sourced = ['approxLatLon', 'osmIds', 'umdBuildingNumber', 'yearBuilt', 'yearsRenovated', 'architect',
  'style', 'floors', 'heightM', 'whatsInside', 'notableFeatures', 'facadeHints', 'referencePhotos'];
for (const record of records) {
  const label = record?.id ?? `record ${ids.size + 1}`;
  assert(record && typeof record === 'object', `${label}: expected object`);
  for (const key of Object.keys(record)) assert(Object.hasOwn(landmarkFields, key), `${label}: unexpected ${key}`);
  for (const [key, check] of Object.entries(landmarkFields)) assert(check(record[key]), `${label}: invalid ${key}`);
  assert(!ids.has(label), `Duplicate landmark ${label}`);
  ids.add(label);
  for (const id of record.osmIds) {
    assert(!osmIds.has(id), `Duplicate OSM object ${id}`);
    osmIds.add(id);
    assert(record.sources.some(s => s.url === `https://www.openstreetmap.org/${id}` &&
      s.fields.includes('osmIds')), `${label}: missing source for ${id}`);
  }
  const fields = record.sources.flatMap(source => source.fields);
  for (const field of fields) assert(Object.hasOwn(landmarkFields, field), `${label}: unknown source field ${field}`);
  for (const field of sourced) {
    const value = record[field];
    if (value !== null && (!Array.isArray(value) || value.length)) {
      assert(fields.includes(field), `${label}: missing source for ${field}`);
    }
  }
  if (record.confidence === 'low' || record.facadeHints) assert(record.notes.length > 0, `${label}: missing modelling note`);
  const photoTitles = new Set();
  for (const photo of record.referencePhotos) {
    assert(!photoTitles.has(photo.title), `${label}: repeated photo ${photo.title}`);
    photoTitles.add(photo.title);
    assert(record.sources.some(s => s.url === photo.pageUrl && s.fields.includes('referencePhotos')),
      `${label}: missing photo source for ${photo.title}`);
  }
}
const count = records.reduce((sum, record) => sum + record.referencePhotos.length, 0);
const uniquePhotos = new Set(records.flatMap(record => record.referencePhotos.map(photo => photo.pageUrl)));
console.log(`Validated ${records.length} landmarks, ${osmIds.size} OSM objects and ${count} photo references (${uniquePhotos.size} unique Commons files).`);
