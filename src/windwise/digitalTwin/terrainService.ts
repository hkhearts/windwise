export interface TerrainGridData {
  status: 'connected' | 'estimated_fallback';
  source: string;
  gridSize: number;
  halfSpanDeg: number;
  spanMetersApprox: number;
  centerLat: number;
  centerLon: number;
  centerElevationM: number;
  minElevationM: number;
  maxElevationM: number;
  reliefM: number;
  elevations: number[]; // row-major gridSize * gridSize (North -> South, West -> East)
  retrievedAt: string;
  reconstructionNote: string;
}

const inflightTerrainMap = new Map<string, Promise<TerrainGridData>>();

export async function fetchSiteTerrainGrid(
  lat: number,
  lon: number,
  fallbackElevM: number | null
): Promise<TerrainGridData> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const existing = inflightTerrainMap.get(key);
  if (existing) return existing;

  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `/api/terrain/grid?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
        );
        if (res.ok) {
          const data = (await res.json()) as TerrainGridData;
          if (data.status === 'connected' && data.elevations.length === data.gridSize * data.gridSize) {
            return data;
          }
        }
      } catch {
        // retry once on transient upstream error
      }
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }

    const base = fallbackElevM ?? 105;
    const gridSize = 9;
    const elevations = new Array<number>(gridSize * gridSize).fill(base);
    return {
      status: 'estimated_fallback' as const,
      source: 'Flat elevation fallback (DEM API unreachable / offline)',
      gridSize,
      halfSpanDeg: 0.008,
      spanMetersApprox: 1780,
      centerLat: lat,
      centerLon: lon,
      centerElevationM: base,
      minElevationM: base,
      maxElevationM: base,
      reliefM: 0,
      elevations,
      retrievedAt: new Date().toISOString(),
      reconstructionNote:
        'Terrain elevation grid could not be retrieved live; displaying flat reference plane at site elevation.',
    };
  })();

  inflightTerrainMap.set(key, task);
  try {
    return await task;
  } finally {
    inflightTerrainMap.delete(key);
  }
}

/**
 * Samples bilinearly interpolated ground elevation (meters AMSL) at local terrain offset (x, z)
 * where x ∈ [-halfScene, +halfScene] (West -> East) and z ∈ [-halfScene, +halfScene] (North -> South).
 */
export function sampleTerrainElevationM(
  grid: TerrainGridData,
  offsetXNorm: number, // -1 .. +1
  offsetZNorm: number // -1 .. +1
): number {
  const n = grid.gridSize;
  const fx = Math.max(0, Math.min(n - 1, ((offsetXNorm + 1) * 0.5) * (n - 1)));
  const fz = Math.max(0, Math.min(n - 1, ((offsetZNorm + 1) * 0.5) * (n - 1)));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(n - 1, x0 + 1);
  const z1 = Math.min(n - 1, z0 + 1);
  const tx = fx - x0;
  const tz = fz - z0;

  const h00 = grid.elevations[z0 * n + x0] ?? grid.centerElevationM;
  const h10 = grid.elevations[z0 * n + x1] ?? grid.centerElevationM;
  const h01 = grid.elevations[z1 * n + x0] ?? grid.centerElevationM;
  const h11 = grid.elevations[z1 * n + x1] ?? grid.centerElevationM;

  const top = h00 + tx * (h10 - h00);
  const bot = h01 + tx * (h11 - h01);
  return top + tz * (bot - top);
}
