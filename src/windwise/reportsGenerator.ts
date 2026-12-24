import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import JSZip from 'jszip';
import type { EngineeringSuiteResult } from './types';

export interface StructuredReportTable {
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface ReportChartBlock {
  title: string;
  unit: string;
  bars: Array<{ label: string; value: number; color?: [number, number, number] }>;
}

export interface StructuredReportDoc {
  number: number; // 1..12
  code: string;
  title: string;
  shortDesc: string;
  summary: string;
  passages: Array<{ heading: string; body: string }>;
  metrics: Array<{ label: string; value: string }>;
  chart?: ReportChartBlock;
  tables: StructuredReportTable[];
  assumptions: string[];
  references: string[];
  disclaimer: string;
  generatedAt: string;
}

const fmtInr = (n: number) => `INR ${Math.round(n).toLocaleString('en-IN')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function buildAll12Reports(suite: EngineeringSuiteResult): StructuredReportDoc[] {
  const { location, windData, recommendation, energy, electrical, structural, boq, consumptionAndSavings, financial } = suite;
  const model = recommendation.recommendedModel ?? recommendation.bestVawt;
  const turbine = model.turbine;
  const genAt = suite.calculatedAt;
  const nasa = windData.nasaPower;
  const era5 = windData.era5;
  const niwe = windData.niweNearestGrid;

  const towerH = structural.towerHeightM;
  const mastDiaMm = turbine.ratedPowerKw >= 2.5 ? 168 : 114;
  const mastWallMm = turbine.ratedPowerKw >= 2.5 ? 6.3 : 5.0;
  const dOut = mastDiaMm / 1000;
  const dIn = dOut - (2 * mastWallMm) / 1000;
  const iMast = (Math.PI / 64) * (dOut ** 4 - dIn ** 4);
  const bendingStressMpa = ((structural.baseOverturningMomentNm * (dOut * 0.5)) / iMast) / 1e6;
  const e250YieldMpa = 250;
  const mastSafetyFactor = bendingStressMpa > 0.1 ? e250YieldMpa / bendingStressMpa : 99;
  const tipDeflMm = ((structural.estimatedThrustN * Math.pow(towerH, 3)) / (3 * 205e9 * iMast)) * 1000;
  const anchorBoltKn = Math.max(0, structural.baseOverturningMomentNm / 1000 / 0.35 / 4);
  const basePlateUtilPct = Math.min(100, (bendingStressMpa / e250YieldMpa) * 100);

  const isTN = (location.state || '').toLowerCase().includes('tamil nadu') || location.withinSivakasiBoundary;
  const utilityLabel = isTN ? 'TNPDCL / TANGEDCO' : `${location.state || 'State'} DISCOM`;

  const commonDisclaimer =
    'PRELIMINARY ENGINEERING ANALYSIS: Generated from gridded meteorological datasets (NASA POWER / ERA5 / NIWE), published or indicative turbine power curves, and Indian standards planning calculations (IS 875 Part 3, IS 732, IS 3043). Site-specific soil tests, RCC slab checks, anemometer logging, and licensed PE sign-off are required prior to construction.';

  return [
    {
      number: 1,
      code: 'WW-ENG-R01',
      title: 'Wind Resource Assessment & Boundary-Layer Analysis',
      shortDesc: 'Full meteorological narrative, shear profile physics, Weibull distribution & monthly bar visualization.',
      summary: `Atmospheric resource evaluation conducted for coordinates ${location.latitude.toFixed(5)}° N, ${location.longitude.toFixed(5)}° E (${location.address}, elevation ${location.elevationM ?? 'N/A'} m AMSL). Extrapolating reference boundary-layer speeds to a ${recommendation.estimatedHubHeightM} m residential hub yields ${recommendation.openFieldHubSpeedMs.toFixed(2)} m/s open-field and ${recommendation.obstructionDeratedHubSpeedMs.toFixed(2)} m/s after terrain-roughness derating.`,
      passages: [
        {
          heading: '1.1 Local Microclimate & Source Provenance',
          body: `The assessment location in ${location.city || location.locality || 'India'} (${location.district ? `${location.district}, ` : ''}${location.state || 'India'}) was evaluated using exact coordinates (${location.latitude.toFixed(5)} deg N, ${location.longitude.toFixed(5)} deg E). Historical hourly series were pulled live from NASA POWER (MERRA-2 reanalysis at ~0.5° resolution, mean 10 m = ${nasa?.meanWindSpeed10mMs ?? 'N/A'} m/s, 50 m = ${nasa?.meanWindSpeed50mMs ?? 'N/A'} m/s) and cross-checked against Copernicus ERA5 (10 m = ${era5?.meanWindSpeed10mMs ?? 'N/A'} m/s, 100 m = ${era5?.meanWindSpeed100mMs ?? 'N/A'} m/s). Air density is corrected for local ambient temperature (${nasa?.meanTemperatureC ?? 28.5} °C), pressure (${nasa?.meanPressureHpa ?? 998} hPa), and relative humidity (${nasa?.meanHumidityPct ?? 60}%), yielding ρ = ${nasa?.airDensityKgM3 ?? 1.15} kg/m³.`,
        },
        {
          heading: '1.2 Vertical Wind Shear & Residential Obstruction Correction',
          body: `Utility-scale 120 m / 150 m maps must never be applied directly to residential masts. Applying the power-law shear formulation V₂ = V₁ × (H₂/H₁)^α with blended shear exponent α = ${recommendation.siteAlphaUsed} adjusts the 10 m boundary-layer mean to ${recommendation.openFieldHubSpeedMs.toFixed(2)} m/s at ${recommendation.estimatedHubHeightM} m AGL. Applying suburban/rooftop wake derating (×${recommendation.obstructionFactor}) accounts for low-rise parapets, water tanks, and foliage turbulence, establishing an effective residential hub mean of ${recommendation.obstructionDeratedHubSpeedMs.toFixed(2)} m/s.`,
        },
      ],
      metrics: [
        { label: 'Hub Wind Speed', value: `${recommendation.obstructionDeratedHubSpeedMs.toFixed(2)} m/s` },
        { label: 'Open-Field @ Hub', value: `${recommendation.openFieldHubSpeedMs.toFixed(2)} m/s` },
        { label: 'Shear Exponent (α)', value: `${recommendation.siteAlphaUsed}` },
        { label: 'Air Density (ρ)', value: `${nasa?.airDensityKgM3 ?? 1.15} kg/m³` },
      ],
      chart: {
        title: 'Monthly Reference Wind Speed Profile @ 50 m (m/s)',
        unit: 'm/s',
        bars: MONTHS.map((m, i) => ({
          label: m,
          value: nasa?.monthlyMeans50mMs?.[i] ?? 0,
          color: (nasa?.monthlyMeans50mMs?.[i] ?? 0) >= 4.5 ? [22, 163, 74] : [37, 99, 235],
        })),
      },
      tables: [
        {
          title: 'Meteorological Source Registry & Weibull Parameters',
          headers: ['Source', 'Heights', 'Mean Speed', 'Weibull K / A', 'Spatial Resolution', 'Status'],
          rows: [
            ...(nasa ? [[nasa.sourceName, '10 m / 50 m', `${nasa.meanWindSpeed10mMs} / ${nasa.meanWindSpeed50mMs} m/s`, `${nasa.weibull10m?.k} / ${nasa.weibull10m?.a}`, nasa.spatialResolution, nasa.dataQualityStatus]] : []),
            ...(era5 ? [[era5.sourceName, '10 m / 100 m', `${era5.meanWindSpeed10mMs} / ${era5.meanWindSpeed100mMs} m/s`, `${era5.weibull10m?.k} / ${era5.weibull10m?.a}`, era5.spatialResolution, era5.dataQualityStatus]] : []),
            ...(niwe ? [[niwe.sourceName, `${niwe.heightM} m`, `${niwe.meanWindSpeedMs} m/s`, `${niwe.weibullK ?? '-'} / ${niwe.weibullA ?? '-'}`, `${niwe.distanceKm} km grid`, 'IMPORTED']] : [['NIWE Portal', '20m/120m/150m', 'Pending CSV', '-', 'maps.niwe.res.in', 'OPTIONAL_UPLOAD']]),
          ],
        },
      ],
      assumptions: [
        `Blended shear α = ${recommendation.siteAlphaUsed} combines satellite-derived vertical gradient with terrain roughness.`,
        'Gridded reanalysis captures macro synoptic winds; localized street canyons require on-site anemometer logging.',
      ],
      references: ['NASA POWER Hourly API (MERRA-2)', 'Copernicus ERA5 Reanalysis', 'NIWE Open Wind Dataset'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 2,
      code: 'WW-ENG-R02',
      title: 'Wind Turbine Technical Selection & Aerodynamic Comparison',
      shortDesc: 'Engineering rationale comparing HAWT vs VAWT architectures, cut-in matching & multi-criteria scoring.',
      summary: `${recommendation.viabilityMessage} Confidence rating: ${recommendation.confidence}.`,
      passages: [
        {
          heading: '2.1 Aerodynamic Architecture Selection Rationale',
          body: `Horizontal-Axis Wind Turbines (HAWT) rely on lift-dominated airfoils requiring clean, laminar inflow and a dynamic yaw mechanism to track wind direction continuously. Vertical-Axis Wind Turbines (VAWT) capture omni-directional turbulent gusts without yaw mechanisms and generally operate at lower cut-in speeds and reduced tip noise. At ${location.city || location.locality || 'this site'} (${recommendation.obstructionDeratedHubSpeedMs.toFixed(2)} m/s effective hub wind), the multi-criteria technical engine ranks ${turbine.category} — ${turbine.modelName} highest (cut-in ${turbine.cutInMs} m/s, swept area ${turbine.sweptAreaM2} m², est. net ${model.netAepKwh} kWh/yr).`,
        },
        {
          heading: '2.2 Transparent Scoring Methodology',
          body: `Models are scored strictly on normalized weighted engineering metrics: Weibull-integrated Annual Energy Yield (${(recommendation.scoringWeights.energyYield * 100).toFixed(0)}%), Cut-in Speed Match (${(recommendation.scoringWeights.cutInMatch * 100).toFixed(0)}%), Turbulence & Urban Fit (${(recommendation.scoringWeights.turbulenceFit * 100).toFixed(0)}%), Noise & Maintenance (${(recommendation.scoringWeights.noiseMaintenance * 100).toFixed(0)}%), and Installed Cost Efficiency (${(recommendation.scoringWeights.costEffectiveness * 100).toFixed(0)}%).`,
        },
      ],
      metrics: [
        { label: 'Best-Suited Type', value: recommendation.recommendedCategory },
        { label: 'Selected Model', value: turbine.modelName },
        { label: 'HAWT Top Score', value: `${recommendation.hawtScore} / 100` },
        { label: 'VAWT Top Score', value: `${recommendation.vawtScore} / 100` },
      ],
      chart: {
        title: 'Evaluated Turbine Suitability Scores (0–100)',
        unit: 'pts',
        bars: recommendation.allEvaluated.slice(0, 6).map((e) => ({
          label: e.turbine.modelName.replace(/\s*\(.*\)/, '').slice(0, 12),
          value: e.suitabilityScore,
          color: e.turbine.category === 'VAWT' ? [22, 163, 74] : [37, 99, 235],
        })),
      },
      tables: [
        {
          title: 'Complete Evaluated Residential Turbine Matrix',
          headers: ['Model', 'Type', 'Rated kW', 'Cut-In / Rated', 'Swept m²', 'Est. Net kWh/yr', 'Score'],
          rows: recommendation.allEvaluated.map((e) => [
            `${e.turbine.manufacturer} ${e.turbine.modelName}`,
            e.turbine.subtype,
            e.turbine.ratedPowerKw,
            `${e.turbine.cutInMs} / ${e.turbine.ratedSpeedMs} m/s`,
            e.turbine.sweptAreaM2,
            e.netAepKwh,
            e.suitabilityScore,
          ]),
        },
      ],
      assumptions: [...recommendation.confidenceReasons],
      references: [turbine.documentationUrl, 'IEC 61400-2 Small Wind Turbines'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 3,
      code: 'WW-ENG-R03',
      title: 'Electrical System Design & Power Conversion Architecture',
      shortDesc: 'End-to-end single-line topology, generator bus sizing, dump-load controller & grounding.',
      summary: `Single-line power conversion path: ${electrical.powerFlowStages.join(' → ')}. Configured for ${electrical.systemVoltageV} V nominal bus and ${electrical.inverterSizeKw} kW sine-wave output.`,
      passages: [
        {
          heading: '3.1 Generator Interface & Bus Regulation',
          body: `The selected ${turbine.modelName} uses a ${turbine.generatorType} outputting ${turbine.voltageLabel}. Nominal full-load current at ${electrical.systemVoltageV} V is ${electrical.designCurrentA.toFixed(2)} A. ${electrical.rectifierRequired ? 'A 3-phase bridge rectifier mounted on an extruded aluminum heatsink converts variable-frequency AC into unregulated DC prior to MPPT regulation.' : 'An integrated inverter delivers grid-synchronized AC directly through a 2-pole isolator.'} To prevent destructive overspeed under load loss or grid failure, the MPPT charge controller incorporates a resistive dump-load diversion circuit rated at ${electrical.controllerRatingA} A.`,
        },
        {
          heading: '3.2 Protection Coordination & Earthing Architecture',
          body: `Dedicated DC/AC overcurrent protection isolates the turbine, storage bank, and residential distribution board independently. Type 2 Surge Protection Devices (20/40 kA, 8/20 µs) safeguard inverter semiconductors against lightning-induced transients common during Virudhunagar convective thunderstorms. Earth continuity follows IS 3043 low-impedance copper-bonded pit guidelines (< 5 Ω target).`,
        },
      ],
      metrics: [
        { label: 'Nominal Bus Voltage', value: `${electrical.systemVoltageV} V` },
        { label: 'Design Current', value: `${electrical.designCurrentA} A` },
        { label: 'Controller Rating', value: `${electrical.controllerRatingA} A` },
        { label: 'Inverter Size', value: `${electrical.inverterSizeKw} kW` },
      ],
      tables: [
        {
          title: 'Electrical Subsystem Design Specification',
          headers: ['Stage', 'Engineering Specification', 'Compliance Reference'],
          rows: [
            ['Turbine Generator', `${turbine.generatorType} (${turbine.voltageLabel})`, 'Manufacturer Spec'],
            ['Rectification', electrical.rectifierRequired ? '3-Phase Bridge Rectifier + Heatsink' : 'Integrated AC Stage', 'IS / IEC 60146'],
            ['Charge Controller', `${electrical.controllerRatingA} A MPPT w/ Automatic Dump Load`, 'IEC 62109'],
            ['Battery Bank', electrical.batteryRequired ? `${electrical.batteryVoltageV} V / ${electrical.batteryCapacityAh} Ah Deep-Cycle` : 'Excluded (Grid-Tied)', 'IS 1651 / IEC 62619'],
            ['Inverter Output', `${electrical.inverterSizeKw} kW, 230 V AC, 50 Hz Pure Sine`, 'CEA / TNPDCL Norms'],
          ],
        },
      ],
      assumptions: ['Verify anti-islanding compliance before paralleling with TNPDCL LT feeder.'],
      references: ['IS 732 (Electrical Wiring)', 'IS 3043 (Earthing Code of Practice)'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 4,
      code: 'WW-ENG-R04',
      title: 'Wiring, Cable Sizing & Voltage-Drop Engineering Report',
      shortDesc: 'IS 732 ampacity sizing, round-trip voltage-drop calculations, copper material & labour schedule.',
      summary: `Total calculated copper feeder and earthing conductor expenditure: ${fmtInr(electrical.totalWiringCostInr)} (Material ${fmtInr(electrical.totalWiringMaterialInr)}, Labour ${fmtInr(electrical.totalWiringLabourInr)}).`,
      passages: [
        {
          heading: '4.1 Ampacity & Voltage-Drop Verification',
          body: `Every cable segment is selected to satisfy BOTH continuous thermal ampacity (125% × design current per IS 732 / IEC 60364) AND permissible round-trip voltage drop (≤ 3.0% on DC turbine feeders, ≤ 1.5% on battery interconnects, ≤ 2.0% on AC distribution feeders). Using copper XLPE/PVC conductors reduces resistive I²R losses during peak gusts and limits thermal derating inside peak Indian summer rooftop conduits (40–45 °C ambient).`,
        },
      ],
      metrics: [
        { label: 'Total Cable Runs', value: `${electrical.cables.length} Runs` },
        { label: 'Copper Material', value: fmtInr(electrical.totalWiringMaterialInr) },
        { label: 'Labour Cost', value: fmtInr(electrical.totalWiringLabourInr) },
        { label: 'Total Wiring Cost', value: fmtInr(electrical.totalWiringCostInr) },
      ],
      chart: {
        title: 'Calculated Voltage Drop per Segment (%)',
        unit: '%',
        bars: electrical.cables.filter((c) => c.voltageV > 0).map((c) => ({
          label: c.id,
          value: c.voltageDropPct,
          color: c.voltageDropPct <= 2.0 ? [22, 163, 74] : [37, 99, 235],
        })),
      },
      tables: [
        {
          title: 'IS 732 Cable Schedule & Costing',
          headers: ['ID', 'Segment', 'Length', 'Current', 'Area mm²', 'Ampacity', 'Drop %', 'Cost'],
          rows: electrical.cables.map((c) => [
            c.id,
            c.segment,
            `${c.lengthM} m`,
            `${c.designCurrentA} A`,
            c.crossSectionMm2,
            `${c.ampacityA} A`,
            `${c.voltageDropPct}%`,
            fmtInr(c.totalCostInr),
          ]),
        },
      ],
      assumptions: ['Copper resistance checked at 20–30 °C nominal plus round-trip factor 2×L.'],
      references: ['IS 732 / IEC 60364-5-52 Current Carrying Capacity'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 5,
      code: 'WW-ENG-R05',
      title: 'Circuit Protection, Switchgear & Surge Analysis',
      shortDesc: 'MCBs, DC fuses, Type 2 SPDs, earthing rods, lightning arrestor & enclosure cost analysis.',
      summary: `Itemized protection, isolation, surge mitigation, and telemetry equipment totals ${fmtInr(electrical.totalProtectionCostInr)}.`,
      passages: [
        {
          heading: '5.1 Fault Isolation & Lightning Protection Philosophy',
          body: `Small wind installations behave as elevated conductive masts and must withstand direct lightning induction and short-circuit fault currents. A Franklin/ESE air terminal positioned above the rotor sweep routes surge energy through a dedicated 16 mm² GI/bare-copper down-conductor straight to chemical-backed copper-bonded earth rods, separate from neutral/load earthing. All outdoor terminations are housed inside IP65 UV-stabilized enclosures.`,
        },
      ],
      metrics: [
        { label: 'Protection Devices', value: `${electrical.protectionComponents.length}` },
        { label: 'Total Hardware', value: fmtInr(electrical.totalProtectionCostInr) },
        { label: 'SPD Rating', value: 'Type 2 (20/40 kA)' },
        { label: 'IP Rating', value: 'IP65 Outdoor' },
      ],
      tables: [
        {
          title: 'Circuit Protection & Safety Equipment Schedule',
          headers: ['Component', 'Specification', 'Qty', 'Unit Price', 'Total', 'Basis'],
          rows: electrical.protectionComponents.map((p) => [
            p.name,
            p.specification,
            `${p.quantity} ${p.unit}`,
            fmtInr(p.unitPriceInr),
            fmtInr(p.totalPriceInr),
            p.sourceNote,
          ]),
        },
      ],
      assumptions: ['Verify DC voltage rating on MCBs (AC breakers must never substitute on DC buses).'],
      references: ['IS/IEC 61643-11 (SPDs)', 'IEC 62305 (Lightning Protection)'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 6,
      code: 'WW-ENG-R06',
      title: 'Structural & Mechanical Load Analysis Report (IS 875 Pt 3)',
      shortDesc: 'Mast bending stress, tip deflection, overturning moment, anchor bolt tension & safety factor.',
      summary: `Preliminary IS 875 Part 3 structural audit for ${towerH} m ${structural.towerType} (${mastDiaMm} mm OD × ${mastWallMm} mm wall IS 2062 E250 steel). Peak gust (${structural.designGustSpeedMs} m/s) creates ${structural.estimatedThrustN} N axial thrust, ${(structural.baseOverturningMomentNm / 1000).toFixed(2)} kN·m overturning moment, ${bendingStressMpa.toFixed(1)} MPa base bending stress, and Factor of Safety = ${mastSafetyFactor.toFixed(2)}×.`,
      passages: [
        {
          heading: '6.1 Cantilever Mast Stress & Stiffness Check',
          body: `The mounting mast is modelled strictly beneath the turbine support cradle (terminating cleanly at the bolted base flange with zero penetration through the rotor shaft axis). Under extreme basic inland wind speed Vb = ${structural.designGustSpeedMs} m/s (dynamic pressure q = 0.5·ρ·V²), total drag thrust across the swept disc reaches ${structural.estimatedThrustN} N. Using hollow circular section inertia I = (π/64)(D⁴−d⁴) = ${(iMast * 1e6).toFixed(2)}×10⁻⁶ m⁴, maximum flange bending stress is σ_b = M·c/I = ${bendingStressMpa.toFixed(1)} MPa against E250 steel yield of ${e250YieldMpa} MPa (${basePlateUtilPct.toFixed(1)}% utilization, SF = ${mastSafetyFactor.toFixed(2)}×). Elastic tip deflection under extreme gust is δ = FL³/3EI = ${tipDeflMm.toFixed(1)} mm.`,
        },
        {
          heading: '6.2 Base Flange, Anchor Bolts & Vibration Decoupling',
          body: `Overturning moment M = ${(structural.baseOverturningMomentNm / 1000).toFixed(2)} kN·m is resisted by an 8-bolt M16/M20 Grade 8.8 circular anchor ring with estimated peak bolt tension ≈ ${anchorBoltKn.toFixed(2)} kN/bolt. ${structural.foundationNote} ${structural.vibrationNote}`,
        },
      ],
      metrics: [
        { label: 'Peak Thrust (Gust)', value: `${structural.estimatedThrustN} N` },
        { label: 'Overturning Moment', value: `${(structural.baseOverturningMomentNm / 1000).toFixed(2)} kN·m` },
        { label: 'Base Bending Stress', value: `${bendingStressMpa.toFixed(1)} MPa` },
        { label: 'Safety Factor (E250)', value: `${mastSafetyFactor.toFixed(2)}×` },
      ],
      chart: {
        title: 'Structural Utilization & Deflection Indicators',
        unit: '',
        bars: [
          { label: 'Yield Util %', value: Number(basePlateUtilPct.toFixed(1)), color: basePlateUtilPct < 65 ? [22, 163, 74] : [220, 38, 38] },
          { label: 'Tip Defl mm', value: Number(tipDeflMm.toFixed(1)), color: [37, 99, 235] },
          { label: 'Moment kNm', value: Number((structural.baseOverturningMomentNm / 1000).toFixed(1)), color: [124, 58, 237] },
          { label: 'Bolt kN', value: Number(anchorBoltKn.toFixed(1)), color: [217, 119, 6] },
        ],
      },
      tables: [
        {
          title: 'IS 875 Part 3 Preliminary Structural Check Summary',
          headers: ['Structural Check', 'Calculated Value', 'Allowable / Basis', 'Status'],
          rows: [
            ['Mast Cross-Section', `CHS Ø${mastDiaMm} × ${mastWallMm} mm`, 'IS 2062 E250 (fy = 250 MPa)', 'Sized'],
            ['Design Wind Thrust', `${structural.estimatedThrustN} N`, `Vb = ${structural.designGustSpeedMs} m/s`, 'Checked'],
            ['Base Bending Moment', `${(structural.baseOverturningMomentNm / 1000).toFixed(2)} kN·m`, `Cantilever H = ${towerH} m`, 'Checked'],
            ['Extreme Bending Stress', `${bendingStressMpa.toFixed(1)} MPa`, 'fy / 1.5 = 166.7 MPa', bendingStressMpa < 166.7 ? 'PASS (Prelim)' : 'UPGRADE MAST'],
            ['Elastic Tip Deflection', `${tipDeflMm.toFixed(1)} mm`, 'Serviceability ~ H/50', tipDeflMm < towerH * 20 ? 'PASS (Prelim)' : 'STIFFEN'],
            ['Anchor Tension / Bolt', `${anchorBoltKn.toFixed(2)} kN`, '8× M16/M20 Gr 8.8', 'Verify Slab/Soil'],
          ],
        },
      ],
      assumptions: [
        'Dynamic fatigue cycles, vortex shedding, and roof parapet pressure coefficients require final PE review.',
        'Tower mast terminates cleanly at the bottom bolted cradle flange; never intersects the horizontal rotor shaft.',
      ],
      references: ['IS 875 Part 3 (Wind Loads)', 'IS 800:2007 (Limit State Steel Design)', 'IS 456 (RCC Foundations)'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 7,
      code: 'WW-ENG-R07',
      title: 'Master Bill of Quantities (BOQ) & Cost Roll-Up',
      shortDesc: 'Traceable 16-category mechanical, structural & electrical cost schedule with GST & contingency.',
      summary: `Turnkey planning budget: ${fmtInr(boq.grandTotalInr)} comprising ${fmtInr(boq.subtotalInr)} materials, ${fmtInr(boq.taxesGstInr)} indicative GST (12%), ${fmtInr(boq.installationChargesInr)} installation labour, and ${fmtInr(boq.contingencyInr)} contingency (5%).`,
      passages: [
        {
          heading: '7.1 Cost Traceability & Procurement Notes',
          body: `Every material line item below links directly to the electrical cable schedule, protection selection, tower sizing, and storage bank capacity computed in Reports 03–06. Turbine pricing uses verified India market ranges where published and explicit planning allowances where dealer quotations are pending.`,
        },
      ],
      metrics: [
        { label: 'Material Subtotal', value: fmtInr(boq.subtotalInr) },
        { label: 'Indicative GST (12%)', value: fmtInr(boq.taxesGstInr) },
        { label: 'Install + Cont.', value: fmtInr(boq.installationChargesInr + boq.contingencyInr) },
        { label: 'Grand Total', value: fmtInr(boq.grandTotalInr) },
      ],
      tables: [
        {
          title: '16-Category Master Project BOQ',
          headers: ['S.No', 'Material & Category', 'Specification / Source', 'Qty', 'Unit', 'Unit Cost', 'Total'],
          rows: boq.items.map((i) => [i.serialNo, `${i.category}: ${i.material}`, `${i.specification} [${i.sourceStatus}]`, i.quantity, i.unit, fmtInr(i.unitCostInr), fmtInr(i.totalCostInr)]),
        },
      ],
      assumptions: ['Verify current HSN GST slab and local Tamil Nadu supplier quotes before PO issue.'],
      references: ['WindWise Cost Model (Reports 03–06)'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 8,
      code: 'WW-ENG-R08',
      title: 'Weibull-Integrated Energy Generation Analysis',
      shortDesc: 'Monthly generation profile, loss cascade, capacity factor & uncertainty envelope.',
      summary: `Expected annual net electricity output: ${energy.annualNetKwh} kWh/yr (range ${energy.indicativeLowKwh}–${energy.indicativeHighKwh} kWh/yr, capacity factor ${energy.capacityFactorPct}%).`,
      passages: [
        {
          heading: '8.1 Power-Curve Integration Methodology',
          body: `Annual Energy Production (AEP) is computed strictly by integrating the turbine power curve P(v) against the site-scaled Weibull probability density function f(v; K, A) from 0.25 to 32 m/s (dv = 0.25 m/s) scaled by local air density (ρ/1.225). Multiplying rated nameplate capacity by 8,760 hours is explicitly prohibited. Applied system losses deduct ${energy.lossesBreakdown.controllerInverterPct}% conversion, ${energy.lossesBreakdown.wiringLossPct}% cable ohmic drop, and ${energy.lossesBreakdown.availabilityLossPct}% downtime.`,
        },
      ],
      metrics: [
        { label: 'Annual Net Energy', value: `${energy.annualNetKwh} kWh` },
        { label: 'Daily Average', value: `${energy.dailyAvgKwh} kWh/d` },
        { label: 'Capacity Factor', value: `${energy.capacityFactorPct}%` },
        { label: 'Gross Pre-Loss', value: `${energy.annualGrossKwh} kWh` },
      ],
      chart: {
        title: 'Estimated Monthly Net Generation (kWh)',
        unit: 'kWh',
        bars: MONTHS.map((m, i) => ({
          label: m,
          value: energy.monthlyBreakdownKwh[i],
          color: [37, 99, 235],
        })),
      },
      tables: [
        {
          title: 'Applied Loss Cascade',
          headers: ['Loss Mechanism', 'Percentage', 'Engineering Basis'],
          rows: [
            ['Controller & Inverter', `${energy.lossesBreakdown.controllerInverterPct}%`, 'Rectification + MPPT + inverter efficiency'],
            ['Wiring / Ohmic Drop', `${energy.lossesBreakdown.wiringLossPct}%`, 'IS 732 feeder resistance'],
            ['System Availability', `${energy.lossesBreakdown.availabilityLossPct}%`, 'Maintenance & calm-grid outages'],
            ['Site Turbulence / Wake', `${energy.lossesBreakdown.turbulenceWakeLossPct}%`, 'Terrain exposure derating'],
          ],
        },
      ],
      assumptions: ['SW monsoon (May–Aug) accounts for the dominant annual wind energy harvest in inland Tamil Nadu.'],
      references: [turbine.powerCurveSourceNote],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 9,
      code: 'WW-ENG-R09',
      title: 'Residential Electricity Consumption & Load Match Report',
      shortDesc: 'Monthly household demand vs usable wind generation, self-consumption & grid import.',
      summary: `Monthly household consumption (${consumptionAndSavings.monthlyDemandKwh} kWh/mo) matched against ${consumptionAndSavings.avgMonthlyWindGenKwh} kWh/mo wind yield yields ~${consumptionAndSavings.demandCoveredPct}% direct load coverage.`,
      passages: [
        {
          heading: '9.1 Self-Consumption & Load Matching',
          body: `Wind generation rarely aligns perfectly with instantaneous appliance demand. In ${suite.profile.electricalMode === 'off_grid_battery' ? 'off-grid battery mode' : 'grid-tied mode without verified export credit'}, only ${consumptionAndSavings.directlyUsableMonthlyKwh} kWh/month is credited toward household demand displacement while ${consumptionAndSavings.excessUncreditedMonthlyKwh} kWh/month remains uncredited excess unless bidirectional metering is approved by TNPDCL.`,
        },
      ],
      metrics: [
        { label: 'Monthly Demand', value: `${consumptionAndSavings.monthlyDemandKwh} kWh` },
        { label: 'Usable Wind', value: `${consumptionAndSavings.directlyUsableMonthlyKwh} kWh` },
        { label: 'Grid Residual', value: `${consumptionAndSavings.residualGridMonthlyKwh} kWh` },
        { label: 'Demand Covered', value: `${consumptionAndSavings.demandCoveredPct}%` },
      ],
      chart: {
        title: 'Monthly Energy Balance Comparison (kWh)',
        unit: 'kWh',
        bars: [
          { label: 'Demand', value: consumptionAndSavings.monthlyDemandKwh, color: [71, 85, 105] },
          { label: 'Wind Gen', value: consumptionAndSavings.avgMonthlyWindGenKwh, color: [37, 99, 235] },
          { label: 'Usable', value: consumptionAndSavings.directlyUsableMonthlyKwh, color: [22, 163, 74] },
          { label: 'Grid Need', value: consumptionAndSavings.residualGridMonthlyKwh, color: [217, 119, 6] },
        ],
      },
      tables: [
        {
          title: 'Household Energy Balance Table',
          headers: ['Parameter', 'Monthly Value', 'Source / Assumption'],
          rows: [
            ['Household Demand', `${consumptionAndSavings.monthlyDemandKwh} kWh`, consumptionAndSavings.demandSource === 'user_kwh' ? 'User Entered kWh' : 'Derived from Bill'],
            ['Residents / Usage', `${suite.profile.residentsCount} residents`, `${suite.profile.avgDailyUsageHours} hrs/day`],
            ['Directly Usable Wind', `${consumptionAndSavings.directlyUsableMonthlyKwh} kWh`, 'Storage/coincidence adjusted'],
            ['Residual Grid Import', `${consumptionAndSavings.residualGridMonthlyKwh} kWh`, `${utilityLabel} supply`],
          ],
        },
      ],
      assumptions: ['Major appliances: ' + suite.profile.majorAppliances.join(', ')],
      references: ['User Residential Profile Input'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 10,
      code: 'WW-ENG-R10',
      title: isTN ? 'Electricity Savings & TNPDCL Tariff Slab Report' : `Electricity Savings & ${location.state || 'Residential'} Tariff Report`,
      shortDesc: isTN
        ? 'TANGEDCO / TNPDCL LT-I-A bi-monthly telescopic bill comparison & net annual benefit.'
        : `Indicative residential tariff bill comparison & net annual benefit for ${location.state || 'India'}.`,
      summary: `Bi-monthly bill reduces from ${fmtInr(consumptionAndSavings.currentBiMonthlyBillInr)} to ${fmtInr(consumptionAndSavings.newBiMonthlyBillInr)} (~${fmtInr(consumptionAndSavings.monthlySavingsInr)}/month gross bill avoided).`,
      passages: [
        {
          heading: isTN ? '10.1 Telescopic Slab Billing Impact (TNPDCL LT-I-A)' : `10.1 Residential Tariff Billing Impact (${utilityLabel})`,
          body: isTN
            ? `Under Tamil Nadu's bi-monthly domestic telescopic tariff, households consuming <= 500 units per 2 months receive 200 free units; exceeding 500 units resets the free tier to 100 units and triggers steeper slabs (up to INR 11.55/kWh above 1,000 units). Displacing peak slab units yields disproportionately higher Rupee savings per kWh. Maintenance reserve (1.5%/yr = ${fmtInr(consumptionAndSavings.annualMaintenanceInr)}) is deducted honestly to show true net annual benefit (${fmtInr(consumptionAndSavings.netAnnualBenefitInr)}).`
            : `This estimate applies the configured rate (${consumptionAndSavings.tariffBasisNote}). Exact savings depend on your local ${utilityLabel} slab schedule, fixed charges, and bidirectional net-metering eligibility. Maintenance reserve (1.5%/yr = ${fmtInr(consumptionAndSavings.annualMaintenanceInr)}) is deducted honestly to show true net annual benefit (${fmtInr(consumptionAndSavings.netAnnualBenefitInr)}).`,
        },
      ],
      metrics: [
        { label: 'Current Bill/Mo', value: fmtInr(consumptionAndSavings.currentMonthlyBillInr) },
        { label: 'Gross Savings/Mo', value: fmtInr(consumptionAndSavings.monthlySavingsInr) },
        { label: 'Gross Savings/Yr', value: fmtInr(consumptionAndSavings.annualSavingsInr) },
        { label: 'Net Benefit/Yr', value: fmtInr(consumptionAndSavings.netAnnualBenefitInr) },
      ],
      chart: {
        title: 'Before vs After Bi-Monthly Electricity Bill (INR)',
        unit: 'INR',
        bars: [
          { label: 'Before Bill', value: Math.round(consumptionAndSavings.currentBiMonthlyBillInr), color: [220, 38, 38] },
          { label: 'After Bill', value: Math.round(consumptionAndSavings.newBiMonthlyBillInr), color: [22, 163, 74] },
          { label: 'Yr Savings', value: Math.round(consumptionAndSavings.annualSavingsInr), color: [37, 99, 235] },
          { label: 'Yr Maint', value: Math.round(consumptionAndSavings.annualMaintenanceInr), color: [217, 119, 6] },
        ],
      },
      tables: [
        {
          title: 'Tariff Calculation Schedule (Bi-Monthly)',
          headers: ['Line Item', 'Amount (INR)'],
          rows: [
            ['Current Bi-Monthly Bill', fmtInr(consumptionAndSavings.currentBiMonthlyBillInr)],
            ['Post-Wind Bi-Monthly Bill', fmtInr(consumptionAndSavings.newBiMonthlyBillInr)],
            ['Annual Gross Avoided Cost', fmtInr(consumptionAndSavings.annualSavingsInr)],
            ['Annual Maintenance Allowance (1.5%)', fmtInr(consumptionAndSavings.annualMaintenanceInr)],
            ['Net Annual Benefit', fmtInr(consumptionAndSavings.netAnnualBenefitInr)],
          ],
        },
      ],
      assumptions: [consumptionAndSavings.tariffBasisNote, 'Zero export credit assumed unless net metering verified.'],
      references: [isTN ? 'TNPDCL / TANGEDCO LT-I-A Domestic Tariff Schedule' : `${utilityLabel} Tariff Schedule (Verify Locally)`],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 11,
      code: 'WW-ENG-R11',
      title: 'Project Cost & 10-Year Financial Feasibility Analysis',
      shortDesc: 'Capital outlay, simple payback & escalated 10-year cumulative cashflow visualization.',
      summary: financial.viabilitySummary,
      passages: [
        {
          heading: '11.1 Capital Expenditure & Lifecycle Projection',
          body: `The 10-year projection applies conservative 5%/year electricity tariff escalation and 3%/year maintenance escalation${electrical.batteryRequired ? ' plus a battery replacement allowance in Year 6' : ''}. Note that residential wind ROI depends heavily on actual micro-site wind speed; elevating the mast into cleaner air flow or hybridizing with rooftop solar PV significantly strengthens long-term payback.`,
        },
      ],
      metrics: [
        { label: 'Total CAPEX', value: fmtInr(financial.initialInvestmentInr) },
        { label: 'Annual Maint.', value: fmtInr(financial.annualMaintenanceInr) },
        { label: 'Simple Payback', value: financial.simplePaybackYears !== null ? `${financial.simplePaybackYears} yrs` : 'N/A' },
        { label: 'Yr 10 Savings', value: fmtInr(financial.projection10Year[9]?.annualSavingsInr ?? 0) },
      ],
      chart: {
        title: 'Projected Annual Tariff-Escalated Savings (Years 1–10, INR)',
        unit: 'INR',
        bars: financial.projection10Year.map((y) => ({
          label: `Y${y.year}`,
          value: y.annualSavingsInr,
          color: [37, 99, 235],
        })),
      },
      tables: [
        {
          title: '10-Year Escalated Financial Cashflow Schedule',
          headers: ['Year', 'Annual Savings', 'Maintenance', 'Replacement', 'Cumulative Cashflow'],
          rows: financial.projection10Year.map((y) => [
            `Year ${y.year}`,
            fmtInr(y.annualSavingsInr),
            fmtInr(y.annualMaintenanceInr),
            fmtInr(y.replacementCostInr),
            fmtInr(y.cumulativeCashflowInr),
          ]),
        },
      ],
      assumptions: ['Simple payback calculated strictly when net annual savings > 0.'],
      references: ['WindWise Financial Model'],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
    {
      number: 12,
      code: 'WW-ENG-R12',
      title: 'Installation, Safety & Compliance Engineering Checklist',
      shortDesc: `Structural sign-off, electrical testing, earthing verification & ${location.state || 'local'} municipal checks.`,
      summary: 'Structured pre-commissioning safety register separating engineering best practices from statutory/utility verifications.',
      passages: [
        {
          heading: '12.1 Safe Commissioning Gate',
          body: `No residential turbine mast should be energized until structural anchor torque, earthing resistance (< 5 Ω), cable insulation resistance (megger > 1 MΩ), polarity, and manual emergency braking/dump-load actuation are witnessed and signed off on site.`,
        },
      ],
      metrics: [
        { label: 'Check Items', value: '12 Items' },
        { label: 'Municipality', value: location.city || location.district || 'Local Body' },
        { label: 'Mount Config', value: structural.mountType.toUpperCase() },
        { label: 'Phase', value: 'Pre-Commission' },
      ],
      tables: [
        {
          title: 'Mandatory & Recommended Engineering Checklist',
          headers: ['#', 'Category', 'Classification', 'Verification Requirement'],
          rows: [
            ['1', 'Site Wind Check', 'Recommended', '6–12 mo hub-height anemometer logging for high bankability.'],
            ['2', 'Owner Consent', 'Required', 'Written building-owner / co-owner / HOA approval.'],
            ['3', 'Municipal Norms', 'Verify Locally', `Confirm height & setback rules with local municipal body (${location.city || 'verify locally'}).`],
            ['4', 'Structural Audit', 'Safety Standard', 'Licensed PE sign-off on RCC slab or soil bearing capacity.'],
            ['5', 'Anchor Bolts', 'Safety Standard', 'Verify torque spec on M16/M20 Gr 8.8 chemical/cast anchors.'],
            ['6', 'Electrical Test', 'Safety Standard', 'Insulation resistance, polarity & DC breaker trip verification.'],
            ['7', 'Earthing Pit', 'Safety Standard', 'Measure < 5 Ω pit impedance per IS 3043.'],
            ['8', 'Lightning Path', 'Safety Standard', 'Air terminal height > rotor top tip sweep + bond continuity.'],
            ['9', 'Grid Tie Approval', `Verify ${utilityLabel}`, 'Confirm anti-islanding & net-metering prior to parallel sync.'],
            ['10', 'Acoustic Check', 'Recommended', 'Inspect noise relative to adjacent residential windows.'],
            ['11', 'Vibration Pads', 'Recommended', 'Confirm elastomeric pads isolate mast base flange.'],
            ['12', 'Emergency Stop', 'Safety Standard', 'Test manual dynamic braking / dump-load switch.'],
          ],
        },
      ],
      assumptions: [`Verify current statutory amendments directly with ${utilityLabel} / local municipal authorities.`],
      references: ['IS 875 Part 3', 'IS 732', 'IS 3043', `${utilityLabel} Regulations`],
      disclaimer: commonDisclaimer,
      generatedAt: genAt,
    },
  ];
}

function drawVectorBarChart(doc: jsPDF, chart: ReportChartBlock, startY: number, pageW: number): number {
  const margin = 14;
  const boxW = pageW - margin * 2;
  const boxH = 44;
  if (startY + boxH + 10 > 278) {
    doc.addPage();
    startY = 18;
  }

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(`${chart.title}`, margin, startY);
  const y0 = startY + 3;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y0, boxW, boxH, 2, 2, 'FD');

  const maxVal = Math.max(1e-3, ...chart.bars.map((b) => Math.max(0, b.value)));
  const count = chart.bars.length;
  const plotLeft = margin + 8;
  const plotW = boxW - 16;
  const slotW = plotW / Math.max(1, count);
  const barW = Math.min(18, slotW * 0.62);
  const baseLineY = y0 + boxH - 10;
  const maxBarH = boxH - 20;

  doc.setDrawColor(203, 213, 225);
  doc.line(plotLeft, baseLineY, plotLeft + plotW, baseLineY);

  chart.bars.forEach((b, i) => {
    const val = Math.max(0, b.value);
    const bh = (val / maxVal) * maxBarH;
    const x = plotLeft + i * slotW + (slotW - barW) * 0.5;
    const [r, g, bl] = b.color ?? [37, 99, 235];
    doc.setFillColor(r, g, bl);
    doc.rect(x, baseLineY - bh, barW, bh, 'F');

    doc.setFontSize(5.8);
    doc.setTextColor(30, 41, 59);
    const valStr = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val >= 10 ? val.toFixed(0) : val.toFixed(1);
    doc.text(valStr, x + barW * 0.5, baseLineY - bh - 1.5, { align: 'center' });

    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    doc.text(b.label, x + barW * 0.5, baseLineY + 4, { align: 'center' });
  });

  return y0 + boxH + 7;
}

function pdfSafe(text: string): string {
  return text
    .replace(/π/g, 'pi')
    .replace(/σ/g, 'sigma')
    .replace(/δ/g, 'delta')
    .replace(/ρ/g, 'rho')
    .replace(/α/g, 'alpha')
    .replace(/η/g, 'eta')
    .replace(/Ω/g, 'Ohm')
    .replace(/µ/g, 'u')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/×/g, 'x')
    .replace(/−/g, '-')
    .replace(/→/g, '->')
    .replace(/≈/g, '~')
    .replace(/·/g, '.')
    .replace(/•/g, '-')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/₹/g, 'INR ')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/⁻⁶/g, '^-6')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Renders an executive A4 Engineering Report PDF with narrative passages, vector bar charts,
 * structured tables, standards references, and running page footers.
 */
export function renderReportPdfBlob(report: StructuredReportDoc, suite: EngineeringSuiteResult): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // Executive header band
  doc.setFillColor(15, 23, 42); // slate-900 executive band
  doc.rect(0, 0, pageW, 27, 'F');
  doc.setFillColor(37, 99, 235); // blue-600 accent stripe
  doc.rect(0, 27, pageW, 2, 'F');

  doc.setTextColor(147, 197, 253);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.text(pdfSafe(`WINDWISE ENGINEERING REPORT  |  ${report.code}  |  PRELIMINARY ANALYSIS`), 14, 9);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.text(pdfSafe(report.title), 14, 16.5);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfSafe(`Site: ${suite.location.locality || suite.location.city || suite.location.state || 'India'} (${suite.location.latitude.toFixed(5)}°N, ${suite.location.longitude.toFixed(5)}°E, Elev ${suite.location.elevationM ?? 'N/A'} m)  |  Date: ${new Date(report.generatedAt).toLocaleDateString('en-IN')}`),
    14,
    22.5
  );

  let y = 36;

  // Executive Summary Card
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const sumLines = doc.splitTextToSize(pdfSafe(report.summary), pageW - 38);
  const sumH = Math.max(16, sumLines.length * 4.3 + 10);
  doc.roundedRect(14, y, pageW - 28, sumH, 2, 2, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(29, 78, 216);
  doc.text('EXECUTIVE SUMMARY', 18, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(8.5);
  doc.text(sumLines, 18, y + 10.5);
  y += sumH + 6;

  // KPI Metrics Row
  const colW = (pageW - 28 - 9) / 4;
  report.metrics.forEach((m, idx) => {
    const x = 14 + idx * (colW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, colW, 15, 1.5, 1.5, 'FD');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(m.label.toUpperCase()), x + 2.5, y + 5);
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    const valLines = doc.splitTextToSize(pdfSafe(m.value), colW - 5);
    doc.text(valLines[0] ?? '', x + 2.5, y + 11.2);
    doc.setFont('helvetica', 'normal');
  });
  y += 22;

  // Engineering Narrative Passages
  for (const p of report.passages) {
    if (y > 248) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(p.heading), 14, y);
    y += 4.8;
    doc.setFontSize(8.3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(pdfSafe(p.body), pageW - 30);
    doc.text(lines, 14, y);
    y += lines.length * 4.1 + 4;
  }

  // Embedded Vector Bar Chart
  if (report.chart) {
    y = drawVectorBarChart(doc, report.chart, y, pageW);
  }

  // Structured Engineering Tables
  for (const tbl of report.tables) {
    if (y > 240) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9.2);
    doc.setFont('helvetica', 'bold');
    doc.text(pdfSafe(tbl.title), 14, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      head: [tbl.headers.map(pdfSafe)],
      body: tbl.rows.map((r) => r.map((c) => pdfSafe(String(c)))),
      theme: 'grid',
      headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.3, textColor: [30, 41, 59] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 },
    });
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20;
    y = finalY + 8;
  }

  // Assumptions, References & Disclaimer
  if (y > 235) {
    doc.addPage();
    y = 18;
  }
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Engineering Assumptions & Limitations', 14, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  for (const a of report.assumptions) {
    const lines = doc.splitTextToSize(pdfSafe(`- ${a}`), pageW - 30);
    doc.text(lines, 14, y);
    y += lines.length * 3.5 + 1;
  }
  y += 2.5;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Standards & Data References', 14, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(37, 99, 235);
  for (const ref of report.references) {
    const lines = doc.splitTextToSize(pdfSafe(`- ${ref}`), pageW - 30);
    doc.text(lines, 14, y);
    y += lines.length * 3.4 + 0.5;
  }

  y += 4;
  if (y > 262) {
    doc.addPage();
    y = 18;
  }
  doc.setFillColor(254, 243, 199);
  doc.setFontSize(6.9);
  const discLines = doc.splitTextToSize(pdfSafe(report.disclaimer), pageW - 36);
  doc.roundedRect(14, y, pageW - 28, Math.max(15, discLines.length * 3.4 + 7), 2, 2, 'F');
  doc.setTextColor(120, 53, 15);
  doc.text(discLines, 17, y + 5);

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      pdfSafe(`WindWise | ${report.code} | Generated ${new Date(report.generatedAt).toLocaleString('en-IN')}`),
      14,
      pageH - 7
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - 14, pageH - 7, { align: 'right' });
  }

  return doc.output('blob');
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadAll12ReportsZip(suite: EngineeringSuiteResult): Promise<number> {
  const reports = buildAll12Reports(suite);
  const zip = new JSZip();
  const folder = zip.folder(`WindWise_India_${suite.location.latitude.toFixed(4)}_${suite.location.longitude.toFixed(4)}`);
  for (const r of reports) {
    const pdfBlob = renderReportPdfBlob(r, suite);
    const fname = `${String(r.number).padStart(2, '0')}_${r.title.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`;
    folder?.file(fname, pdfBlob);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `WindWise_Complete_Engineering_Reports_${suite.location.latitude.toFixed(2)}_${suite.location.longitude.toFixed(2)}.zip`);
  return reports.length;
}
