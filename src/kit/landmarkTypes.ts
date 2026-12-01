import type { FacadeParams } from './index';

export type OsmId = `${'node' | 'way' | 'relation'}/${number}`;

export interface LandmarkSource {
  url: string;
  title: string;
  accessed: string;
  fields: string[];
}

export interface ReferencePhoto {
  title: string;
  pageUrl: string;
  fileUrl: string;
  author: string;
  license: { shortName: string; url: string };
  attributionRequired: boolean;
}

export interface Landmark {
  id: string;
  name: string;
  aliases: string[];
  kind: 'building' | 'venue' | 'landscape' | 'sculpture' | 'fountain';
  umdBuildingNumber: string | null;
  approxLatLon: [latitude: number, longitude: number];
  osmIds: OsmId[];
  yearBuilt: number | null;
  yearsRenovated: number[];
  architect: string | null;
  style: string | null;
  floors: number | null;
  heightM: number | null;
  whatsInside: string | null;
  notableFeatures: string[];
  facadeHints: FacadeParams | null;
  confidence: 'low' | null;
  notes: string[];
  sources: LandmarkSource[];
  referencePhotos: ReferencePhoto[];
}
