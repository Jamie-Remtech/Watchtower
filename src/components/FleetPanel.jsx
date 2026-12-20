import { useState } from 'react';
import { Car, X, MapPin, Crosshair, Trash2, Check, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { HEALTH_COLOR } from '../hooks/useFleet';

// ============================================
// VEHICLES — live health shared by Aristauto, placed on the tactical map.
// FleetList: the list (opens under the map toolbar).
// FleetCard: one vehicle's detail card (floats over the map).
// ============================================

const HEALTH_ORDER = { fault: 0, watch: 1, unknown: 2, ok: 3 };

export const HealthDot = ({ health, size = 10 }) => (
  <span className="rounded-full inline-block flex-shrink-0" style={{ width: size, height: size, background: HEALTH_COLOR[health] ?? HEALTH_COLOR.unknown }} />
);

const errorText = (t, error) =>
  error === 'not_configured' ? t('fleet.err.notConfigured')
    : error === 'no_table' ? t('fleet.err.noTable')
    : error === 'not_allowed' ? t('fleet.err.notAllowed')
    : error ? t('fleet.err.unavailable') : null;

export const FleetList = ({ fleet, selectedVin, onSelect, onClose }) => {
  const { t } = useI18n();
  const list = [...fleet.vehicles].sort((a, b) =>
    (HEALTH_ORDER[a.health] ?? 9) - (HEALTH_ORDER[b.health] ?? 9) || a.unit.localeCompare(b.unit));
  const err = errorText(t, fleet.error);
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex-shrink-0 space-y-2">
      <div className="flex items-center gap-2">
        <Car className="w-4 h-4 text-emerald-400" />
        <p className="text-xs font-semibold text-white">{t('fleet.title')}</p>
        <span className="text-[10px] text-slate-500">{t('fleet.liveFrom')}</span>
        <button onClick={fleet.refresh} className="ml-auto p-1 text-slate-400 hover:text-white" title={t('fleet.refresh')}>
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button onClick={onClose} className="p-1 text-slate-400 hover:text-white"><X className="w-3.5 h-3.5" /></button>
      </div>
      {err && <p className="text-[11px] text-amber-300">{err}</p>}
      {list.length === 0 && !err && (
        <p className="text-[11px] text-slate-400">{fleet.canPlace ? t('fleet.noneShared') : t('fleet.nonePlaced')}</p>
      )}
      <div className="space-y-1">
        {list.map(v => (
          <button key={v.vin_short} onClick={() => onSelect(v.vin_short)}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left text-xs ${
              selectedVin === v.vin_short ? 'bg-emerald-500/15 border-emerald-500/40' : 'bg-slate-800/50 border-slate-700 hover:bg-slate-800'}`}>
            <HealthDot health={v.health} />
            <span className="font-semibold text-white truncate">{v.unit}</span>
            <span className="text-slate-500 font-mono text-[10px]">{v.vin_short}</span>
            <span className="ml-auto text-[10px] whitespace-nowrap" style={{ color: HEALTH_COLOR[v.health] }}>{t(`fleet.health.${v.health}`)}</span>
            <span className="text-[10px] text-slate-500 whitespace-nowrap max-w-[30%] truncate">
              {v.place ? (v.place.place_label || t('fleet.onMap')) : t('fleet.notPlaced')}
            </span>
          </button>
        ))}
      </div>
      <p className="text-[10px] text-slate-500">{fleet.canPlace ? t('fleet.helpAdmin') : t('fleet.help')}</p>
    </div>
  );
};

const Row = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5 border-b border-slate-800 last:border-0">
    <span className="text-[11px] text-slate-400">{label}</span>
    <span className="text-[11px] text-white text-right">{children}</span>
  </div>
);

export const FleetCard = ({ vehicle: v, fleet, agoText, placing, onPlace, onPlaceHere, onFocus, onClose }) => {
  const { t } = useI18n();
  const [unit, setUnit] = useState(v.place?.unit || v.unit);
  const [label, setLabel] = useState(v.place?.place_label ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const run = async (fn) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr(/does not exist|schema cache/i.test(e.message ?? '') ? t('fleet.err.noTable') : (e.message ?? t('fleet.err.saveFailed'))); }
    setBusy(false);
  };
  const scan = v.last_scan_at ? new Date(v.last_scan_at) : null;
  const dirty = v.place && (unit.trim() !== (v.place.unit || v.unit) || label.trim() !== (v.place.place_label ?? ''));

  return (
    <div className="absolute top-2 right-2 w-[min(94%,320px)] max-h-[calc(100%-1rem)] overflow-y-auto bg-slate-900/95 border border-slate-700 rounded-xl p-3 space-y-2 shadow-xl z-10">
      <div className="flex items-start gap-2">
        <span className="text-lg leading-none">🚗</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white truncate">{v.unit}</p>
          <p className="text-[10px] text-slate-400 font-mono">{v.vin_short}</p>
        </div>
        <button onClick={onClose} className="p-1 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
      </div>

      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border"
        style={{ borderColor: `${HEALTH_COLOR[v.health]}80`, background: `${HEALTH_COLOR[v.health]}1f` }}>
        <HealthDot health={v.health} size={12} />
        <span className="text-xs font-bold" style={{ color: HEALTH_COLOR[v.health] }}>{t(`fleet.health.${v.health}`)}</span>
        <span className="text-[10px] text-slate-300">{t(`fleet.healthHelp.${v.health}`)}</span>
      </div>

      <div>
        <Row label={t('fleet.faults')}>
          {v.faults.length === 0 ? t('fleet.noFaults') : (
            <span className="space-y-0.5 block">
              {v.faults.map((f, i) => (
                <span key={`${f.code}-${i}`} className="block">
                  <b className="font-mono">{f.code}</b>{f.module ? ` · ${f.module}` : ''} <span className="text-slate-400">({t(`fleet.kind.${f.kind}`)})</span>
                </span>
              ))}
            </span>
          )}
        </Row>
        <Row label={t('fleet.mil')}>
          <span className={v.mil_on ? 'text-amber-300 font-semibold' : ''}>{v.mil_on ? t('fleet.milOn') : t('fleet.milOff')}</span>
        </Row>
        <Row label={t('fleet.computers')}>{v.modules_reporting ?? '—'}</Row>
        <Row label={t('fleet.odometer')}>{v.odometer_km != null ? `${Math.round(v.odometer_km).toLocaleString()} km` : '—'}</Row>
        <Row label={t('fleet.battery')}>{v.battery_v != null ? `${v.battery_v.toFixed(2)} V` : '—'}</Row>
        <Row label={t('fleet.lastScan')}>
          {scan ? `${scan.toLocaleDateString([], { dateStyle: 'medium' })} · ${agoText(v.last_scan_at)}` : '—'}
        </Row>
        {v.reasons?.length > 0 && <Row label={t('fleet.why')}>{v.reasons.join(' · ')}</Row>}
        <Row label={t('fleet.place')}>{v.place ? (v.place.place_label || t('fleet.onMap')) : t('fleet.notPlaced')}</Row>
      </div>

      <p className="text-[10px] text-emerald-300 flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full inline-block" />
        {t('fleet.liveFrom')}{fleet.loadedAt ? ` · ${t('fleet.checked', { time: new Date(fleet.loadedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}` : ''}
      </p>

      {v.place && (
        <button onClick={onFocus} className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200 hover:bg-slate-700">
          <MapPin className="w-3.5 h-3.5" />{t('fleet.showOnMap')}
        </button>
      )}

      {fleet.canPlace && (
        <div className="space-y-1.5 pt-1 border-t border-slate-800">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">{t('fleet.adminTitle')}</p>
          {v.place && (
            <>
              <label className="block text-[10px] text-slate-400">{t('fleet.unitName')}
                <input value={unit} onChange={e => setUnit(e.target.value)} maxLength={80}
                  className="block w-full mt-0.5 px-2 py-1 bg-slate-800 border border-slate-700 rounded text-xs text-white" />
              </label>
              <label className="block text-[10px] text-slate-400">{t('fleet.placeLabel')}
                <input value={label} onChange={e => setLabel(e.target.value)} maxLength={120} placeholder={t('fleet.placeLabelPh')}
                  className="block w-full mt-0.5 px-2 py-1 bg-slate-800 border border-slate-700 rounded text-xs text-white placeholder-slate-500" />
              </label>
              {dirty && (
                <button disabled={busy} onClick={() => run(() => fleet.updateVehicle(v.vin_short, { unit: unit.trim(), place_label: label.trim() }))}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-xs font-semibold text-white disabled:opacity-50">
                  <Check className="w-3.5 h-3.5" />{t('fleet.save')}
                </button>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button disabled={busy} onClick={onPlace}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs ${placing ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'} disabled:opacity-50`}>
              <MapPin className="w-3.5 h-3.5" />{placing ? t('fleet.placingNow') : v.place ? t('fleet.move') : t('fleet.placeOnMap')}
            </button>
            <button disabled={busy} onClick={() => run(onPlaceHere)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-slate-800 border-slate-700 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50">
              <Crosshair className="w-3.5 h-3.5" />{t('fleet.placeCenter')}
            </button>
            {v.place && (confirmRemove ? (
              <button disabled={busy} onClick={() => run(() => fleet.removeVehicle(v.vin_short))}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-500/50 text-xs font-bold text-red-300">
                <Trash2 className="w-3.5 h-3.5" />{t('fleet.removeSure')}
              </button>
            ) : (
              <button onClick={() => { setConfirmRemove(true); setTimeout(() => setConfirmRemove(false), 2500); }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-slate-800 border-slate-700 text-xs text-slate-400 hover:text-red-300">
                <Trash2 className="w-3.5 h-3.5" />{t('fleet.remove')}
              </button>
            ))}
          </div>
          {placing && <p className="text-[10px] text-emerald-300">{t('fleet.placeHint')}</p>}
        </div>
      )}
      {err && <p className="text-[10px] text-red-400">{err}</p>}
    </div>
  );
};
