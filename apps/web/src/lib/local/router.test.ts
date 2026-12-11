import { describe, expect, it } from 'vitest';
import { dispatch, route } from './router';

describe('in-app router', () => {
  route('GET /test/items/:id', ({ params, query }) => ({ id: params.id, q: query.get('q') }));
  route('POST /test/items', ({ body }) => {
    (body as { n: number }).n += 1;
    return body;
  });
  route('DELETE /test/items/:id', () => undefined);

  it('passes path parameters and the query string', async () => {
    expect(await dispatch('GET', '/test/items/a%20b?q=x', undefined)).toEqual({
      id: 'a b',
      q: 'x',
    });
  });

  it('matches the method too', async () => {
    await expect(dispatch('PUT', '/test/items/1', {})).rejects.toMatchObject({ status: 404 });
  });

  it('gives a handler its own copy of the body', async () => {
    const body = { n: 1 };
    expect(await dispatch('POST', '/test/items', body)).toEqual({ n: 2 });
    expect(body.n).toBe(1);
  });

  it('answers ok for a handler with nothing to say', async () => {
    expect(await dispatch('DELETE', '/test/items/1', undefined)).toEqual({ ok: true });
  });

  it('refuses unknown paths', async () => {
    await expect(dispatch('GET', '/nope', undefined)).rejects.toMatchObject({
      status: 404,
      code: 'not_available',
    });
  });
});
