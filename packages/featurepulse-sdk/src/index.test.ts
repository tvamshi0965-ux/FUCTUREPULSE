import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FeaturePulseClient } from './index';

const okResponse = (body: any) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('FeaturePulseClient', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('evaluates a flag and caches the result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ key: 'f1', enabled: true, reason: 'ROLLOUT', value: true, variant: null, rolloutPercentage: 50 }));
    vi.stubGlobal('fetch', fetchMock);
    const fp = new FeaturePulseClient({ apiKey: 'k', baseUrl: 'http://x' });
    const r1 = await fp.evaluate('f1', { userId: 'u1' });
    const r2 = await fp.evaluate('f1', { userId: 'u1' });
    expect(r1.enabled).toBe(true);
    expect(r2).toEqual(r1);
    expect(fetchMock).toHaveBeenCalledTimes(1); // second call served from cache
  });

  it('isEnabled returns fallback on outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const fp = new FeaturePulseClient({ apiKey: 'k', baseUrl: 'http://x' });
    expect(await fp.isEnabled('missing', {}, true)).toBe(true);
    expect(await fp.isEnabled('missing', {}, false)).toBe(false);
  });

  it('uses configured fallback value for typed flags', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const fp = new FeaturePulseClient({ apiKey: 'k', baseUrl: 'http://x', fallback: { theme: 'dark' } });
    const v = await fp.getValue('theme', {}, 'light');
    expect(v).toBe('dark');
  });

  it('invalidate clears cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ key: 'f', enabled: false, reason: 'DISABLED', value: false, variant: null, rolloutPercentage: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    const fp = new FeaturePulseClient({ apiKey: 'k', baseUrl: 'http://x' });
    await fp.evaluate('f', { userId: 'u' });
    fp.invalidate();
    await fp.evaluate('f', { userId: 'u' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
