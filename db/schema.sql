-- AEROSPIRA — PostgreSQL + PostGIS Research Schema
-- Supports location-aware wind intelligence, synthetic generation, AI training,
-- Archimedean spiral digital twin runs, train-induced airflow research,
-- structural FEA-traceable load cases, and engineering visualizations.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  region TEXT,
  country TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  geom GEOGRAPHY(POINT, 4326),
  elevation_m DOUBLE PRECISION DEFAULT 0,
  terrain_category TEXT NOT NULL DEFAULT 'open_rural',
  roughness_z0_m DOUBLE PRECISION NOT NULL DEFAULT 0.05,
  wind_shear_alpha DOUBLE PRECISION NOT NULL DEFAULT 0.143,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS data_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider_type TEXT NOT NULL, -- 'NIWE' | 'NASA_POWER' | 'ERA5' | 'LOCAL_UPLOAD'
  endpoint_url TEXT,
  status TEXT NOT NULL DEFAULT 'configured',
  auth_required BOOLEAN NOT NULL DEFAULT FALSE,
  citation TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS weather_records (
  id BIGSERIAL PRIMARY KEY,
  location_id UUID REFERENCES locations(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES data_sources(id),
  dataset_id TEXT NOT NULL,
  timestamp_utc TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  ref_height_m DOUBLE PRECISION NOT NULL,
  estimated_height_m DOUBLE PRECISION NOT NULL,
  wind_speed_orig_ms DOUBLE PRECISION NOT NULL,
  wind_speed_height_adj_ms DOUBLE PRECISION NOT NULL,
  wind_speed_site_adj_ms DOUBLE PRECISION NOT NULL,
  u_component_ms DOUBLE PRECISION,
  v_component_ms DOUBLE PRECISION,
  wind_direction_deg DOUBLE PRECISION NOT NULL,
  wind_gust_ms DOUBLE PRECISION,
  temperature_c DOUBLE PRECISION,
  pressure_hpa DOUBLE PRECISION,
  humidity_pct DOUBLE PRECISION,
  air_density_kgm3 DOUBLE PRECISION NOT NULL,
  data_type TEXT NOT NULL CHECK (data_type IN ('MEASURED_OR_REANALYSIS', 'DERIVED')),
  quality_flag TEXT NOT NULL DEFAULT 'VALID',
  retrieval_date TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_weather_loc_ts ON weather_records(location_id, timestamp_utc);

CREATE TABLE IF NOT EXISTS synthetic_datasets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  location_id UUID REFERENCES locations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  interval_minutes INTEGER NOT NULL,
  ref_height_m DOUBLE PRECISION NOT NULL,
  target_height_m DOUBLE PRECISION NOT NULL,
  weibull_k DOUBLE PRECISION NOT NULL,
  weibull_c DOUBLE PRECISION NOT NULL,
  autocorrelation_rho DOUBLE PRECISION NOT NULL,
  seed INTEGER NOT NULL,
  config_json JSONB NOT NULL,
  validation_summary_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS synthetic_records (
  id BIGSERIAL PRIMARY KEY,
  dataset_id UUID REFERENCES synthetic_datasets(id) ON DELETE CASCADE,
  timestamp_utc TIMESTAMPTZ NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  wind_speed_ms DOUBLE PRECISION NOT NULL,
  wind_direction_deg DOUBLE PRECISION NOT NULL,
  wind_gust_ms DOUBLE PRECISION NOT NULL,
  temperature_c DOUBLE PRECISION NOT NULL,
  air_density_kgm3 DOUBLE PRECISION NOT NULL,
  ref_height_m DOUBLE PRECISION NOT NULL,
  estimated_height_m DOUBLE PRECISION NOT NULL,
  data_source TEXT NOT NULL,
  data_type TEXT NOT NULL CHECK (data_type IN ('SYNTHETIC', 'SIMULATED_STRESS_SCENARIO')),
  scenario_id TEXT NOT NULL,
  quality_flag TEXT NOT NULL DEFAULT 'GENERATED'
);
CREATE INDEX IF NOT EXISTS idx_synth_ds_ts ON synthetic_records(dataset_id, timestamp_utc);

CREATE TABLE IF NOT EXISTS turbine_configurations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  design_rating_kw DOUBLE PRECISION NOT NULL,
  rotor_diameter_m DOUBLE PRECISION NOT NULL,
  rotor_height_m DOUBLE PRECISION NOT NULL,
  blade_count INTEGER NOT NULL,
  spiral_pitch_deg DOUBLE PRECISION NOT NULL,
  inertia_kgm2 DOUBLE PRECISION NOT NULL,
  swept_area_m2 DOUBLE PRECISION NOT NULL,
  installation_mode TEXT NOT NULL CHECK (installation_mode IN ('natural_wind', 'railway_trackside')),
  installation_height_m DOUBLE PRECISION NOT NULL,
  generator_spec_json JSONB NOT NULL,
  unverified_fields_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS simulation_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  turbine_config_id UUID REFERENCES turbine_configurations(id) ON DELETE SET NULL,
  dataset_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('natural_wind', 'train_airflow')),
  dt_seconds DOUBLE PRECISION NOT NULL,
  air_density_kgm3 DOUBLE PRECISION NOT NULL,
  generator_load_ohm DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  summary_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rotor_results (
  id BIGSERIAL PRIMARY KEY,
  run_id UUID REFERENCES simulation_runs(id) ON DELETE CASCADE,
  timestamp_s DOUBLE PRECISION NOT NULL,
  wind_speed_ms DOUBLE PRECISION NOT NULL,
  wind_direction_deg DOUBLE PRECISION NOT NULL,
  rotor_rpm DOUBLE PRECISION NOT NULL,
  omega_rads DOUBLE PRECISION NOT NULL,
  tsr DOUBLE PRECISION NOT NULL,
  cp DOUBLE PRECISION NOT NULL,
  aero_torque_nm DOUBLE PRECISION NOT NULL,
  friction_torque_nm DOUBLE PRECISION NOT NULL,
  net_torque_nm DOUBLE PRECISION NOT NULL,
  mechanical_power_w DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS electrical_results (
  id BIGSERIAL PRIMARY KEY,
  run_id UUID REFERENCES simulation_runs(id) ON DELETE CASCADE,
  timestamp_s DOUBLE PRECISION NOT NULL,
  gen_torque_nm DOUBLE PRECISION NOT NULL,
  voltage_v DOUBLE PRECISION NOT NULL,
  current_a DOUBLE PRECISION NOT NULL,
  electrical_power_w DOUBLE PRECISION NOT NULL,
  gen_efficiency DOUBLE PRECISION NOT NULL,
  energy_wh DOUBLE PRECISION NOT NULL,
  cumulative_energy_kwh DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS train_configurations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  train_type TEXT NOT NULL,
  speed_kmh DOUBLE PRECISION NOT NULL,
  speed_ms DOUBLE PRECISION NOT NULL,
  length_m DOUBLE PRECISION NOT NULL,
  frontal_area_m2 DOUBLE PRECISION NOT NULL,
  turbine_clearance_m DOUBLE PRECISION NOT NULL,
  turbine_height_m DOUBLE PRECISION NOT NULL,
  direction_deg DOUBLE PRECISION NOT NULL,
  blockage_factor DOUBLE PRECISION NOT NULL,
  ambient_wind_ms DOUBLE PRECISION NOT NULL,
  trains_per_day INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS train_airflow_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  train_config_id UUID REFERENCES train_configurations(id) ON DELETE CASCADE,
  run_id UUID REFERENCES simulation_runs(id) ON DELETE SET NULL,
  simulation_method TEXT NOT NULL CHECK (simulation_method IN ('analytical_transient', 'openfoam_cfd_import')),
  peak_velocity_ms DOUBLE PRECISION NOT NULL,
  duration_s DOUBLE PRECISION NOT NULL,
  peak_power_w DOUBLE PRECISION NOT NULL,
  avg_power_w DOUBLE PRECISION NOT NULL,
  energy_per_passage_wh DOUBLE PRECISION NOT NULL,
  daily_energy_kwh DOUBLE PRECISION NOT NULL,
  safety_clearance_ok BOOLEAN NOT NULL,
  timeseries_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS structural_models (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  turbine_config_id UUID REFERENCES turbine_configurations(id) ON DELETE SET NULL,
  installation_mode TEXT NOT NULL CHECK (installation_mode IN ('natural_wind', 'railway_trackside')),
  material_name TEXT NOT NULL,
  yield_strength_mpa DOUBLE PRECISION NOT NULL,
  youngs_modulus_gpa DOUBLE PRECISION NOT NULL,
  safety_factor_target DOUBLE PRECISION NOT NULL,
  mesh_nodes_count INTEGER NOT NULL,
  mesh_elements_count INTEGER NOT NULL,
  solver_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS structural_load_cases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  structural_model_id UUID REFERENCES structural_models(id) ON DELETE CASCADE,
  source_simulation_id UUID REFERENCES simulation_runs(id) ON DELETE SET NULL,
  load_case_name TEXT NOT NULL,
  installation_mode TEXT NOT NULL,
  wind_load_n DOUBLE PRECISION NOT NULL,
  thrust_n DOUBLE PRECISION NOT NULL,
  aero_torque_nm DOUBLE PRECISION NOT NULL,
  centrifugal_n DOUBLE PRECISION NOT NULL,
  pressure_peak_pa DOUBLE PRECISION NOT NULL,
  excitation_freq_hz DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS structural_results (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  load_case_id UUID REFERENCES structural_load_cases(id) ON DELETE CASCADE,
  max_von_mises_mpa DOUBLE PRECISION NOT NULL,
  max_principal_stress_mpa DOUBLE PRECISION NOT NULL,
  yield_utilization_pct DOUBLE PRECISION NOT NULL,
  max_displacement_mm DOUBLE PRECISION NOT NULL,
  buckling_load_factor DOUBLE PRECISION NOT NULL,
  first_natural_freq_hz DOUBLE PRECISION NOT NULL,
  fatigue_damage_index DOUBLE PRECISION NOT NULL,
  fatigue_life_cycles DOUBLE PRECISION NOT NULL,
  foundation_overturning_knm DOUBLE PRECISION NOT NULL,
  foundation_bearing_kpa DOUBLE PRECISION NOT NULL,
  anchor_bolt_tension_kn DOUBLE PRECISION NOT NULL,
  solver_status TEXT NOT NULL,
  nodes_json JSONB NOT NULL,
  elements_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS engineering_visualizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source_simulation_id UUID REFERENCES simulation_runs(id) ON DELETE SET NULL,
  dataset_id TEXT,
  load_case_id UUID REFERENCES structural_load_cases(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  metadata_json JSONB NOT NULL,
  field_payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS model_registry (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_type TEXT NOT NULL CHECK (task_type IN ('model_a_wind', 'model_b_performance', 'model_c_energy')),
  architecture TEXT NOT NULL,
  version TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  feature_names_json JSONB NOT NULL,
  metrics_json JSONB NOT NULL,
  artifact_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS model_training_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  model_id UUID REFERENCES model_registry(id) ON DELETE CASCADE,
  train_size INTEGER NOT NULL,
  val_size INTEGER NOT NULL,
  test_size INTEGER NOT NULL,
  split_policy TEXT NOT NULL,
  epochs INTEGER NOT NULL,
  history_json JSONB NOT NULL,
  mae DOUBLE PRECISION NOT NULL,
  rmse DOUBLE PRECISION NOT NULL,
  bias DOUBLE PRECISION NOT NULL,
  r2 DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS validation_results (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metric_name TEXT NOT NULL,
  computed_value DOUBLE PRECISION NOT NULL,
  reference_value DOUBLE PRECISION,
  status TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
