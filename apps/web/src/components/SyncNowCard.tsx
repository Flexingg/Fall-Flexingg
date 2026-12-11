import { useState } from 'react';
import { describeSync, useSyncNow } from '../lib/freshness';
import { timeAgo } from '../lib/format';
import { Icon } from './Icon';
import { toast } from './ui';

/** "Sync now": read Health Connect / Apple Health again, with when it last ran. */
export function SyncNowCard({ lastSyncedAt }: { lastSyncedAt: string | null | undefined }) {
  const { busy, sync } = useSyncNow();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 12 }}>
        <div className="grow">
          <div style={{ fontWeight: 700 }}>Fresh data</div>
          <small className="muted">
            {busy ? 'Syncing…' : `Last synced ${timeAgo(lastSyncedAt ?? null)}`}
          </small>
        </div>
        <button
          className="btn sm"
          disabled={busy}
          onClick={async () => {
            const r = await sync(true);
            const msg = r ? describeSync(r) : 'Sync failed. Try again in a minute.';
            setNote(msg);
            toast(msg);
          }}
        >
          <Icon name="refresh" size={14} className={busy ? 'spin' : undefined} />
          {busy ? 'Syncing' : 'Sync now'}
        </button>
      </div>
      <small className="muted" style={{ lineHeight: 1.5 }}>
        {note ??
          'Reads the latest from your phone’s health data and updates your challenge scores. Pull down on any screen to do the same; Gauntlet also does it whenever you open the app.'}
      </small>
    </div>
  );
}
