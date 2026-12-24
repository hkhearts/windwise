import { create } from 'zustand';
import { resolveLocationFromCoords } from './geoBoundary';
import {
  buildEngineeringSuite,
  DEFAULT_RESIDENTIAL_PROFILE,
} from './engineeringCalc';
import { evaluateRecommendation } from './recommendationEngine';
import {
  deleteLocalAssessment,
  loadLocalAssessments,
  persistAssessmentCloudOrLocal,
} from './supabaseClient';
import type {
  EngineeringSuiteResult,
  GeoLocationInfo,
  RecommendationResult,
  ResidentialProfile,
  SavedAssessment,
  WindAssessmentResponse,
} from './types';

export type WindWiseTab = 'home' | 'assessments' | 'reports' | 'profile';

export type AssessmentPhase =
  | 'idle'
  | 'locating'
  | 'geocoding'
  | 'fetching_wind'
  | 'evaluating'
  | 'done'
  | 'outside_boundary'
  | 'permission_denied'
  | 'poor_accuracy'
  | 'error';

export interface WindWiseState {
  activeTab: WindWiseTab;
  setActiveTab: (tab: WindWiseTab) => void;

  phase: AssessmentPhase;
  phaseMessage: string;
  errorDetail: string;

  profile: ResidentialProfile;
  updateProfile: (patch: Partial<ResidentialProfile>) => void;

  location: GeoLocationInfo | null;
  windData: WindAssessmentResponse | null;
  recommendation: RecommendationResult | null;
  suite: EngineeringSuiteResult | null;
  reportsGenerated: boolean;

  savedAssessments: SavedAssessment[];
  activeAssessmentId: string | null;
  lastSaveMode: 'supabase' | 'local_offline' | null;
  digitalTwinOpen: boolean;
  openDigitalTwin: () => void;
  closeDigitalTwin: () => void;

  startFindMyLocation: () => void;
  runAssessmentForCoordinates: (lat: number, lon: number, accuracyM: number) => Promise<void>;
  generateProjectReports: () => Promise<void>;
  openSavedAssessment: (item: SavedAssessment) => void;
  removeSavedAssessment: (id: string) => void;
  resetToHome: () => void;
  isOffline: boolean;
  setIsOffline: (offline: boolean) => void;
}

export const useWindWiseStore = create<WindWiseState>((set, get) => ({
  activeTab: 'home',
  setActiveTab: (activeTab) => set({ activeTab }),

  phase: 'idle',
  phaseMessage: '',
  errorDetail: '',

  profile: DEFAULT_RESIDENTIAL_PROFILE,
  updateProfile: (patch) => {
    const nextProfile = { ...get().profile, ...patch };
    set({ profile: nextProfile });
    const { location, windData } = get();
    if (location && windData && windData.status === 'connected') {
      const recommendation = evaluateRecommendation({ windData, profile: nextProfile });
      const suite = buildEngineeringSuite({
        location,
        windData,
        recommendation,
        profile: nextProfile,
      });
      set({ recommendation, suite });
    }
  },

  location: null,
  windData: null,
  recommendation: null,
  suite: null,
  reportsGenerated: false,

  savedAssessments: loadLocalAssessments(),
  activeAssessmentId: null,
  lastSaveMode: null,
  digitalTwinOpen: false,
  openDigitalTwin: () => set({ digitalTwinOpen: true, activeTab: 'home' }),
  closeDigitalTwin: () => set({ digitalTwinOpen: false }),

  isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  setIsOffline: (isOffline) => set({ isOffline }),

  resetToHome: () =>
    set({
      activeTab: 'home',
      phase: 'idle',
      phaseMessage: '',
      errorDetail: '',
    }),

  startFindMyLocation: () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      set({
        phase: 'error',
        errorDetail: 'Geolocation API is not supported on this browser.',
      });
      return;
    }

    set({
      phase: 'locating',
      phaseMessage: 'Identifying your location...',
      errorDetail: '',
      reportsGenerated: false,
    });

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        if (accuracy > 2500) {
          set({
            phase: 'poor_accuracy',
            phaseMessage: `Location accuracy is low (±${Math.round(accuracy)} m).`,
            errorDetail: `Received ±${Math.round(accuracy)} m accuracy. Move outdoors or enable high-accuracy GPS, then retry — or proceed with current coordinates.`,
            location: {
              latitude,
              longitude,
              accuracyM: Math.round(accuracy),
              address: `${latitude.toFixed(5)}° N, ${longitude.toFixed(5)}° E`,
              locality: '',
              city: '',
              district: '',
              state: '',
              country: 'India',
              elevationM: null,
              withinSivakasiBoundary: false,
              distanceFromSivakasiCenterKm: 0,
              boundaryNote: 'Accuracy too low for automatic boundary confirmation.',
              source: 'Browser Geolocation API',
              capturedAt: new Date().toISOString(),
            },
          });
          return;
        }
        void get().runAssessmentForCoordinates(latitude, longitude, accuracy);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          set({
            phase: 'permission_denied',
            phaseMessage: 'Location permission denied.',
            errorDetail:
              'Please allow location access in your browser site settings (lock icon near address bar) or phone settings, then tap Find My Location again.',
          });
        } else {
          set({
            phase: 'error',
            phaseMessage: 'Unable to retrieve GPS position.',
            errorDetail:
              err.message ||
              'GPS signal is unavailable. Enable device location services and retry.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  },

  runAssessmentForCoordinates: async (lat, lon, accuracyM) => {
    set({
      phase: 'geocoding',
      phaseMessage: 'Retrieving geographical information...',
      errorDetail: '',
      reportsGenerated: false,
    });

    const loc = await resolveLocationFromCoords({
      latitude: lat,
      longitude: lon,
      accuracyM,
    });

    set({ location: loc });

    if (loc.withinIndiaBoundary === false) {
      set({
        phase: 'outside_boundary',
        phaseMessage: 'Outside India assessment area.',
        errorDetail: loc.boundaryNote,
      });
      return;
    }

    set({
      phase: 'fetching_wind',
      phaseMessage: 'Analysing wind-resource data (NASA POWER & ERA5)...',
    });

    try {
      const res = await fetch(
        `/api/wind/assess?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
      );
      const data = (await res.json()) as WindAssessmentResponse;

      if (!res.ok || data.status !== 'connected') {
        set({
          phase: 'error',
          phaseMessage: 'Wind-resource dataset unavailable.',
          errorDetail:
            data.errorMessage ||
            'Could not retrieve verified wind-resource data for this coordinate. Please check network connectivity and retry.',
        });
        return;
      }

      set({
        windData: data,
        phase: 'evaluating',
        phaseMessage: 'Evaluating HAWT & VAWT turbine technologies...',
      });

      const recommendation = evaluateRecommendation({
        windData: data,
        profile: get().profile,
      });

      const suite = buildEngineeringSuite({
        location: loc,
        windData: data,
        recommendation,
        profile: get().profile,
      });

      set({
        recommendation,
        suite,
        phase: 'done',
        phaseMessage: 'Preparing your recommendation...',
      });

      // Save automatically to history (local + Supabase if authenticated)
      const id = `ww-${Date.now()}`;
      const record: SavedAssessment = {
        id,
        title: `${loc.locality || loc.city || loc.district || 'India Site'} (${lat.toFixed(4)}°, ${lon.toFixed(4)}°)`,
        location: loc,
        windData: data,
        recommendation,
        profile: get().profile,
        suite,
        createdAt: new Date().toISOString(),
        dataSourceTag: 'live_api',
      };
      const persisted = await persistAssessmentCloudOrLocal(record);
      set({ savedAssessments: persisted.saved, activeAssessmentId: id, lastSaveMode: persisted.mode });
    } catch (err) {
      set({
        phase: 'error',
        phaseMessage: 'Network error retrieving wind data.',
        errorDetail:
          err instanceof Error
            ? err.message
            : 'Unable to reach WindWise API. Live assessments require internet access.',
      });
    }
  },

  generateProjectReports: async () => {
    const { location, windData, profile, activeAssessmentId } = get();
    if (!location || !windData) return;
    const recommendation = evaluateRecommendation({ windData, profile });
    const suite = buildEngineeringSuite({ location, windData, recommendation, profile });
    const id = activeAssessmentId ?? `ww-${Date.now()}`;
    set({ recommendation, suite, reportsGenerated: true, activeTab: 'reports', activeAssessmentId: id });

    const record: SavedAssessment = {
      id,
      title: `${location.locality || location.city || location.district || 'India Site'} (${location.latitude.toFixed(4)}°, ${location.longitude.toFixed(4)}°)`,
      location,
      windData,
      recommendation,
      profile,
      suite,
      createdAt: new Date().toISOString(),
      dataSourceTag: 'live_api',
    };
    const persisted = await persistAssessmentCloudOrLocal(record);
    set({ savedAssessments: persisted.saved, lastSaveMode: persisted.mode });
  },

  openSavedAssessment: (item) => {
    set({
      location: item.location,
      windData: item.windData,
      recommendation: item.recommendation,
      profile: item.profile,
      suite: item.suite,
      reportsGenerated: true,
      phase: 'done',
      activeTab: 'home',
    });
  },

  removeSavedAssessment: (id) => {
    set({ savedAssessments: deleteLocalAssessment(id) });
  },
}));
