-- 015_analytics_events.sql
-- Own analytics collector (issue #91, phase 1): page views + every click,
-- stored in Supabase so the admin dashboard shows all visits/numbers/clicks
-- without depending on GA surfacing. GA history is phase 2.
--
-- DO NOT run this against production from the app. Apply it yourself in the
-- Supabase SQL editor for project islvhbgogwxgconhldsi.
--
-- After it succeeds:
--   - Visitors (anon) can INSERT events via the track Netlify function only
--     in practice; they cannot read, update or delete anything.
--   - The admin (public.is_admin(), migration 006) can read everything in
--     /admin/analytics and delete old rows if ever needed.
-- No personal data is stored: no IP, no email/phone (the track function
-- strips those patterns), mailto:/tel: hrefs are reduced to the scheme.

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL CHECK (event_type IN ('page_view', 'click', 'custom')),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 80),
  path text NOT NULL DEFAULT '' CHECK (char_length(path) <= 300),
  lang text NOT NULL DEFAULT '' CHECK (char_length(lang) <= 10),
  session_id text NOT NULL DEFAULT '' CHECK (char_length(session_id) <= 64),
  visitor_id text NOT NULL DEFAULT '' CHECK (char_length(visitor_id) <= 64),
  referrer text NOT NULL DEFAULT '' CHECK (char_length(referrer) <= 300),
  utm jsonb NOT NULL DEFAULT '{}'::jsonb,
  device jsonb NOT NULL DEFAULT '{}'::jsonb,
  element jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS analytics_events_created_at_idx
  ON public.analytics_events (created_at DESC);
CREATE INDEX IF NOT EXISTS analytics_events_type_created_idx
  ON public.analytics_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS analytics_events_path_idx
  ON public.analytics_events (path);
CREATE INDEX IF NOT EXISTS analytics_events_session_idx
  ON public.analytics_events (session_id);
CREATE INDEX IF NOT EXISTS analytics_events_visitor_idx
  ON public.analytics_events (visitor_id);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can insert analytics events" ON public.analytics_events;
CREATE POLICY "Anyone can insert analytics events"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    event_type IN ('page_view', 'click', 'custom')
    AND char_length(event_name) <= 80
    AND char_length(path) <= 300
    AND char_length(session_id) <= 64
    AND char_length(visitor_id) <= 64
  );

DROP POLICY IF EXISTS "Admins can view analytics events" ON public.analytics_events;
CREATE POLICY "Admins can view analytics events"
  ON public.analytics_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete analytics events" ON public.analytics_events;
CREATE POLICY "Admins can delete analytics events"
  ON public.analytics_events
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON TABLE public.analytics_events FROM anon;
GRANT INSERT ON TABLE public.analytics_events TO anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.analytics_events TO authenticated;
