# @featurepulse/sdk

Zero-dependency Node.js client for FeaturePulse flag evaluation.

## Install

```bash
npm install @featurepulse/sdk
# or use the local package: npm install ../packages/featurepulse-sdk
```

## Usage

```ts
import { FeaturePulseClient } from '@featurepulse/sdk';

const fp = new FeaturePulseClient({
  apiKey: process.env.FEATUREPULSE_API_KEY!,
  environment: 'PRODUCTION',
  baseUrl: 'https://api.yourdomain.com', // optional
  cacheTtlMs: 30_000,
  fallback: { 'new-checkout': false },   // used when API is down
});

// Boolean check
if (await fp.isEnabled('new-checkout', { userId: 'u_123', attributes: { country: 'US', plan: 'pro' } })) {
  renderNewCheckout();
}

// Typed value (STRING/NUMBER/JSON flags + multivariate variants)
const theme = await fp.getValue('dashboard-theme', { userId: 'u_123' }, 'default');

// Bootstrap all flags once at startup
const flags = await fp.bootstrap({ userId: 'u_123' });

// After a flag:changed socket event:
fp.invalidate();
```

## Behavior

- Fresh cache hits never hit the network.
- On API failure: stale cache → configured fallback → safe `false`.
- Server-side sticky bucketing guarantees a user keeps the same variant.

## React usage

Wrap `isEnabled`/`getValue` in a hook or context provider; call `fp.invalidate()`
when the dashboard emits `flag:changed` over Socket.IO.
