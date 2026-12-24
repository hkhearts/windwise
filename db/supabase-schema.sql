-- WindWise – Intelligent Residential Wind Energy Assessment (Sivakasi, Tamil Nadu)
-- Complete Supabase PostgreSQL Schema with Row Level Security (RLS)

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT,
  phone TEXT,
  default_city TEXT NOT NULL DEFAULT 'Sivakasi',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_m DOUBLE PRECISION,
  address TEXT,
  locality TEXT,
  city TEXT,
  district TEXT,
  state TEXT,
  country TEXT,
  elevation_m DOUBLE PRECISION,
  within_sivakasi_boundary BOOLEAN NOT NULL DEFAULT FALSE,
  boundary_note TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wind_resource_data (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL,
  source_url TEXT,
  reference_height_m DOUBLE PRECISION NOT NULL,
  mean_wind_speed_ms DOUBLE PRECISION NOT NULL,
  weibull_a DOUBLE PRECISION,
  weibull_k DOUBLE PRECISION,
  power_density_wm2 DOUBLE PRECISION,
  air_density_kgm3 DOUBLE PRECISION,
  mean_temperature_c DOUBLE PRECISION,
  dominant_direction_deg DOUBLE PRECISION,
  monthly_profile_json JSONB,
  spatial_resolution TEXT,
  observation_period TEXT,
  grid_lat DOUBLE PRECISION,
  grid_lon DOUBLE PRECISION,
  grid_distance_km DOUBLE PRECISION,
  data_quality_status TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS turbine_models (
  id TEXT PRIMARY KEY,
  manufacturer TEXT NOT NULL,
  model_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('HAWT', 'VAWT')),
  subtype TEXT NOT NULL,
  rated_power_kw DOUBLE PRECISION NOT NULL,
  cut_in_ms DOUBLE PRECISION NOT NULL,
  rated_speed_ms DOUBLE PRECISION NOT NULL,
  cut_out_ms DOUBLE PRECISION,
  rotor_diameter_m DOUBLE PRECISION NOT NULL,
  rotor_height_m DOUBLE PRECISION,
  swept_area_m2 DOUBLE PRECISION NOT NULL,
  recommended_hub_height_m DOUBLE PRECISION NOT NULL,
  generator_type TEXT,
  rated_voltage_v TEXT,
  blade_count INTEGER,
  power_curve_json JSONB,
  noise_db DOUBLE PRECISION,
  weight_kg DOUBLE PRECISION,
  warranty_years INTEGER,
  documentation_url TEXT,
  price_inr DOUBLE PRECISION,
  price_status TEXT NOT NULL,
  is_verified_spec BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS recommendations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  selected_turbine_id TEXT REFERENCES turbine_models(id),
  recommended_category TEXT NOT NULL CHECK (recommended_category IN ('HAWT', 'VAWT', 'NONE')),
  recommended_subtype TEXT,
  suitability_status TEXT NOT NULL,
  hawt_score DOUBLE PRECISION NOT NULL,
  vawt_score DOUBLE PRECISION NOT NULL,
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('High', 'Moderate', 'Low')),
  estimated_aep_kwh DOUBLE PRECISION NOT NULL,
  estimated_hub_height_m DOUBLE PRECISION NOT NULL,
  reasoning_json JSONB NOT NULL,
  assessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS residential_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  monthly_consumption_kwh DOUBLE PRECISION,
  monthly_bill_inr DOUBLE PRECISION,
  residents_count INTEGER DEFAULT 4,
  appliances_json JSONB,
  grid_connected BOOLEAN NOT NULL DEFAULT TRUE,
  custom_tariff_inr DOUBLE PRECISION,
  terrain_type TEXT NOT NULL DEFAULT 'suburban_residential',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS engineering_calculations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recommendation_id UUID NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
  engine_version TEXT NOT NULL DEFAULT 'windwise-eng-1.0.0',
  inputs_json JSONB NOT NULL,
  outputs_json JSONB NOT NULL,
  assumptions_json JSONB NOT NULL,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_boq (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recommendation_id UUID NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
  serial_no INTEGER NOT NULL,
  category TEXT NOT NULL,
  material TEXT NOT NULL,
  specification TEXT,
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  unit_cost_inr DOUBLE PRECISION NOT NULL,
  total_cost_inr DOUBLE PRECISION NOT NULL,
  supplier_reference TEXT,
  price_status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recommendation_id UUID NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
  report_number INTEGER NOT NULL CHECK (report_number BETWEEN 1 AND 12),
  report_name TEXT NOT NULL,
  generation_status TEXT NOT NULL,
  document_path TEXT,
  content_json JSONB,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  recommendation_id UUID REFERENCES recommendations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (RLS) on all user-owned tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE wind_resource_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE residential_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_calculations ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_boq ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE turbine_models ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read turbine catalog" ON turbine_models FOR SELECT USING (TRUE);
CREATE POLICY "Users read own profile" ON users FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON users FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users manage own locations" ON locations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own wind data" ON wind_resource_data FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own recommendations" ON recommendations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own residential profiles" ON residential_profiles FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own engineering calcs" ON engineering_calculations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own boq" ON project_boq FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own reports" ON project_reports FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users manage own saved assessments" ON saved_assessments FOR ALL USING (auth.uid() = user_id);
