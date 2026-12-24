import type { VawtArchitectureId, VawtArchitectureSpec } from './types';

function bellCp(tsr: number, peakTsr: number, cpMax: number, width: number): number {
  if (tsr <= 0) return 0;
  const x = (tsr - peakTsr) / Math.max(0.2, width);
  return Math.max(0, cpMax * Math.exp(-x * x) * (tsr < 0.2 ? tsr / 0.2 : 1));
}

export const VAWT_ARCHITECTURES: Record<VawtArchitectureId, VawtArchitectureSpec> = {
  archimedean_spiral: {
    id: 'archimedean_spiral',
    name: 'AEROSPIRA Archimedean Spiral',
    principle:
      'Primary AEROSPIRA hybrid scoop-and-lift helical conical geometry capturing axial/radial momentum at low TSR and circulation lift at moderate TSR.',
    selfStarting: 'Excellent (high starting torque down to ~2.5 m/s)',
    torqueBehavior: 'Smooth low-ripple 3-blade helical torque across 360°',
    optimalTsrRange: [1.2, 2.0],
    estimatedCpMax: 0.29,
    mechanicalComplexity: 'Moderate',
    maintenanceNote: 'Compact rotor footprint; requires dynamic balancing of 3D helical shells.',
    rajapalayamSuitability:
      'Well suited to Rajapalayam moderate gusty winds (~3.2–5.4 m/s seasonal) where reliable self-starting matters.',
    isPrimaryAerospira: true,
    cpCurve: (tsr) => bellCp(tsr, 1.55, 0.29, 0.85),
  },
  savonius: {
    id: 'savonius',
    name: 'Savonius Drag Rotor',
    principle:
      'Pure drag-differential semi-cylindrical scoops relying on concave vs convex drag asymmetry.',
    selfStarting: 'Superior (self-starts at very low wind speed)',
    torqueBehavior: 'High low-speed torque; 2P cyclic ripple if two-bucket, smoother if multi-stage',
    optimalTsrRange: [0.6, 1.1],
    estimatedCpMax: 0.17,
    mechanicalComplexity: 'Low',
    maintenanceNote: 'Simple rugged sheet-metal fabrication; low RPM reduces bearing wear.',
    rajapalayamSuitability:
      'Good for micro-pumping or low-speed cut-in, but low Cp (~0.17) requires oversized rotor for 4 kW / 12 kW.',
    isPrimaryAerospira: false,
    cpCurve: (tsr) => bellCp(tsr, 0.85, 0.17, 0.55),
  },
  darrieus: {
    id: 'darrieus',
    name: 'Darrieus Troposkein Rotor',
    principle:
      'Lift-driven curved airfoil blades forming a troposkein loop to minimize centrifugal bending stress.',
    selfStarting: 'Poor (typically requires starter assist or auxiliary Savonius stage)',
    torqueBehavior: 'Low starting torque; high RPM & high cyclic torque variation',
    optimalTsrRange: [3.2, 5.0],
    estimatedCpMax: 0.35,
    mechanicalComplexity: 'High',
    maintenanceNote: 'Curved airfoil tooling and guy-wire/top bearing inspection required.',
    rajapalayamSuitability:
      'Higher peak Cp at steady strong winds, but weak self-starting in variable 3–4 m/s Rajapalayam inland winds.',
    isPrimaryAerospira: false,
    cpCurve: (tsr) => bellCp(tsr, 4.0, 0.35, 1.35),
  },
  h_rotor: {
    id: 'h_rotor',
    name: 'H-Rotor / Giromill',
    principle:
      'Straight vertical lift-driven airfoil blades mounted via radial struts to a central shaft.',
    selfStarting: 'Low to Moderate (improved with cambered/pitched blades)',
    torqueBehavior: 'Pulsating 3P blade-pass torque; higher strut bending loads',
    optimalTsrRange: [2.4, 3.8],
    estimatedCpMax: 0.33,
    mechanicalComplexity: 'Moderate',
    maintenanceNote: 'Easier blade extrusion than troposkein; check strut-to-blade root fatigue.',
    rajapalayamSuitability:
      'Strong candidate for 4 kW/12 kW urban/agricultural masts if cut-in torque assist is included.',
    isPrimaryAerospira: false,
    cpCurve: (tsr) => bellCp(tsr, 3.0, 0.33, 1.1),
  },
  helical_darrieus: {
    id: 'helical_darrieus',
    name: 'Helical Darrieus (Gorlov-style)',
    principle:
      'Twisted helical lift airfoils distributing angle-of-attack evenly around 360°.',
    selfStarting: 'Moderate (noticeably better than straight H-rotor)',
    torqueBehavior: 'Very smooth low-ripple torque and lower acoustic vibration',
    optimalTsrRange: [2.5, 3.8],
    estimatedCpMax: 0.32,
    mechanicalComplexity: 'High',
    maintenanceNote: 'Complex helical composite layup; low cyclic fatigue on shaft.',
    rajapalayamSuitability:
      'Quiet rooftop/low-tower operation at 25 ft with reduced structural vibration.',
    isPrimaryAerospira: false,
    cpCurve: (tsr) => bellCp(tsr, 3.1, 0.32, 1.15),
  },
  hybrid_savonius_darrieus: {
    id: 'hybrid_savonius_darrieus',
    name: 'Hybrid Savonius–Darrieus Rotor',
    principle:
      'Inner Savonius drag core provides startup torque while outer Darrieus lift blades extract high-TSR power.',
    selfStarting: 'Good (Savonius core initiates rotation; lift blades take over)',
    torqueBehavior: 'Broad torque band across low and medium TSR',
    optimalTsrRange: [1.8, 3.0],
    estimatedCpMax: 0.27,
    mechanicalComplexity: 'High',
    maintenanceNote: 'Heavier combined rotor mass increases shaft & lower bearing loads.',
    rajapalayamSuitability:
      'Balanced self-starting and moderate Cp for intermittent Rajapalayam wind regimes.',
    isPrimaryAerospira: false,
    cpCurve: (tsr) => bellCp(tsr, 2.35, 0.27, 1.05),
  },
};

export const VAWT_COMPARISON_LIST: VawtArchitectureSpec[] = Object.values(VAWT_ARCHITECTURES);
