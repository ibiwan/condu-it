create extension if not exists "uuid-ossp";

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  kid_name text default 'Kid'
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  direction text not null check (direction in ('kid_to_ai', 'ai_to_kid')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  content text not null
);

create index on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Authenticated users (parent) have full access
create policy "parent_all_conversations" on public.conversations
  for all to authenticated using (true) with check (true);

create policy "parent_all_messages" on public.messages
  for all to authenticated using (true) with check (true);

-- Anon (kid) can create and read conversations
create policy "kid_create_conversation" on public.conversations
  for insert to anon with check (true);

create policy "kid_read_conversation" on public.conversations
  for select to anon using (true);

-- Kid can send messages to AI
create policy "kid_insert_messages" on public.messages
  for insert to anon with check (direction = 'kid_to_ai');

-- Kid can read: all their own messages (any status) + approved AI messages
create policy "kid_read_messages" on public.messages
  for select to anon
  using (direction = 'kid_to_ai' or status = 'approved');
