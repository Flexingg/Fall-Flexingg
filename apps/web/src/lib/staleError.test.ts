import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { errorHasData } from './staleError';

describe('errorHasData', () => {
  it('is true when the failing query still has its last data', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['a'], { n: 1 });
    const err = new Error('offline');
    qc.getQueryCache()
      .find({ queryKey: ['a'] })!
      .setState({ error: err, status: 'error' });
    expect(errorHasData(qc.getQueryCache(), err)).toBe(true);
  });
  it('is false when there is nothing to show', async () => {
    const qc = new QueryClient();
    await qc
      .fetchQuery({ queryKey: ['b'], queryFn: () => Promise.reject(new Error('x')), retry: false })
      .catch(() => undefined);
    const err = qc.getQueryCache().find({ queryKey: ['b'] })!.state.error;
    expect(errorHasData(qc.getQueryCache(), err)).toBe(false);
  });
  it("is false for an error that is not a query's", () => {
    const qc = new QueryClient();
    qc.setQueryData(['a'], 1);
    expect(errorHasData(qc.getQueryCache(), new Error('button failed'))).toBe(false);
    expect(errorHasData(qc.getQueryCache(), null)).toBe(false);
  });
});
