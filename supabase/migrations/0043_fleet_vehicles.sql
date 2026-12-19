-- ============================================================
-- Watchtower migration 0043: fleet_vehicles — where each shared vehicle sits
-- Aristauto shares the live health of some vehicles (fleet-health edge
-- function). Its feed has no position, so a company admin places each
-- vehicle on the tactical map; this table remembers where.
-- Only the short VIN (first 5 … last 5) is ever stored here, never the full VIN.
-- Nothing is seeded: an admin places the vehicle from the map.
-- Idempotent: safe to run more than once.
-- ============================================================

create table if not exists public.fleet_vehicles (
  org_id       uuid not null references public.organizations (id) on delete cascade,
  vin_short    text not null check (vin_short ~ '^[A-HJ-NPR-Z0-9]{5}…[A-HJ-NPR-Z0-9]{5}$'),
  unit         text not null default '' check (char_length(unit) <= 80),
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  place_label  text not null default '' check (char_length(place_label) <= 120),
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (org_id, vin_short)
);

alter table public.fleet_vehicles enable row level security;

-- Members read their company's vehicles; company admins (and platform
-- staff viewing that company) place, move and remove them.
drop policy if exists fleet_vehicles_read on public.fleet_vehicles;
create policy fleet_vehicles_read on public.fleet_vehicles
  for select using (org_id = public.current_org_id());
drop policy if exists fleet_vehicles_insert on public.fleet_vehicles;
create policy fleet_vehicles_insert on public.fleet_vehicles
  for insert with check (
    org_id = public.current_org_id()
    and (public.current_role_at_least('admin') or public.is_platform_staff())
  );
drop policy if exists fleet_vehicles_update on public.fleet_vehicles;
create policy fleet_vehicles_update on public.fleet_vehicles
  for update using (
    org_id = public.current_org_id()
    and (public.current_role_at_least('admin') or public.is_platform_staff())
  ) with check (org_id = public.current_org_id());
drop policy if exists fleet_vehicles_delete on public.fleet_vehicles;
create policy fleet_vehicles_delete on public.fleet_vehicles
  for delete using (
    org_id = public.current_org_id()
    and (public.current_role_at_least('admin') or public.is_platform_staff())
  );

-- ---------- live sync ----------
do $$ begin
  alter publication supabase_realtime add table public.fleet_vehicles;
exception when duplicate_object then null; end $$;
