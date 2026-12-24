import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SavedAssessment } from './types';

const STORAGE_KEY = 'windwise_saved_assessments_v1';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseClient: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export const isSupabaseConfigured = Boolean(supabaseClient);

export function loadLocalAssessments(): SavedAssessment[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedAssessment[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalAssessment(item: SavedAssessment): SavedAssessment[] {
  const existing = loadLocalAssessments().filter((x) => x.id !== item.id);
  const next = [item, ...existing].slice(0, 25);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function deleteLocalAssessment(id: string): SavedAssessment[] {
  const next = loadLocalAssessments().filter((x) => x.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export async function persistAssessmentCloudOrLocal(item: SavedAssessment): Promise<{
  saved: SavedAssessment[];
  mode: 'supabase' | 'local_offline';
}> {
  const local = saveLocalAssessment(item);
  if (!supabaseClient) {
    return { saved: local, mode: 'local_offline' };
  }
  try {
    const { data: userData } = await supabaseClient.auth.getUser();
    if (!userData.user) {
      return { saved: local, mode: 'local_offline' };
    }
    await supabaseClient.from('saved_assessments').upsert({
      id: item.id,
      user_id: userData.user.id,
      title: item.title,
      summary_json: {
        location: item.location,
        recommendation: {
          category: item.recommendation.recommendedCategory,
          model: item.recommendation.recommendedModel?.turbine.modelName,
          aepKwh: item.recommendation.recommendedModel?.netAepKwh,
          confidence: item.recommendation.confidence,
        },
        costInr: item.suite.boq.grandTotalInr,
        annualSavingsInr: item.suite.consumptionAndSavings.annualSavingsInr,
      },
    });
    return { saved: local, mode: 'supabase' };
  } catch {
    return { saved: local, mode: 'local_offline' };
  }
}
