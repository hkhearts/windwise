# AEROSPIRA — Interactive Archimedean Wind Turbine Digital Twin

**AEROSPIRA** is a light-themed, full-screen, physics-driven 3D engineering digital twin of your Archimedean spiral wind turbine (`public/models/archimedes-windmill.glb`), built with **React**, **TypeScript**, **Three.js**, **Zustand**, and **Recharts** in a natural morning outdoor environment.

---

## 1. Inspected GLB Model (`public/models/archimedes-windmill.glb`)

- **Source Mesh**: Single merged `mesh_0` (`material_0`), **20,363 raw vertices** (17,461 referenced), **30,014 triangles** under `Sketchfab_Scene` → `Sketchfab_model` (+90° X) → `USDRoot` → `root` → `mesh_0`.
- **Runtime Topology Segmentation (`src/engine/glbAnalyzer.ts`)**:
  Preserves your original GLB geometry without substitution and splits `mesh_0` into 8 configurable sub-parts:
  - `Spiral Blade #1` (4,301 tris), `Spiral Blade #2` (4,179 tris), `Spiral Blade #3` (4,237 tris)
  - `Rotor Hub Sleeve` (5,407 tris) & `Central Drive Shaft` (136 tris, coaxial along **X-axis**)
  - `Stationary Support Frame & Base` (5,312 tris), `Front Nose Cap & Bearing Housing` (3,458 tris), `Rear Generator Nacelle Cap` (2,984 tris)
- **Coupled Drivetrain (`src/engine/scene/GeneratorAssembly.ts`)**: Adds a separate flexible shaft coupling, cutaway 6-pole PMSG rotor/stator, conduit with translucent blue/purple energy pulses, and an electrical receiver cabinet behind the leeward shaft end.

---

## 2. Running Locally & Testing

```bash
npm install
npm run dev      # Start AEROSPIRA locally at http://localhost:5173
npm test         # Run physics conservation, dynamics & load-coupling tests
npm run build    # Type-check (tsc -b) and bundle production assets
```

---

## 3. Visualization Modes & Wind Representation

- **Cartoon-Inspired Smooth Wave Wind (`src/engine/scene/WaveWindRibbons.ts`)**: Uses 26 custom GLSL shader-animated translucent curves (no particle clouds or rigid straight lines) synchronized with wind speed, direction (`0–360°`), rotor deflection, and wake swirl.
- **10 Mutually Exclusive Unity-Style Modes (`src/components/RightModeToolbar.tsx`)**:
  1. **Normal**: Morning sky/meadow daylight, realistic materials, smooth translucent blue wind curves.
  2. **Velocity**: Reduced-order velocity color-mapped flow curves & axial velocity slice (`m/s`, Not CFD).
  3. **Pressure**: Bernoulli-estimated blade ΔP vertex colors & pressure contour slice (`Pa`, Not CFD).
  4. **Temperature**: Heat-wave shimmer & thermal loss zones on bearings/stator (`°C`).
  5. **Force**: Physically derived per-blade Lift, Drag, Tangential, Radial & Resultant vectors.
  6. **Torque**: Curved shaft torque balance arcs ($T_{\text{aero}}$ vs $T_{\text{gen}}$).
  7. **Wake**: Expanding downstream wake deficit envelope & helical wake curves.
  8. **Material**: Color-coded material assignments across GLB & generator components.
  9. **Wireframe**: Clean mesh topology inspection on the actual 30,014-triangle GLB geometry.
  10. **Lighting**: Interactive morning sun azimuth, elevation & soft shadow inspection.

---

## 4. Physics Equations & Calibration

- **Available Wind Power**: $P_{\text{wind}} = \frac{1}{2} \rho A V^3$, with $A = \pi R^2$ (axial conical rotor) or $A = D \times H$ (vertical projected override), and ideal-gas air density $\rho = P / (R_{\text{air}} T_K)$.
- **Rotational Dynamics (Sub-stepped RK4)**: $I \frac{d\omega}{dt} = T_{\text{aero}} - T_{\text{gen}} - T_{\text{friction}}$.
- **Tip Speed Ratio & Power Coefficient**: $\text{TSR} = \frac{\omega R}{V}$, $C_p = \frac{P_{\text{shaft}}}{P_{\text{wind}}} \le C_{p,\text{cap}} < 0.5926$.
- **Adding Measured Data / Future CFD**: Open **Controls → Advanced Settings → Cal** to enter measured wind/RPM/power points and auto-fit aerodynamic/loss coefficients, or swap `evaluateAerodynamics()` in `src/physics/aerodynamics.ts` with a CFD lookup/API adapter.

---

## 5. Controls & Shortcuts

- **Orbit / Zoom / Pan**: Left drag / Scroll / Right drag · **Click 3D Part**: Inspect component
- **Space**: Play/Pause · **R**: Reset camera · **F**: Toggle Full-View Zen Mode
