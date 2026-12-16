-- FALT : comptes en base (FAUCONDEV, mode compatible Supabase)
create table if not exists public.cockpits (
  user_id uuid primary key default auth.uid(),
  data jsonb not null default '{}'::jsonb,
  maj_le timestamptz not null default now()
);
alter table public.cockpits enable row level security;
create policy "cockpit_lecture" on public.cockpits for select to authenticated using (auth.uid() = user_id);
create policy "cockpit_ajout" on public.cockpits for insert to authenticated with check (auth.uid() = user_id);
create policy "cockpit_maj" on public.cockpits for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.patrimoine (
  user_id uuid primary key default auth.uid(),
  snapshot jsonb,
  maj_le timestamptz not null default now()
);
alter table public.patrimoine enable row level security;
create policy "patrimoine_lecture" on public.patrimoine for select to authenticated using (auth.uid() = user_id);
create policy "patrimoine_ajout" on public.patrimoine for insert to authenticated with check (auth.uid() = user_id);
create policy "patrimoine_maj" on public.patrimoine for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.abonnements (
  user_id uuid primary key,
  plan text,
  billing text,
  mvp boolean not null default false,
  status text,
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.abonnements enable row level security;
create policy "abonnement_lecture" on public.abonnements for select to authenticated using (auth.uid() = user_id);

create table if not exists public.api_cles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  nom text not null,
  prefixe text not null,
  hash text not null unique,
  cree_le timestamptz not null default now(),
  dernier_usage timestamptz,
  revoquee_le timestamptz
);
alter table public.api_cles enable row level security;
