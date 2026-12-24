import type {
  CircuitComponentState,
  HybridOperatingMode,
  ProtectionAlert,
  TurbineDesignConfig,
} from './types';

/**
 * Synchronous generator frequency: f = P * N / 120
 * where P = poles, N = generator RPM (distinct from turbine rotor RPM via gearboxRatio).
 */
export function computeGeneratorFrequencyHz(poles: number, generatorRpm: number): number {
  return (Math.max(2, poles) * Math.max(0, generatorRpm)) / 120;
}

/**
 * Single-phase electrical current: I = P / (V * PF * eta)
 */
export function computeSinglePhaseCurrentA(
  powerW: number,
  voltageV: number,
  powerFactor = 0.95,
  efficiency = 0.95
): number {
  const denom = Math.max(1, voltageV * powerFactor * efficiency);
  return Math.max(0, powerW) / denom;
}

/**
 * Three-phase electrical current: I = P / (sqrt(3) * V * PF * eta)
 */
export function computeThreePhaseCurrentA(
  powerW: number,
  lineVoltageV: number,
  powerFactor = 0.95,
  efficiency = 0.95
): number {
  const denom = Math.sqrt(3) * Math.max(1, lineVoltageV * powerFactor * efficiency);
  return Math.max(0, powerW) / denom;
}

/**
 * Preliminary battery bank capacity calculation from daily load & desired backup hours.
 */
export function computeRequiredBatteryCapacityWh(
  dailyLoadKwh: number,
  backupHours: number,
  doDLimit = 0.8,
  roundTripEff = 0.92
): { requiredUsableWh: number; requiredNominalWh: number; requiredAh: (busV: number) => number } {
  const usableWh = (dailyLoadKwh * 1000 * backupHours) / 24;
  const nominalWh = usableWh / Math.max(0.2, doDLimit * roundTripEff);
  return {
    requiredUsableWh: Number(usableWh.toFixed(0)),
    requiredNominalWh: Number(nominalWh.toFixed(0)),
    requiredAh: (busV: number) => Number((nominalWh / Math.max(12, busV)).toFixed(1)),
  };
}

/**
 * Preliminary DC/AC cable sizing & voltage drop check (marked preliminary until site code check).
 */
export function preliminaryCableSizing(params: {
  currentA: number;
  oneWayLengthM: number;
  voltageV: number;
  conductor: 'copper' | 'aluminum';
  maxDropPct?: number;
}): { recommendedCrossSectionMm2: number; voltageDropV: number; voltageDropPct: number; note: string } {
  const { currentA, oneWayLengthM, voltageV, conductor, maxDropPct = 3.0 } = params;
  const rho = conductor === 'copper' ? 0.0175 : 0.0285; // Ohm·mm^2 / m @ ~35C
  const standardSizes = [2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120];
  const maxDropV = (maxDropPct / 100) * Math.max(12, voltageV);

  let chosen = standardSizes[standardSizes.length - 1];
  for (const mm2 of standardSizes) {
    const dropV = (2 * currentA * oneWayLengthM * rho) / mm2;
    // Also basic thermal ampacity rule of thumb (~6 A/mm^2 Cu, ~4 A/mm^2 Al)
    const ampCap = mm2 * (conductor === 'copper' ? 5.5 : 3.8);
    if (dropV <= maxDropV && ampCap >= currentA * 1.25) {
      chosen = mm2;
      break;
    }
  }
  const finalDropV = (2 * currentA * oneWayLengthM * rho) / chosen;
  const finalDropPct = (finalDropV / Math.max(12, voltageV)) * 100;

  return {
    recommendedCrossSectionMm2: chosen,
    voltageDropV: Number(finalDropV.toFixed(2)),
    voltageDropPct: Number(finalDropPct.toFixed(2)),
    note: 'Preliminary sizing only; final cable/breaker selection requires ambient derating & applicable standard check.',
  };
}

export interface CircuitSimInputs {
  design: TurbineDesignConfig;
  hybridMode: HybridOperatingMode;
  windElecInputW: number; // Mechanical-converted raw generator electrical power
  rotorRpm: number;
  solarIrradianceFactor: number; // 0..1.2
  loadDemandW: number;
  batterySocPct: number;
  gridConnected: boolean;
  emergencyStop: boolean;
  switches: {
    windBreaker: boolean;
    solarBreaker: boolean;
    batteryBreaker: boolean;
    inverterOn: boolean;
    dumpLoadManual: boolean;
    injectShortCircuitTest: boolean;
  };
  generatorTempC: number;
  batteryTempC: number;
}

export interface CircuitSimOutput {
  windPowerW: number;
  solarPowerW: number;
  combinedGenerationW: number;
  batteryPowerW: number; // + charging, - discharging
  dumpLoadPowerW: number;
  inverterOutputW: number;
  loadServedW: number;
  unmetLoadW: number;
  gridExchangeW: number; // + export, - import
  totalLossesW: number;
  dcBusVoltageV: number;
  generatorRpm: number;
  generatorFrequencyHz: number;
  generatorCurrentA: number;
  acLoadCurrentA: number;
  powerBalanceResidualW: number;
  components: CircuitComponentState[];
  alerts: ProtectionAlert[];
}

/**
 * Interactive wind-solar hybrid electrical circuit simulator with strict power balance
 * and realistic protection event detection (overvoltage, undervoltage, overload, thermal, fault).
 */
export function simulateHybridCircuit(inputs: CircuitSimInputs): CircuitSimOutput {
  const { design, hybridMode, switches, emergencyStop } = inputs;
  const alerts: ProtectionAlert[] = [];
  const nowIso = new Date().toISOString();

  const genRpm = inputs.rotorRpm * design.gearboxRatio;
  const genFreqHz = computeGeneratorFrequencyHz(design.generatorPoles, genRpm);

  // Protection checks
  const shortCircuit = switches.injectShortCircuitTest;
  const overspeed = inputs.rotorRpm > design.maxRotorRpm * 1.05;
  const genOvertemp = inputs.generatorTempC > 115;
  const battOvertemp = inputs.batteryTempC > 52;

  if (emergencyStop) {
    alerts.push({ id: 'a_estop', code: 'E-STOP', severity: 'critical', component: 'Emergency Stop', message: 'Emergency shutdown engaged; wind & solar isolated, braking active.', timestamp: nowIso, acknowledged: false });
  }
  if (shortCircuit) {
    alerts.push({ id: 'a_sc', code: 'SHORT-CIRCUIT', severity: 'critical', component: 'AC/DC Bus Protection', message: 'Conceptual short-circuit protection trip active; breakers opened.', timestamp: nowIso, acknowledged: false });
  }
  if (overspeed) {
    alerts.push({ id: 'a_os', code: 'OVERSPEED', severity: 'critical', component: 'Wind Controller / Brake', message: `Rotor ${inputs.rotorRpm.toFixed(0)} RPM exceeds max ${design.maxRotorRpm} RPM; dump load & brake requested.`, timestamp: nowIso, acknowledged: false });
  }
  if (genOvertemp) {
    alerts.push({ id: 'a_gt', code: 'GEN-OVERTEMP', severity: 'warning', component: 'PMSG Stator', message: `Generator winding temperature ${inputs.generatorTempC.toFixed(1)} °C exceeds 115 °C Class-F threshold.`, timestamp: nowIso, acknowledged: false });
  }
  if (battOvertemp) {
    alerts.push({ id: 'a_bt', code: 'BATT-OVERTEMP', severity: 'warning', component: 'Battery BMS', message: `Battery temperature ${inputs.batteryTempC.toFixed(1)} °C exceeds 52 °C limit.`, timestamp: nowIso, acknowledged: false });
  }
  if (!inputs.gridConnected && design.architectureType === 'hybrid_grid_tied') {
    alerts.push({ id: 'a_grid', code: 'LOSS-OF-GRID', severity: 'warning', component: 'Grid Tie Relay', message: 'Anti-islanding relay open: utility grid unavailable.', timestamp: nowIso, acknowledged: false });
  }

  const tripAll = emergencyStop || shortCircuit;

  // Separate wind and solar paths (solar MPPT is ALWAYS separate from wind controller)
  const windActive = !tripAll && switches.windBreaker && hybridMode !== 'solar_only';
  const solarActive = !tripAll && switches.solarBreaker && hybridMode !== 'wind_only';

  const rawWindW = windActive ? Math.max(0, inputs.windElecInputW) : 0;
  const rectEff = 0.96;
  const windCtrlEff = 0.96;
  const windRectifiedW = rawWindW * rectEff;

  // Excess wind / overspeed triggers dedicated wind dump load
  const excessWind = rawWindW > design.ratedPowerW * 1.05 || overspeed || switches.dumpLoadManual;
  const dumpLoadPowerW = windActive && excessWind ? Math.max(0, windRectifiedW * 0.45) : 0;
  if (dumpLoadPowerW > 10) {
    alerts.push({ id: 'a_dump', code: 'DUMP-ACTIVE', severity: 'info', component: 'Wind Dump Load', message: `Diverting ${dumpLoadPowerW.toFixed(0)} W to wind dump-load resistor.`, timestamp: nowIso, acknowledged: false });
  }

  const windToBusW = Math.max(0, (windRectifiedW - dumpLoadPowerW) * windCtrlEff);
  const rawSolarW = solarActive ? design.solarCapacityW * Math.max(0, inputs.solarIrradianceFactor) * 0.85 : 0;
  const solarMpptEff = 0.97;
  const solarToBusW = rawSolarW * solarMpptEff;

  const combinedBusInW = windToBusW + solarToBusW;
  const invEff = 0.94;
  const loadTargetW = tripAll || !switches.inverterOn ? 0 : Math.max(0, inputs.loadDemandW);

  if (loadTargetW > design.inverterCapacityW && !tripAll && switches.inverterOn) {
    alerts.push({ id: 'a_ovl', code: 'INVERTER-OVERLOAD', severity: 'critical', component: 'Hybrid Inverter', message: `Load ${loadTargetW.toFixed(0)} W exceeds inverter ${design.inverterCapacityW} W rating.`, timestamp: nowIso, acknowledged: false });
  }

  const cappedLoadDemandW = Math.min(loadTargetW, design.inverterCapacityW);
  const dcRequiredForLoadW = cappedLoadDemandW / invEff;

  let batteryPowerW = 0; // + charging, - discharging
  let gridExchangeW = 0; // + export, - import
  let dcBusVoltageV = design.dcBusVoltageV;

  const battEnabled = !tripAll && switches.batteryBreaker && !battOvertemp;
  if (inputs.batterySocPct <= 20) {
    alerts.push({ id: 'a_lowsoc', code: 'LOW-SOC', severity: 'warning', component: 'Battery BMS', message: `Battery SoC ${inputs.batterySocPct.toFixed(0)}% at 80% DoD reserve floor.`, timestamp: nowIso, acknowledged: false });
  }

  const netDcBeforeStorageW = combinedBusInW - dcRequiredForLoadW;
  let loadServedW = cappedLoadDemandW;

  if (netDcBeforeStorageW >= 0) {
    // Surplus generation: charge battery first, then export to grid or curtail/dump
    if (battEnabled && inputs.batterySocPct < 99) {
      const maxChgW = design.ratedPowerW * 0.7;
      batteryPowerW = Math.min(maxChgW, netDcBeforeStorageW);
    }
    const remainingSurplus = netDcBeforeStorageW - batteryPowerW;
    if (inputs.gridConnected && remainingSurplus > 0) {
      gridExchangeW = remainingSurplus * invEff;
    }
    if (remainingSurplus > 100 && !inputs.gridConnected) {
      dcBusVoltageV = design.dcBusVoltageV * 1.07; // Slight high bus voltage warning
      alerts.push({ id: 'a_ov', code: 'OVERVOLTAGE', severity: 'warning', component: 'DC Bus', message: `DC bus elevated (${dcBusVoltageV.toFixed(1)} V) with full battery & isolated grid.`, timestamp: nowIso, acknowledged: false });
    }
  } else {
    // Deficit: discharge battery down to 20% SoC, then grid import, else unmet load
    const deficitDcW = -netDcBeforeStorageW;
    let suppliedByBatt = 0;
    if (battEnabled && inputs.batterySocPct > 20) {
      const maxDisW = design.inverterCapacityW * 0.85;
      suppliedByBatt = Math.min(maxDisW, deficitDcW);
      batteryPowerW = -suppliedByBatt;
    }
    const remainingDeficitDc = deficitDcW - suppliedByBatt;
    if (remainingDeficitDc > 1) {
      if (inputs.gridConnected && switches.inverterOn && !tripAll) {
        gridExchangeW = -(remainingDeficitDc * invEff);
      } else {
        const shortfallAc = remainingDeficitDc * invEff;
        loadServedW = Math.max(0, cappedLoadDemandW - shortfallAc);
        dcBusVoltageV = design.dcBusVoltageV * 0.91;
        alerts.push({ id: 'a_uv', code: 'UNDERVOLTAGE', severity: 'warning', component: 'DC Bus', message: `DC bus sag (${dcBusVoltageV.toFixed(1)} V); generation + battery insufficient for load.`, timestamp: nowIso, acknowledged: false });
      }
    }
  }

  const unmetLoadW = Math.max(0, loadTargetW - loadServedW);
  const inverterOutputW = loadServedW + Math.max(0, gridExchangeW);

  const genCurrentA =
    design.generatorPhases === 3
      ? computeThreePhaseCurrentA(rawWindW, design.generatorRatedVoltageV, design.powerFactor, 1)
      : computeSinglePhaseCurrentA(rawWindW, design.generatorRatedVoltageV, design.powerFactor, 1);
  const acLoadCurrentA = computeSinglePhaseCurrentA(loadServedW, design.acBusVoltageV, 0.95, 1);

  if (genCurrentA > (design.ratedPowerW / Math.max(24, design.generatorRatedVoltageV)) * 1.35) {
    alerts.push({ id: 'a_oc', code: 'OVERCURRENT', severity: 'critical', component: 'Generator Breaker', message: `Generator current ${genCurrentA.toFixed(1)} A exceeds thermal breaker curve.`, timestamp: nowIso, acknowledged: false });
  }

  const totalLossesW =
    Math.max(0, rawWindW - windRectifiedW) +
    Math.max(0, (windRectifiedW - dumpLoadPowerW) * (1 - windCtrlEff)) +
    Math.max(0, rawSolarW - solarToBusW) +
    Math.max(0, inverterOutputW * (1 / invEff - 1));

  // Strict conservation reconciliation: Supply - Demand - Storage - Dump - Losses = Residual
  const unabsorbedSurplusW = !inputs.gridConnected && netDcBeforeStorageW > batteryPowerW ? netDcBeforeStorageW - batteryPowerW : 0;
  const powerBalanceResidualW =
    rawWindW + rawSolarW - Math.min(0, batteryPowerW) - Math.min(0, gridExchangeW) -
    (loadServedW + Math.max(0, batteryPowerW) + Math.max(0, gridExchangeW) + dumpLoadPowerW + totalLossesW + unabsorbedSurplusW);

  const components: CircuitComponentState[] = [
    {
      id: 'gen_3ph',
      name: `${design.generatorPhases}-Phase PMSG Generator`,
      category: 'generation',
      enabled: windActive,
      inputVoltageV: design.generatorRatedVoltageV,
      outputVoltageV: design.generatorRatedVoltageV,
      currentA: Number(genCurrentA.toFixed(1)),
      powerW: Number(rawWindW.toFixed(0)),
      efficiencyPct: Number((design.generatorEfficiency * 100).toFixed(1)),
      protectionNote: 'Thermal sensor + phase overcurrent breaker',
      status: tripAll ? 'tripped' : genOvertemp ? 'warning' : rawWindW > 1 ? 'active' : 'normal',
    },
    {
      id: 'rectifier',
      name: '3-Phase Bridge Rectifier & DC Link',
      category: 'conversion',
      enabled: windActive,
      inputVoltageV: design.generatorRatedVoltageV,
      outputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      currentA: Number((windRectifiedW / Math.max(12, dcBusVoltageV)).toFixed(1)),
      powerW: Number(windRectifiedW.toFixed(0)),
      efficiencyPct: 96,
      protectionNote: 'Surge protection device (SPD) + DC-link capacitor bank',
      status: tripAll ? 'tripped' : windRectifiedW > 1 ? 'active' : 'normal',
    },
    {
      id: 'wind_ctrl',
      name: 'Wind Charge Controller & Dump Load',
      category: 'protection',
      enabled: windActive,
      inputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      outputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      currentA: Number((windToBusW / Math.max(12, dcBusVoltageV)).toFixed(1)),
      powerW: Number(windToBusW.toFixed(0)),
      efficiencyPct: 96,
      protectionNote: 'Dedicated wind diversion dump resistor + dynamic brake',
      status: tripAll ? 'tripped' : dumpLoadPowerW > 5 ? 'warning' : windToBusW > 1 ? 'active' : 'normal',
    },
    {
      id: 'solar_mppt',
      name: 'Solar Array & Separate Solar MPPT',
      category: 'generation',
      enabled: solarActive,
      inputVoltageV: design.solarPanelVocV * 0.82,
      outputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      currentA: Number((solarToBusW / Math.max(12, dcBusVoltageV)).toFixed(1)),
      powerW: Number(solarToBusW.toFixed(0)),
      efficiencyPct: 97,
      protectionNote: 'Dedicated solar MPPT (never shared with wind AC input)',
      status: tripAll ? 'tripped' : !switches.solarBreaker ? 'off' : solarToBusW > 1 ? 'active' : 'normal',
    },
    {
      id: 'battery_bms',
      name: `Battery Bank (${design.batteryVoltageV}V) & BMS`,
      category: 'storage',
      enabled: battEnabled,
      inputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      outputVoltageV: design.batteryVoltageV,
      currentA: Number((Math.abs(batteryPowerW) / Math.max(12, design.batteryVoltageV)).toFixed(1)),
      powerW: Number(batteryPowerW.toFixed(0)),
      efficiencyPct: Number((design.batteryRoundTripEff * 100).toFixed(1)),
      protectionNote: 'DC isolator, Class-T fuse, cell thermal & DoD BMS limit',
      status: tripAll ? 'tripped' : battOvertemp ? 'warning' : !switches.batteryBreaker ? 'off' : 'active',
    },
    {
      id: 'hybrid_inv',
      name: 'Hybrid Inverter & AC Distribution',
      category: 'distribution',
      enabled: !tripAll && switches.inverterOn,
      inputVoltageV: Number(dcBusVoltageV.toFixed(1)),
      outputVoltageV: design.acBusVoltageV,
      currentA: Number(acLoadCurrentA.toFixed(1)),
      powerW: Number(inverterOutputW.toFixed(0)),
      efficiencyPct: 94,
      protectionNote: 'AC MCB, RCD/RCCB, earthing & IS/IEC 62305 SPD',
      status: tripAll ? 'tripped' : !switches.inverterOn ? 'off' : loadServedW > 1 ? 'active' : 'normal',
    },
  ];

  return {
    windPowerW: Number(rawWindW.toFixed(1)),
    solarPowerW: Number(rawSolarW.toFixed(1)),
    combinedGenerationW: Number((rawWindW + rawSolarW).toFixed(1)),
    batteryPowerW: Number(batteryPowerW.toFixed(1)),
    dumpLoadPowerW: Number(dumpLoadPowerW.toFixed(1)),
    inverterOutputW: Number(inverterOutputW.toFixed(1)),
    loadServedW: Number(loadServedW.toFixed(1)),
    unmetLoadW: Number(unmetLoadW.toFixed(1)),
    gridExchangeW: Number(gridExchangeW.toFixed(1)),
    totalLossesW: Number(totalLossesW.toFixed(1)),
    dcBusVoltageV: Number(dcBusVoltageV.toFixed(1)),
    generatorRpm: Number(genRpm.toFixed(0)),
    generatorFrequencyHz: Number(genFreqHz.toFixed(1)),
    generatorCurrentA: Number(genCurrentA.toFixed(1)),
    acLoadCurrentA: Number(acLoadCurrentA.toFixed(1)),
    powerBalanceResidualW: Number(powerBalanceResidualW.toFixed(3)),
    components,
    alerts,
  };
}
