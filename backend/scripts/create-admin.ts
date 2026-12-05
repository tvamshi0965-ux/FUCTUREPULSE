import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

// Usage: ADMIN_EMAIL=you@x.com ADMIN_PASSWORD=secret npx tsx scripts/create-admin.ts
const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) env vars');
  }
  const org = await prisma.organization.findFirst();
  if (!org) throw new Error('No organization — run seed first');
  const hash = await bcrypt.hash(password, 10);
  const u = await prisma.user.upsert({
    where: { email },
    update: { passwordHash: hash, role: 'SUPER_ADMIN', status: 'ACTIVE' },
    create: { email, name: email.split('@')[0], passwordHash: hash, role: 'SUPER_ADMIN', orgId: org.id },
  });
  console.log('Admin ready:', u.email, '| role:', u.role);
}

main().finally(() => prisma.$disconnect());
