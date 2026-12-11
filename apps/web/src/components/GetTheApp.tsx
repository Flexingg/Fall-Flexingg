import { COR925_URLS } from '../lib/cor925/config';
import { isNative } from '../lib/platform';
import { Icon } from './Icon';

/**
 * On the web, after joining from an invite link: scores come from the phone, so point to the app.
 * Signing in there with the same account brings the challenge along.
 */
export function GetTheApp() {
  if (isNative) return null;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return (
    <div className="card stack" style={{ marginBottom: 14, gap: 8 }} aria-label="Get the app">
      <div className="row" style={{ gap: 10 }}>
        <Icon name="steps" size={22} />
        <b className="grow">Get the app to count your numbers</b>
      </div>
      <small className="muted" style={{ lineHeight: 1.45 }}>
        Gauntlet reads your steps, sleep and workouts from{' '}
        {iphone ? 'Apple Health' : 'Health Connect'} on your phone. Install it and sign in with the
        same account: this challenge will be waiting.
      </small>
      {iphone ? (
        <small className="muted">The iPhone app is coming soon.</small>
      ) : (
        <a className="btn" href={COR925_URLS.playStore} target="_blank" rel="noreferrer">
          Get it on Google Play
        </a>
      )}
    </div>
  );
}
