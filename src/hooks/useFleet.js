import { useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getOrgId } from '../lib/org';
import { logEvent } from '../lib/eventLog';

// Vehicles shared by Aristauto, with their live health (fleet-health edge
// function, refreshed every minute while the map is open) and where this
// company placed them on the map (fleet_vehicles, migration 0043).
// Only short VINs (3FMTK…17681) ever reach the browser.
const REFRESH_MS = 60 * 1000;

export const HEALTH_COLOR = { ok: '#22c55e', watch: '#f97316', fault: '#ef4444', unknown: '#94a3b8' };

export const useFleet = ({ enabled = true } = {}) => {
  const live = isSupabaseConfigured && enabled;
  const [feed, setFeed] = useState(null);       // { at, vehicles, can_place }
  const [places, setPlaces] = useState([]);     // fleet_vehicles rows of my company
  const [error, setError] = useState(null);     // 'not_configured' | 'feed_unavailable' | 'no_table' | message
  const [loadedAt, setLoadedAt] = useState(null);

  const loadPlaces = useCallback(async () => {
    const org = await getOrgId();
    if (!org) return;
    const { data, error: err } = await supabase.from('fleet_vehicles').select('*').eq('org_id', org);
    if (err) { if (/does not exist|schema cache/i.test(err.message ?? '')) setError('no_table'); return; }
    setPlaces(data ?? []);
  }, []);

  const loadFeed = useCallback(async () => {
    const { data, error: err } = await supabase.functions.invoke('fleet-health', { body: {} });
    if (err) {
      // the function answers with { error } and a non-2xx status; read it when we can
      let code = 'feed_unavailable';
      let canPlace;
      try { const b = await err.context?.json?.(); code = b?.error ?? code; canPlace = b?.can_place; } catch { /* not JSON */ }
      setError(code);
      if (canPlace !== undefined) setFeed(f => ({ at: f?.at ?? null, vehicles: f?.vehicles ?? [], can_place: canPlace }));
      return;
    }
    setFeed(data);
    setError(null);
    setLoadedAt(new Date().toISOString());
  }, []);

  const refresh = useCallback(() => Promise.all([loadFeed(), loadPlaces()]), [loadFeed, loadPlaces]);

  useEffect(() => {
    if (!live) return;
    refresh();
    const id = setInterval(() => { if (document.visibilityState !== 'hidden') refresh(); }, REFRESH_MS);
    const channel = supabase
      .channel(`fleet-vehicles-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fleet_vehicles' }, loadPlaces)
      .subscribe();
    return () => { clearInterval(id); supabase.removeChannel(channel); };
  }, [live, refresh, loadPlaces]);

  // Place or move a vehicle (company admins; RLS enforces it).
  const placeVehicle = useCallback(async (vinShort, { lat, lng, unit, place_label }) => {
    const { data: { user } } = await supabase.auth.getUser();
    const org = await getOrgId();
    const prev = places.find(p => p.vin_short === vinShort);
    const row = {
      org_id: org, vin_short: vinShort,
      unit: (unit ?? prev?.unit ?? '').slice(0, 80),
      place_label: (place_label ?? prev?.place_label ?? '').slice(0, 120),
      lat, lng, updated_by: user?.id ?? null, updated_at: new Date().toISOString(),
    };
    const { error: err } = await supabase.from('fleet_vehicles').upsert(row, { onConflict: 'org_id,vin_short' });
    if (err) throw err;
    await logEvent(prev ? 'fleet.moved' : 'fleet.placed', { vin_short: vinShort, lat, lng });
    await loadPlaces();
  }, [places, loadPlaces]);

  const updateVehicle = useCallback(async (vinShort, patch) => {
    const org = await getOrgId();
    const { error: err } = await supabase.from('fleet_vehicles').update({ ...patch, updated_at: new Date().toISOString() })
      .eq('org_id', org).eq('vin_short', vinShort);
    if (err) throw err;
    await loadPlaces();
  }, [loadPlaces]);

  const removeVehicle = useCallback(async (vinShort) => {
    const org = await getOrgId();
    const { error: err } = await supabase.from('fleet_vehicles').delete().eq('org_id', org).eq('vin_short', vinShort);
    if (err) throw err;
    await logEvent('fleet.removed', { vin_short: vinShort });
    await loadPlaces();
  }, [loadPlaces]);

  // One list: every vehicle the feed shares with me, with its place if any.
  const byVin = Object.fromEntries(places.map(p => [p.vin_short, p]));
  const vehicles = (feed?.vehicles ?? []).map(v => {
    const p = byVin[v.vin_short];
    return { ...v, unit: p?.unit || v.unit || v.vin_short, place: p ?? null };
  });

  return {
    vehicles,
    at: feed?.at ?? null,
    loadedAt,
    canPlace: Boolean(feed?.can_place),
    error,
    refresh,
    placeVehicle,
    updateVehicle,
    removeVehicle,
  };
};
