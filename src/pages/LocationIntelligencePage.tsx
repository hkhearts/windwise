import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Compass, MapPin, Play, Plus, Search } from 'lucide-react';
import { usePlatformStore } from '../store/usePlatformStore';
import { PageHeader } from './sharedUi';

interface SearchHit {
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
  elevationM: number | null;
  country?: string;
  region?: string;
  source: string;
}

export const LocationIntelligencePage: React.FC = () => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  const locations = usePlatformStore((s) => s.locations);
  const activeLocation = usePlatformStore((s) => s.activeLocation);
  const selectLocation = usePlatformStore((s) => s.selectLocation);
  const addAndActivateLocation = usePlatformStore((s) => s.addAndActivateLocation);
  const runFullLocationWorkflow = usePlatformStore((s) => s.runFullLocationWorkflow);
  const workflowBusy = usePlatformStore((s) => s.workflowBusy);
  const workflowMessage = usePlatformStore((s) => s.workflowMessage);

  const [baseLayer, setBaseLayer] = useState<'osm' | 'satellite' | 'terrain'>('osm');
  const [searchQuery, setSearchQuery] = useState('Rajapalayam, Tamil Nadu');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const [draftName, setDraftName] = useState(activeLocation.name);
  const [draftLat, setDraftLat] = useState(activeLocation.latitude.toString());
  const [draftLon, setDraftLon] = useState(activeLocation.longitude.toString());
  const [draftElev, setDraftElev] = useState(activeLocation.elevationM.toString());
  const [draftTerrain, setDraftTerrain] = useState(activeLocation.terrainCategory);
  const [draftAlpha, setDraftAlpha] = useState(activeLocation.windShearAlpha.toString());
  const [draftZ0, setDraftZ0] = useState(activeLocation.roughnessZ0M.toString());

  useEffect(() => {
    setDraftName(activeLocation.name);
    setDraftLat(activeLocation.latitude.toFixed(5));
    setDraftLon(activeLocation.longitude.toFixed(5));
    setDraftElev(activeLocation.elevationM.toFixed(1));
    setDraftTerrain(activeLocation.terrainCategory);
    setDraftAlpha(activeLocation.windShearAlpha.toString());
    setDraftZ0(activeLocation.roughnessZ0M.toString());
  }, [activeLocation]);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [activeLocation.latitude, activeLocation.longitude],
      zoom: 12,
    });
    mapRef.current = map;

    const marker = L.circleMarker([activeLocation.latitude, activeLocation.longitude], {
      radius: 9,
      color: '#1d4ed8',
      weight: 3,
      fillColor: '#60a5fa',
      fillOpacity: 0.75,
    })
      .addTo(map)
      .bindPopup(`<b>${activeLocation.name}</b><br/>${activeLocation.latitude.toFixed(4)}°, ${activeLocation.longitude.toFixed(4)}°`);
    markerRef.current = marker;

    map.on('click', async (ev: L.LeafletMouseEvent) => {
      const lat = Number(ev.latlng.lat.toFixed(5));
      const lon = Number(ev.latlng.lng.toFixed(5));
      setDraftLat(String(lat));
      setDraftLon(String(lon));
      setDraftName(`Candidate Site (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`);
      marker.setLatLng([lat, lon]);
      try {
        const res = await fetch(`/api/location/elevation?lat=${lat}&lon=${lon}`);
        if (res.ok) {
          const d = (await res.json()) as { elevationM: number | null };
          if (d.elevationM !== null) setDraftElev(String(Math.round(d.elevationM)));
        }
      } catch {
        // Ignore offline elevation lookup failure
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Update tile layer cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.eachLayer((layer) => {
      if (layer instanceof L.TileLayer) map.removeLayer(layer);
    });
    const tileConfigs = {
      osm: {
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attr: '© OpenStreetMap contributors',
      },
      satellite: {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attr: 'Tiles © Esri World Imagery (Geographic Context Only)',
      },
      terrain: {
        url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        attr: '© OpenTopoMap',
      },
    };
    const cfg = tileConfigs[baseLayer];
    L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: 18 }).addTo(map);
  }, [baseLayer]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([activeLocation.latitude, activeLocation.longitude]);
    marker.setPopupContent(
      `<b>${activeLocation.name}</b><br/>Lat ${activeLocation.latitude.toFixed(4)}°, Lon ${activeLocation.longitude.toFixed(4)}°<br/>Elevation ${activeLocation.elevationM} m`
    );
    map.setView([activeLocation.latitude, activeLocation.longitude], map.getZoom());
  }, [activeLocation]);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/location/geocode?q=${encodeURIComponent(searchQuery)}`);
      if (res.ok) {
        const data = (await res.json()) as { results: SearchHit[] };
        setSearchHits(data.results || []);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSaveSite = async () => {
    const lat = Number(draftLat);
    const lon = Number(draftLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    await addAndActivateLocation({
      name: draftName.trim() || `Site (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`,
      region: 'Custom Site',
      country: 'India',
      latitude: lat,
      longitude: lon,
      elevationM: Number(draftElev) || 0,
      terrainCategory: draftTerrain,
      roughnessZ0M: Number(draftZ0) || 0.05,
      windShearAlpha: Number(draftAlpha) || 0.143,
      notes: 'Selected on Location Intelligence interactive GIS map.',
    });
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="Location Intelligence & Geographic Site Selection"
        subtitle="Select exact turbine candidate coordinates, switch terrain/satellite context layers (context only — never treated as measured wind speed), inspect DEM elevation, and trigger end-to-end site calibration."
        actions={
          <button
            disabled={workflowBusy}
            onClick={() => void runFullLocationWorkflow(activeLocation)}
            className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {workflowBusy ? 'Running Workflow...' : 'Run Location -> Data -> Synthetic Workflow'}
          </button>
        }
      />

      {workflowMessage && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium">
          {workflowMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
                placeholder="Search town, railway junction, or district..."
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-blue-500"
              />
              <button
                onClick={() => void handleSearch()}
                disabled={searching}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                {searching ? 'Searching...' : 'Search'}
              </button>
            </div>
            <div className="flex items-center gap-1">
              {(['osm', 'satellite', 'terrain'] as const).map((layer) => (
                <button
                  key={layer}
                  onClick={() => setBaseLayer(layer)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize cursor-pointer ${
                    baseLayer === layer
                      ? 'bg-blue-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {layer}
                </button>
              ))}
            </div>
          </div>

          {searchHits.length > 0 && (
            <div className="p-2.5 bg-blue-50/60 border-b border-blue-100 flex flex-wrap gap-2">
              {searchHits.map((hit, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setDraftName(hit.name);
                    setDraftLat(String(hit.latitude));
                    setDraftLon(String(hit.longitude));
                    if (hit.elevationM !== null) setDraftElev(String(Math.round(hit.elevationM)));
                    mapRef.current?.setView([hit.latitude, hit.longitude], 13);
                    markerRef.current?.setLatLng([hit.latitude, hit.longitude]);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-slate-700 hover:bg-blue-100 cursor-pointer"
                >
                  {hit.name} ({hit.latitude.toFixed(3)}, {hit.longitude.toFixed(3)}) • Elev{' '}
                  {hit.elevationM !== null ? `${Math.round(hit.elevationM)} m` : 'N/A'}
                </button>
              ))}
            </div>
          )}

          <div ref={mapElRef} className="w-full h-[430px] z-0" />

          <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex justify-between">
            <span>Click anywhere on the map to sample candidate coordinates & DEM elevation.</span>
            <span>Satellite/map imagery provides geographic context only (zero meteorological data).</span>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <MapPin className="w-4 h-4 text-blue-600" />
              Site Coordinate & Roughness Editor
            </div>

            <div className="space-y-2 text-xs">
              <label className="block">
                <span className="text-slate-600 font-medium">Site Name</span>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-slate-600 font-medium">Latitude (°N)</span>
                  <input
                    value={draftLat}
                    onChange={(e) => setDraftLat(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600 font-medium">Longitude (°E)</span>
                  <input
                    value={draftLon}
                    onChange={(e) => setDraftLon(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-slate-600 font-medium">Elevation (m AMSL)</span>
                  <input
                    value={draftElev}
                    onChange={(e) => setDraftElev(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600 font-medium">Shear α</span>
                  <input
                    value={draftAlpha}
                    onChange={(e) => setDraftAlpha(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-slate-600 font-medium">Terrain Category</span>
                  <select
                    value={draftTerrain}
                    onChange={(e) =>
                      setDraftTerrain(e.target.value as typeof draftTerrain)
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300"
                  >
                    <option value="open_rural">Open Rural (z0=0.05m)</option>
                    <option value="suburban_trees">Suburban / Trees (0.35m)</option>
                    <option value="coastal_flat">Coastal Flat (0.01m)</option>
                    <option value="complex_hills">Western Ghats Foothills</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-slate-600 font-medium">Roughness z₀ (m)</span>
                  <input
                    value={draftZ0}
                    onChange={(e) => setDraftZ0(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
              </div>
            </div>

            <button
              onClick={() => void handleSaveSite()}
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save & Activate Site Coordinates
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 mb-2">
              <Compass className="w-4 h-4 text-purple-600" />
              Saved Candidate Sites Comparison
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {locations.map((loc) => (
                <button
                  key={loc.id}
                  onClick={() => selectLocation(loc)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    loc.id === activeLocation.id
                      ? 'bg-blue-50 border-blue-300 text-blue-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-semibold">{loc.name}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {loc.latitude.toFixed(4)}°, {loc.longitude.toFixed(4)}° • {loc.elevationM} m • α={loc.windShearAlpha}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
