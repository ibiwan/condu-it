alter table public.messages
  add column anonymized_content text;

-- Replaces original kid message content with the anonymized version
-- for messages older than 7 days. Called by pg_cron and/or the
-- purge-old-content edge function.
create or replace function public.purge_old_message_originals()
returns integer
language sql
security definer
as $$
  with updated as (
    update public.messages
    set content = anonymized_content
    where direction = 'kid_to_ai'
      and anonymized_content is not null
      and created_at < now() - interval '7 days'
      and content is distinct from anonymized_content
    returning id
  )
  select count(*)::integer from updated;
$$;

-- pg_cron: enable via Supabase Dashboard → Database → Extensions → pg_cron
-- If unavailable, call the purge-old-content edge function on a schedule instead.
create extension if not exists pg_cron;

select cron.schedule(
  'purge-kid-message-originals',
  '0 3 * * *',
  'select public.purge_old_message_originals()'
);
