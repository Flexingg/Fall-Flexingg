import { describe, expect, it } from 'vitest';
import { COR925_URLS, randomCode } from './config';

describe('Cor925 config & invite codes', () => {
  it('generates 8-char unambiguous codes matching firestore.rules regex', () => {
    for (let i = 0; i < 20; i++) {
      const code = randomCode(8);
      expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
      expect(code).toMatch(/^[A-Za-z0-9]{8}$/);
    }
  });

  it('points privacy, account deletion, and invite links at cor925.com', () => {
    expect(COR925_URLS.privacy).toBe('https://cor925.com/privacy');
    expect(COR925_URLS.deleteAccount).toBe('https://cor925.com/delete-account');
    expect(COR925_URLS.invite('ABCD2345')).toBe('https://gauntlet.cor925.com/j/ABCD2345');
  });
});
