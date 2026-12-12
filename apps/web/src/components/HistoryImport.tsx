import { HISTORY_RANGES } from '@gauntlet/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import '../styles/history.css';
import { useAuth } from '../lib/auth';
import {
  healthAvailable,
  healthHistoryAccess,
  openHealthSettings,
  pendingHealthHistory,
  requestHealthHistoryAccess,
} from '../lib/health';
import { cancelPhoneImport, runPhoneImport, usePhoneImport, type PhoneStep } from '../lib/history';
import { stepLabel, stepPercent, type HistoryAccess } from '../lib/historyPlan';
import { HEALTH_APP, isNative } from '../lib/platform';
import { ErrorBox, toast } from './ui';
import { invalidateSyncedData } from '../lib/syncedData';

/**
 * Settings > Data sources > Import history. Pick how far back, press Import, watch it go. It reads
 * Health Connect on this phone, so the app needs to stay open.
 */
export function HistoryImport() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const phone = usePhoneImport();
  const [rangeKey, setRangeKey] = useState<(typeof HISTORY_RANGES)[number]['key']>('1y');
  const [error, setError] = useState<unknown>(null);
  const [hcReady, setHcReady] = useState(false);
  const [access, setAccess] = useState<HistoryAccess | null>(null);
  const [resumable, setResumable] = useState(false);
  const days = HISTORY_RANGES.find((r) => r.key === rangeKey)!.days;
  const busy = phone.running;
  const useHc = isNative && hcReady && !!user?.settings.healthConnectSync;

  useEffect(() => {
    if (!isNative) return;
    void healthAvailable().then((h) => setHcReady(h.available));
    void healthHistoryAccess().then(setAccess);
    void pendingHealthHistory().then((p) => setResumable(!!p));
  }, [phone.running]);

  async function start() {
    setError(null);
    try {
      const finished = await runPhoneImport({ days, healthConnect: useHc });
      await invalidateSyncedData(qc);
      if (finished) toast('History imported');
    } catch (err) {
      setError(err);
    }
  }

  async function allowPastData() {
    setAccess(await requestHealthHistoryAccess());
  }

  const rows = phone.steps;
  const canStart = !busy && useHc;

  return (
    <div className="card stack hi" id="history-import" style={{ gap: 12 }}>
      <div>
        <div style={{ fontWeight: 700 }}>Import history</div>
        <small className="muted hi-lead">
          Imports your older data so Trends, records and badges include it. Big imports can take a
          while.
        </small>
      </div>

      <div className="seg" role="group" aria-label="How far back">
        {HISTORY_RANGES.map((r) => (
          <button
            key={r.key}
            aria-pressed={rangeKey === r.key}
            disabled={busy}
            onClick={() => setRangeKey(r.key)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {isNative && hcReady && access === 'not_granted' && !busy && (
        <div className="hi-hint" role="note">
          <span>
            Health Connect only lets Gauntlet read the last 30 days until you allow past data.
          </span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={allowPastData}>
              Allow past data
            </button>
            <button className="btn sm secondary" onClick={() => openHealthSettings()}>
              Open Health Connect
            </button>
          </div>
        </div>
      )}
      {isNative && hcReady && access === 'unsupported' && !busy && (
        <div className="hi-hint" role="note">
          This version of Health Connect only keeps 30 days for apps, so older phone data can’t be
          imported.
        </div>
      )}
      {isNative && !user?.settings.healthConnectSync && !busy && (
        <small className="muted">
          Turn on {HEALTH_APP} above to include this phone’s history.
        </small>
      )}

      {rows.length > 0 && (
        <div className="hi-rows">
          {rows.map((s) => (
            <StepRow key={s.source} step={s} />
          ))}
        </div>
      )}

      {busy ? (
        <button className="btn secondary" onClick={cancelPhoneImport}>
          Cancel import
        </button>
      ) : (
        <button className="btn" disabled={!canStart} onClick={start}>
          {resumable && useHc ? 'Continue import' : 'Import history'}
        </button>
      )}
      {!isNative && (
        <small className="muted">Open Gauntlet on your phone to import its history.</small>
      )}

      {!busy && phone.cancelled && (
        <small className="muted">Stopped. What was imported is kept.</small>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function StepRow({ step }: { step: PhoneStep }) {
  const pct = stepPercent(step);
  return (
    <div className={`hi-row ${step.state}`}>
      <div className="row" style={{ gap: 8 }}>
        <span className="grow hi-name">{step.label}</span>
        <span className="hi-state">{stepLabel(step)}</span>
      </div>
      <div
        className="hi-bar"
        role="progressbar"
        aria-label={step.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      {step.error && <small className="hi-err">{step.error}</small>}
      {!step.error && step.note && <small className="muted">{step.note}</small>}
    </div>
  );
}
