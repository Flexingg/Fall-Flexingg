import { COR925_URLS } from '../lib/cor925/config';

/** Privacy policy and account-deletion pages, on cor925.com. */
export function LegalLinks() {
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  return (
    <p className="muted center" style={{ fontSize: 12, marginTop: 18 }}>
      {link(COR925_URLS.privacy, 'Privacy')} · {link(COR925_URLS.deleteAccount, 'Delete account')}
    </p>
  );
}
