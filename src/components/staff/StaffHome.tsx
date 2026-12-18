'use client';

import { useEffect, useState } from 'react';

interface OrgView { name: string; slug: string; publicLink: boolean; losOn: boolean; link: string; hasLogo: boolean; logoPreview: string | null }

const MAX_LOGO_BYTES = 200 * 1024;

const api = (path: string, method: string, body?: BodyInit, type?: string) =>
  fetch(path, { method, headers: { 'x-app-request': '1', ...(type ? { 'content-type': type } : {}) }, body });

/** The signed-in staff member's view of their org's LOS (suite mode): public link, and for admins link + logo settings. */
export default function StaffHome({ isAdmin }: { isAdmin: boolean }) {
  const [org, setOrg] = useState<OrgView | null>(null);
  const [slug, setSlug] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const fetchOrg = () => fetch('/api/suite/org').then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => null) }));
  const show = ({ ok, d }: { ok: boolean; d: { org?: OrgView; error?: string } | null }) => {
    if (ok && d?.org) { setOrg(d.org); setSlug(d.org.slug); } else setMessage(d?.error || 'Could not load the settings.');
  };
  const load = async () => show(await fetchOrg());
  useEffect(() => {
    let live = true;
    fetchOrg().then((x) => { if (live) show(x); });
    return () => { live = false; };
  }, []);

  const run = async (req: Promise<Response>, done: string) => {
    setBusy(true); setMessage('');
    const r = await req.catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (r?.ok) { setMessage(done); if (d?.org) { setOrg(d.org); setSlug(d.org.slug); } else await load(); }
    else setMessage(d?.error || 'Could not save.');
  };
  const save = (patch: Partial<{ slug: string; publicLink: boolean }>) =>
    run(api('/api/suite/org', 'PUT', JSON.stringify(patch), 'application/json'), 'Saved.');
  const upload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) { setMessage('The logo must be at most 200 KB.'); return; }
    void run(api('/api/suite/org/logo', 'PUT', file, 'application/octet-stream'), 'Logo saved.');
  };

  return (
    <div className="space-y-6">
      {org && (
        <section className="space-y-3 rounded-lg border p-4" style={{ borderColor: 'var(--cu-border)' }}>
          <h2 className="font-semibold">Public application link</h2>
          <p className="break-all"><a className="underline" href={org.link} target="_blank" rel="noreferrer">{org.link}</a></p>
          <p className="text-sm">Status: {org.publicLink && org.losOn ? 'open for applications' : 'off (borrowers see “This link is not active right now”)'}</p>
          {isAdmin && (
            <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--cu-border)' }}>
              <button type="button" disabled={busy || !org.losOn} className="rounded-md bg-[var(--cu-blue,#223265)] px-3 py-1.5 text-sm text-white disabled:opacity-50"
                onClick={() => save({ publicLink: !org.publicLink })}>
                {org.publicLink ? 'Turn the link off' : 'Turn the link on'}
              </button>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save({ slug }); }}>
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
      {org && (
        <section className="space-y-3 rounded-lg border p-4" style={{ borderColor: 'var(--cu-border)' }}>
          <h2 className="font-semibold">Company logo</h2>
          <p className="text-sm opacity-75">Shown to borrowers next to your company name on the public pages.</p>
          {org.logoPreview
            // A small same-origin image (staff preview): next/image would add nothing here.
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={org.logoPreview} alt="Company logo" className="h-12 w-auto rounded border p-1" style={{ borderColor: 'var(--cu-border)' }} />
            : <p className="text-sm">No logo yet.</p>}
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="cursor-pointer rounded-md border px-3 py-1.5 text-sm">
                {org.hasLogo ? 'Replace logo' : 'Upload logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy}
                  onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {org.hasLogo && (
                <button type="button" disabled={busy} className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50"
                  onClick={() => run(api('/api/suite/org/logo', 'DELETE'), 'Logo removed.')}>Remove logo</button>
              )}
              <span className="text-xs opacity-75">PNG, JPG or WEBP, at most 200 KB.</span>
            </div>
          )}
        </section>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
