import landmarks from '../../data/landmarks/landmarks.json';
import type { FacadeParams } from './index';
import type { Landmark } from './landmarkTypes';

export interface FacadePreset {
  name: string;
  /** Nominal rectangle for previewing the preset. Pass the mapped ring in the campus app. */
  footprint: { width: number; depth: number };
  params: FacadeParams;
}

function landmarkPreset(id: string, width: number, depth: number, options: FacadeParams = {}): FacadePreset {
  const landmark = (landmarks as Landmark[]).find(record => record.id === id);
  if (!landmark?.facadeHints) throw new Error(`Missing facade hints for ${id}`);
  return {
    name: landmark.name,
    footprint: { width, depth },
    params: { ...landmark.facadeHints, ...options },
  };
}

/** Nominal massing and presentation defaults. See landmark notes for photo-based approximations. */
export const facadePresets = {
  mckeldinLibrary: landmarkPreset('mckeldin-library', 58, 46, { height: 14.4 }),
  mainAdministration: landmarkPreset('main-administration', 60, 24, { height: 12.3 }),
  memorialChapel: landmarkPreset('memorial-chapel', 40, 18),
  academic: {
    name: 'Generic academic building',
    footprint: { width: 44, depth: 20 },
    params: {
      bays: 11, floors: 3, frontBearing: 180, roofType: 'hip', dormers: 3, chimneys: 2,
      quoins: true, lintel: 'keystone', brickBond: 'flemish', panes: 12,
      portico: { columns: 4, order: 'doric', pediment: true },
    },
  },
  residenceHall: {
    name: 'Generic residence hall',
    footprint: { width: 50, depth: 16 },
    params: {
      floors: 4, floorHeight: 3.2, bays: 15, roofType: 'gable', dormers: 5, chimneys: 2,
      brickColor: '#8e4839', shutters: 'green',
    },
  },
} satisfies Record<string, FacadePreset>;
