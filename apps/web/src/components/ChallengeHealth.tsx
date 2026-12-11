import { metricDef, type MetricKey } from '@gauntlet/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { typeLabels, typesForMetric } from '../lib/healthRecords';
import { isNative } from '../lib/platform';
import { invalidateSyncedData } from '../lib/syncedData';
import { Icon } from './Icon';

/**
 * In a challenge you've joined, on the phone: when Health Connect / Apple Health doesn't yet allow
 * the data its metric needs, ask for just that (Steps for a step challenge), then sync.
 */
export function ChallengeHealth({ metric }: { metric: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const needed = typesForMetric(metric);
  const allowed = useQuery({
    queryKey: ['health-allowed'],
    queryFn: async () => {
      const { healthAllowed } = await import('../lib/health');
      return healthAllowed();
    },
    enabled: isNative && needed.length > 0,
    staleTime: 30_000,
  });
  if (!isNative || !allowed.data) return null;
  const missing = needed.filter((t) => !allowed.data!.includes(t));
  if (missing.length === 0) return null;

  async function allow() {
    setBusy(true);
    try {
      const { requestHealthTypes } = await import('../lib/health');
      const now = await requestHealthTypes(missing);
      qc.setQueryData(['health-allowed'], now ?? allowed.data);
      if (now && missing.some((t) => now.includes(t))) {
        const { syncNow } = await import('../lib/session');
        await syncNow();
        await invalidateSyncedData(qc);
      }
    } finally {
      setBusy(false);
    }
  }

  const names = typeLabels(missing).join(' and ');
  return (
    <div className="card stack" style={{ marginBottom: 14, gap: 8 }} aria-label="Health access">
      <div className="row" style={{ gap: 10 }}>
        <Icon name={metricDef(metric as MetricKey).icon} size={22} />
        <b className="grow">Allow {names} so your score counts</b>
      </div>
      <small className="muted" style={{ lineHeight: 1.45 }}>
        Gauntlet reads it on your phone and shares only your daily total with this challenge.
      </small>
      <button type="button" className="btn" onClick={allow} disabled={busy}>
        {busy ? <span className="spinner" /> : `Allow ${names}`}
      </button>
    </div>
  );
}
