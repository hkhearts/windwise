import fs from 'node:fs';
import path from 'node:path';

export interface StoredLocation {
  id: string;
  name: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  elevationM: number;
  terrainCategory: 'open_rural' | 'suburban_trees' | 'coastal_flat' | 'complex_hills';
  roughnessZ0M: number;
  windShearAlpha: number;
  notes: string;
  createdAt: string;
}

export interface PersistedWorkspaceState {
  schemaVersion: number;
  storageMode: 'postgres' | 'local_file_store' | 'ephemeral_serverless';
  locations: StoredLocation[];
  datasetsMeta: Array<{
    id: string;
    locationId: string;
    name: string;
    sourceType: 'NASA_POWER' | 'ERA5_OPEN_METEO' | 'NIWE_UPLOAD' | 'SYNTHETIC' | 'SIMULATED_STRESS_SCENARIO';
    recordCount: number;
    refHeightM: number;
    targetHeightM: number;
    createdAt: string;
    summary: Record<string, unknown>;
  }>;
  simulationRuns: Array<Record<string, unknown>>;
  trainEvents: Array<Record<string, unknown>>;
  structuralRuns: Array<Record<string, unknown>>;
  trainedModels: Array<Record<string, unknown>>;
  validationChecks: Array<Record<string, unknown>>;
}

const DEFAULT_RAJAPALAYAM: StoredLocation = {
  id: 'loc-rajapalayam-default',
  name: 'Rajapalayam (Primary Site)',
  region: 'Tamil Nadu',
  country: 'India',
  latitude: 9.46,
  longitude: 77.52,
  elevationM: 181,
  terrainCategory: 'open_rural',
  roughnessZ0M: 0.05,
  windShearAlpha: 0.143,
  notes:
    'Default AEROSPIRA research location. Town-level reference coordinates (9.46° N, 77.52° E); site marker should be refined on Location Intelligence map before structural siting.',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function resolveStorePath(): { filePath: string; mode: 'local_file_store' | 'ephemeral_serverless' } {
  const isVercel = Boolean(process.env.VERCEL);
  if (isVercel) {
    return {
      filePath: '/tmp/aerospira-db.json',
      mode: 'ephemeral_serverless',
    };
  }
  const dir = path.resolve(process.cwd(), '.aerospira-data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return {
    filePath: path.join(dir, 'db.json'),
    mode: 'local_file_store',
  };
}

let inMemoryFallback: PersistedWorkspaceState | null = null;

function defaultState(mode: PersistedWorkspaceState['storageMode']): PersistedWorkspaceState {
  return {
    schemaVersion: 1,
    storageMode: mode,
    locations: [DEFAULT_RAJAPALAYAM],
    datasetsMeta: [],
    simulationRuns: [],
    trainEvents: [],
    structuralRuns: [],
    trainedModels: [],
    validationChecks: [],
  };
}

export function readBackendState(): PersistedWorkspaceState {
  const { filePath, mode } = resolveStorePath();
  if (inMemoryFallback) return inMemoryFallback;
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as PersistedWorkspaceState;
      parsed.storageMode = mode;
      inMemoryFallback = parsed;
      return parsed;
    }
  } catch {
    // Fall back to fresh default state
  }
  const fresh = defaultState(mode);
  inMemoryFallback = fresh;
  return fresh;
}

export function writeBackendState(next: PersistedWorkspaceState): PersistedWorkspaceState {
  const { filePath, mode } = resolveStorePath();
  const payload = { ...next, storageMode: mode };
  inMemoryFallback = payload;
  try {
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Ignore read-only disk warnings in restricted sandboxes
  }
  return payload;
}

export function appendUniqueById<T extends { id: string }>(arr: T[], item: T, maxItems = 40): T[] {
  const filtered = arr.filter((x) => x.id !== item.id);
  return [item, ...filtered].slice(0, maxItems);
}
