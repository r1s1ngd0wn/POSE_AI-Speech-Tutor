-- AI Speaking Tutor: stored Free talk conversations, one row per conversation. Holds the turns and the
-- measures computed from them; never audio, and never the wording of a turn the word filter blocked.
-- Deleted with the child profile by the backend. Same key/value shape as the other tutor tables; only
-- the trusted backend connects, so row level security is enabled with no policies.
CREATE TABLE IF NOT EXISTS public.tutor_chats (id text PRIMARY KEY, value jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS tutor_chats_child ON public.tutor_chats ((value->>'childId'));
ALTER TABLE public.tutor_chats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_chats FROM anon, authenticated;
GRANT ALL ON public.tutor_chats TO service_role;
