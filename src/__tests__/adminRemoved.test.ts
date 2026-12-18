/**
 * LOS has no admin panel (INTEGRATION_BRIEF §6.3a: all review and decisions
 * happen in the Lender CRM). These pin that down: the admin pages and APIs are
 * gone (Next.js answers 404 for a route that doesn't exist; checked live by the
 * local E2E), the old list endpoint answers 404, nothing public links to
 * /admin, and the login machinery (NextAuth, admin users) is removed.
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const exists = (p: string) => fs.existsSync(path.join(ROOT, p));

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('the LOS admin panel is gone', () => {
  it.each([
    'src/app/admin',
    'src/app/api/admin',
    'src/app/api/applications/[id]/route.ts',
    'src/app/api/seed',
    'src/app/api/auth/[...nextauth]',
    'src/components/ApplicationTable.tsx',
    'src/components/ui/Modal.tsx',
    'src/models/Admin.ts',
    'src/lib/authOptions.ts',
    'src/lib/apiAuth.ts',
    'src/lib/serverAuth.ts',
    'src/types/next-auth.d.ts',
    'scripts/seed-admin.ts',
  ])('%s does not exist', (p) => {
    expect(exists(p)).toBe(false);
  });

  it('the only routes under /api/auth are the Correm Suite staff sign-in (suite mode only; NextAuth stays gone)', () => {
    const files = walk(path.join(ROOT, 'src/app/api/auth')).map((f) => path.relative(ROOT, f).split(path.sep).join('/')).sort();
    expect(files).toEqual([
      'src/app/api/auth/logout/route.ts', 'src/app/api/auth/sso/callback/route.ts',
      'src/app/api/auth/sso/start/route.ts', 'src/app/api/auth/status/route.ts',
    ]);
  });

  it('GET /api/applications (the old admin list) answers 404', async () => {
    const { GET } = await import('../app/api/applications/route');
    const res = await GET();
    expect(res.status).toBe(404);
  });

  it('the applications route only accepts new applications: no PATCH or DELETE anywhere under it', async () => {
    const mod = await import('../app/api/applications/route');
    expect(Object.keys(mod).sort()).toEqual(['GET', 'POST']);
  });

  it('what stays: the apply wizard, thank-you page, POST applications, eligibility, OTP, the CRM push and its ops routes', () => {
    for (const p of [
      'src/app/apply/page.tsx', 'src/app/thank-you/page.tsx', 'src/app/api/applications/route.ts',
      'src/app/api/eligibility/route.ts', 'src/app/api/otp/email/send/route.ts', 'src/app/api/otp/email/verify/route.ts',
      'src/lib/crmClient.ts', 'src/lib/crmSync.ts', 'src/app/api/integrations/crm/retry/route.ts',
      'src/app/api/integrations/crm/status/route.ts', 'src/app/api/applications/[id]/crm-sync/route.ts',
    ]) expect(exists(p)).toBe(true);
  });

  it('no page or component links to /admin', () => {
    const offenders = walk(path.join(ROOT, 'src'))
      .filter((f) => !f.includes(`${path.sep}__tests__${path.sep}`))
      .filter((f) => /['"`]\/admin/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('NextAuth and the password hashing for admin users are no longer dependencies, and there is no seed script', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const d of ['next-auth', 'bcryptjs', '@types/bcryptjs']) expect(deps).not.toHaveProperty([d]);
    expect(pkg.scripts).not.toHaveProperty('seed');
  });

  it('.env.example has no NEXTAUTH_* settings', () => {
    expect(fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8')).not.toMatch(/NEXTAUTH_/);
  });
});
