import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.upsert({
    where: { id: 'seed-org' },
    update: {},
    create: { id: 'seed-org', name: 'Demo Organization' },
  });

  const passwordHash = await bcrypt.hash('password123', 10);
  const mkUser = (email: string, name: string, role: any) =>
    prisma.user.upsert({
      where: { email },
      update: { role },
      create: { email, name, passwordHash, role, orgId: org.id },
    });

  const admin = await mkUser('admin@featurepulse.dev', 'Demo Admin', 'SUPER_ADMIN');
  // Platform admin demo — org-level ADMIN role + platform admin capability
  await prisma.user.upsert({
    where: { email: 'platform@featurepulse.dev' },
    update: { adminRole: 'PLATFORM_ADMIN' },
    create: { email: 'platform@featurepulse.dev', name: 'Demo Platform Admin', passwordHash, role: 'ADMIN', adminRole: 'PLATFORM_ADMIN', orgId: org.id },
  });
  await mkUser('dev@featurepulse.dev', 'Demo Developer', 'DEVELOPER');
  await mkUser('devops@featurepulse.dev', 'Demo DevOps', 'DEVOPS_ENGINEER');
  await mkUser('release@featurepulse.dev', 'Demo Release Manager', 'RELEASE_MANAGER');
  await mkUser('viewer@featurepulse.dev', 'Demo Viewer', 'VIEWER');

  const project = await prisma.project.upsert({
    where: { orgId_name: { orgId: org.id, name: 'web-app' } },
    update: {},
    create: { orgId: org.id, name: 'web-app', description: 'Main web application' },
  });

  const flag = await prisma.featureFlag.upsert({
    where: { projectId_key: { projectId: project.id, key: 'new-checkout' } },
    update: {},
    create: {
      projectId: project.id,
      key: 'new-checkout',
      name: 'New Checkout Flow',
      description: 'Redesigned checkout with one-page form',
      ownerId: admin.id,
      environments: {
        create: [
          { environment: 'DEVELOPMENT', enabled: true, rolloutPercentage: 100 },
          { environment: 'TESTING', enabled: true, rolloutPercentage: 100 },
          { environment: 'STAGING', enabled: true, rolloutPercentage: 50 },
          { environment: 'PRODUCTION', enabled: true, rolloutPercentage: 10 },
        ],
      },
      targetingRules: {
        create: [
          { environment: 'PRODUCTION', priority: 0, attribute: 'plan', operator: 'eq', value: 'enterprise' },
          { environment: 'PRODUCTION', priority: 1, attribute: 'country', operator: 'in', value: ['US', 'CA'] },
        ],
      },
    },
  });

  // Second flag: typed JSON flag with variants (shows off v2 features)
  await prisma.featureFlag.upsert({
    where: { projectId_key: { projectId: project.id, key: 'dashboard-theme' } },
    update: {},
    create: {
      projectId: project.id,
      key: 'dashboard-theme',
      name: 'Dashboard Theme',
      description: 'Multivariate theme rollout',
      type: 'JSON',
      defaultValue: { theme: 'dark', density: 'comfortable' },
      ownerId: admin.id,
      variants: {
        create: [
          { key: 'control', name: 'Control (dark)', weight: 50, payload: { theme: 'dark' } },
          { key: 'treatment', name: 'Treatment (light)', weight: 50, payload: { theme: 'light' } },
        ],
      },
      environments: {
        create: [
          { environment: 'DEVELOPMENT', enabled: true, rolloutPercentage: 100 },
          { environment: 'PRODUCTION', enabled: true, rolloutPercentage: 25 },
        ],
      },
    },
  });

  // Demo experiment
  const exp = await prisma.experiment.upsert({
    where: { id: 'seed-experiment' },
    update: {},
    create: {
      id: 'seed-experiment',
      projectId: project.id,
      name: 'Checkout CTA color test',
      hypothesis: 'Green CTA converts better than blue',
      status: 'RUNNING',
      goalMetric: 'conversion',
      createdById: admin.id,
      variants: {
        create: [
          { key: 'control', name: 'Blue CTA', weight: 50 },
          { key: 'treatment', name: 'Green CTA', weight: 50 },
        ],
      },
    },
  });

  // Demo pipeline runs
  for (const [i, status] of (['SUCCESS', 'FAILURE', 'SUCCESS', 'RUNNING'] as const).entries()) {
    await prisma.pipelineRun.upsert({
      where: { id: `seed-run-${i}` },
      update: {},
      create: {
        id: `seed-run-${i}`,
        projectId: project.id,
        provider: 'github',
        externalId: `gh-${1000 + i}`,
        commitSha: 'a1b2c3d4e5f6',
        branch: i % 2 ? 'main' : 'feature/canary',
        status,
        stage: 'deploy',
        actor: 'octocat',
        createdAt: new Date(Date.now() - i * 3600_000),
      },
    });
  }
  void exp;

  // Demo API key (raw key printed once)
  const { createHash, randomBytes } = await import('crypto');
  const raw = `fp_${randomBytes(24).toString('hex')}`;
  await prisma.apiKey.upsert({
    where: { id: 'seed-apikey' },
    update: {
      prefix: raw.slice(0, 11),
      keyHash: createHash('sha256').update(raw).digest('hex'),
      revokedAt: null,
    },
    create: {
      id: 'seed-apikey',
      projectId: project.id,
      name: 'demo-sdk-key',
      prefix: raw.slice(0, 11),
      keyHash: createHash('sha256').update(raw).digest('hex'),
      scopes: ['eval:read'],
    },
  });

  console.log('Seed complete.');
  console.log('  Admin (super):   admin@featurepulse.dev / password123');
  console.log('  Platform admin:  platform@featurepulse.dev / password123 (PLATFORM_ADMIN)');
  console.log('  Developer:       dev@featurepulse.dev / password123');
  console.log('  DevOps:          devops@featurepulse.dev / password123');
  console.log('  Release mgr:     release@featurepulse.dev / password123');
  console.log('  Viewer:          viewer@featurepulse.dev / password123');
  console.log(`  Demo API key:    ${raw}`);
  console.log(`  Flag keys:       ${flag.key}, dashboard-theme (project: ${project.name})`);
}

main().finally(() => prisma.$disconnect());
