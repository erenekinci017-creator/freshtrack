/* FreshTrack — Supabase connection settings
 *
 * The publishable (anon) key is designed to be public: it only allows what the
 * Row Level Security policies in sql/schema.sql allow.
 * NEVER put the secret / service_role key in any frontend file.
 */
window.FT = window.FT || {};

FT.supabaseConfig = {
  url: 'https://zoauzgevsrkitcxhfwhk.supabase.co',
  publishableKey: 'sb_publishable_d6AO23rOvr4-8lRD79Y9oQ_u8JpW6Qb'
};
