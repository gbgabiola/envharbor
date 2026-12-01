import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
export const supabase =
  !demoMode && url && publishableKey && !url.includes('your-project')
    ? createClient<Database>(url, publishableKey, {
        auth: { flowType: 'pkce', detectSessionInUrl: true },
      })
    : null;
