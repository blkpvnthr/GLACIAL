// GLACIAL Supabase barrel. Minimal re-export of the client; GLACIAL auth flows are
// added in a later milestone (M1.4/M1.5). Points at GLACIAL's OWN Supabase project via
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — never the BLKPVNTHR.OS project.
export { supabase, isSupabaseConfigured } from './client'
