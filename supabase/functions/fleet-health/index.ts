// ============================================================
// Watchtower edge function: fleet-health
// Live vehicle health shared by Aristauto (its fleet-health-feed function),
// for the tactical map's Vehicles layer.
// - Signed-in Watchtower members only.
// - The feed key stays here: Supabase secret FLEET_FEED_KEY.
// - Browsers only ever get the short VIN (first 5 … last 5), never the full VIN.
// - Only ONE company sees these vehicles: Remtech's, pinned by its id in the
//   Supabase secret FLEET_FEED_ORG_ID (an id, so renaming a company changes
//   nothing). Every member of that company gets every shared vehicle; its
//   company admins (and platform staff viewing it) also place them
//   (fleet_vehicles, migration 0043). Every other company gets an empty list,
//   admins included. If the secret is missing, nobody gets any vehicle.
// - The feed is cached for 60 s.
// POST {} → { at, vehicles: [...], can_place }
// ============================================================

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

const SUPA = Deno.env.get('SUPABASE_URL')!;
const SVC = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const H = { apikey: SVC, Authorization: `Bearer ${SVC}` };

const FEED_URL = 'https://zycouagryaitcuvqnwdz.supabase.co/functions/v1/fleet-health-feed';
// Public "anon" key of the Aristauto project: the same one every browser on aristauto.net already has.
const ARISTAUTO_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp5Y291YWdyeWFpdGN1dnFud2R6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ3MDIwNjgsImV4cCI6MjA5MDI3ODA2OH0.XeNRbiJl1tCIO7wnH_vfOl7HKioPBvfFdIippqCYmdw';
const CACHE_MS = 60 * 1000;

type Row = Record<string, any>;
type Vehicle = {
  vin_short: string; unit: string; health: string; last_scan_at: string | null; source: string | null;
  fault_count: number | null; faults: { code: string; module: string; kind: string }[];
  mil_on: boolean; modules_reporting: number | null; odometer_km: number | null; battery_v: number | null;
  reasons: string[];
};

const HEALTHS = new Set(['ok', 'watch', 'fault', 'unknown']);
const KINDS = new Set(['stored', 'pending', 'permanent']);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export const shortVin = (vin: unknown) =>
  typeof vin === 'string' && /^[A-HJ-NPR-Z0-9]{17}$/i.test(vin) ? `${vin.slice(0, 5).toUpperCase()}…${vin.slice(-5).toUpperCase()}` : '';

// Aristauto's feed → what browsers may see (no full VIN, bounded sizes).
export function shapeFeed(raw: Row): { at: string; vehicles: Vehicle[] } {
  const vehicles = (Array.isArray(raw?.vehicles) ? raw.vehicles : []).map((v: Row): Vehicle => ({
    vin_short: shortVin(v.vin),
    unit: str(v.unit, 80),
    health: HEALTHS.has(v.health) ? v.health : 'unknown',
    last_scan_at: typeof v.last_scan_at === 'string' ? v.last_scan_at : null,
    source: typeof v.source === 'string' ? v.source.slice(0, 40) : null,
    fault_count: num(v.fault_count),
    faults: (Array.isArray(v.faults) ? v.faults : []).slice(0, 25).map((f: Row) => ({
      code: str(f?.code, 12), module: str(f?.module, 60), kind: KINDS.has(f?.kind) ? f.kind : 'stored',
    })),
    mil_on: v.mil_on === true,
    modules_reporting: num(v.modules_reporting),
    odometer_km: num(v.odometer_km),
    battery_v: num(v.battery_v),
    reasons: (Array.isArray(v.reasons) ? v.reasons : []).filter((r: unknown) => typeof r === 'string').slice(0, 10).map((r: string) => r.slice(0, 160)),
  })).filter((v: Vehicle) => v.vin_short);
  return { at: typeof raw?.generated_at === 'string' ? raw.generated_at : new Date().toISOString(), vehicles };
}

let cache: { time: number; body: { at: string; vehicles: Vehicle[] } } | null = null;
async function feed(key: string) {
  if (cache && Date.now() - cache.time < CACHE_MS) return cache.body;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(FEED_URL, {
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${ARISTAUTO_ANON}`, apikey: ARISTAUTO_ANON, 'x-feed-key': key },
    });
    if (!r.ok) throw new Error(`feed HTTP ${r.status}`);
    cache = { time: Date.now(), body: shapeFeed(await r.json()) };
    return cache.body;
  } finally {
    clearTimeout(timer);
  }
}

async function q(path: string): Promise<Row[]> {
  const r = await fetch(`${SUPA}/rest/v1/${path}`, { headers: H });
  return r.ok ? await r.json() : [];
}

// The signed-in member, with the company they are working in (platform
// staff may be viewing another company — same rule as current_org_id()).
async function member(req: Request) {
  const u = await fetch(`${SUPA}/auth/v1/user`, { headers: { apikey: SVC, Authorization: req.headers.get('Authorization') ?? '' } });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id) return null;
  const [p] = await q(`profiles?id=eq.${user.id}&select=org_id,acting_org_id,platform_role,role`);
  if (!p) return null;
  const staff = ['owner', 'staff'].includes(p.platform_role);
  const org = staff && p.acting_org_id ? p.acting_org_id : p.org_id;
  if (!org) return null;
  return { org: String(org), canPlace: p.role === 'admin' || staff };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const me = await member(req);
  if (!me) return json({ error: 'not_allowed' }, 401);
  // Not the company the vehicles are shared with (or no company pinned yet):
  // an empty list, and nothing to place.
  const sharedWith = (Deno.env.get('FLEET_FEED_ORG_ID') ?? '').trim().toLowerCase();
  if (!sharedWith || me.org.toLowerCase() !== sharedWith) {
    return json({ at: new Date().toISOString(), vehicles: [], can_place: false });
  }
  const key = Deno.env.get('FLEET_FEED_KEY') ?? '';
  if (key.length < 24) return json({ error: 'not_configured', can_place: me.canPlace }, 503);
  try {
    const body = await feed(key);
    return json({ at: body.at, vehicles: body.vehicles, can_place: me.canPlace });
  } catch (e) {
    return json({ error: 'feed_unavailable', message: String((e as Error)?.message ?? e).slice(0, 120), can_place: me.canPlace }, 502);
  }
});
