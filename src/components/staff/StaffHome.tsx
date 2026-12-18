'use client';

import { useEffect, useState } from 'react';

interface OrgView { name: string; slug: string; publicLink: boolean; losOn: boolean; link: string; hasLogo: boolean }

const call = (method: string, body?: unknown) =>
  fetch('/api/suite/org', {
    method,
    headers: { 'x-app-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

/** The signed-in staff member's view of their org's LOS (suite mode). */
export default function StaffHome({ name, orgName, isAdmin, suiteUrl }: { name: string; orgName: string; isAdmin: boolean; suiteUrl: string }) {
  const [org, setOrg] = useState<OrgView | null>(null);
  const [slug, setSlug] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    call('GET').then(async (r) => {
      const d = await r.json().catch(() => null);
      if (!live) return;
      if (r.ok && d?.org) { setOrg(d.org); setSlug(d.org.slug); } else setMessage(d?.error || 'Could not load the settings.');
    });
    return () => { live = false; };
  }, []);

  const save = async (patch: Partial<{ slug: string; publicLink: boolean }>) => {
    setBusy(true); setMessage('');
    const r = await call('PUT', patch);
    const d = await r.json().catch(() => null);
    setBusy(false);
    if (r.ok && d?.org) { setOrg(d.org); setSlug(d.org.slug); setMessage('Saved.'); } else setMessage(d?.error || 'Could not save.');
  };

  const logout = async () => {
    const r = await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-app-request': '1' } });
    const d = await r.json().catch(() => null);
    window.location.href = d?.suite || suiteUrl;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{orgName}</h1>
          <p className="text-sm opacity-75">Signed in as {name || 'staff'}{isAdmin ? ' (organisation admin)' : ''}</p>
        </div>
        <button type="button" className="rounded-md border px-3 py-1.5 text-sm" onClick={logout}>Sign out</button>
      </div>
      {org && (
        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="font-semibold">Public application link</h2>
          <p className="break-all"><a className="underline" href={org.link} target="_blank" rel="noreferrer">{org.link}</a></p>
          <p className="text-sm">Status: {org.publicLink && org.losOn ? 'open for applications' : 'off (borrowers see “This link is not active right now”)'}</p>
          {isAdmin && (
            <div className="space-y-3 border-t pt-3">
              <button type="button" disabled={busy || !org.losOn} className="rounded-md bg-[var(--cu-blue,#223265)] px-3 py-1.5 text-sm text-white disabled:opacity-50"
                onClick={() => save({ publicLink: !org.publicLink })}>
                {org.publicLink ? 'Turn the link off' : 'Turn the link on'}
              </button>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save({ slug }); }}>
                <label className="text-sm">Link name
                  <input className="ml-2 rounded-md border px-2 py-1" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} maxLength={40} />
                </label>
                <button type="submit" disabled={busy || slug === org.slug} className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50">Save link name</button>
              </form>
              <p className="text-xs opacity-75">Changing the link name breaks the old link: share the new one.</p>
            </div>
          )}
        </section>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
