import 'dotenv/config';

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: Number(process.env.PORT ?? 4000),
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  JWT_SECRET: process.env.JWT_SECRET ?? 'dev-only-secret-change-me',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN ?? '12h',
  REFRESH_TOKEN_TTL_DAYS: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  FLAG_CACHE_TTL: Number(process.env.FLAG_CACHE_TTL ?? 30),
  AUTO_ROLLBACK_ERROR_RATE: Number(process.env.AUTO_ROLLBACK_ERROR_RATE ?? 5),
  INTEGRATION_SECRET: process.env.INTEGRATION_SECRET ?? 'dev-integration-secret-change-me',
  // AI provider — heuristic engine always works; LLM explanation is optional.
  AI_PROVIDER: process.env.AI_PROVIDER ?? 'heuristic', // heuristic | openai | anthropic | custom
  AI_API_KEY: process.env.AI_API_KEY ?? '',
  AI_MODEL: process.env.AI_MODEL ?? 'gpt-4o-mini',
  AI_BASE_URL: process.env.AI_BASE_URL ?? '',
  // CI/CD webhook secret for verifying GitHub signatures (per-project override possible)
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? '',
  // Public base URL used in password-reset / verification emails (dev: logged)
  PUBLIC_URL: process.env.PUBLIC_URL ?? 'http://localhost:5173',
};

if (env.NODE_ENV === 'production' && env.JWT_SECRET === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production');
}
if (env.NODE_ENV === 'production' && env.INTEGRATION_SECRET === 'dev-integration-secret-change-me') {
  throw new Error('INTEGRATION_SECRET must be set in production');
}
