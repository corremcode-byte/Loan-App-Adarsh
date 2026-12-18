'use client';

import { useEffect, useRef, useState } from 'react';
import Logo from '@/components/layout/Logo';
import ThemeToggle from '@/components/layout/ThemeToggle';

interface LauncherApp { id: string; name: string; url?: string; open_url?: string }

/**
 * The suite top bar for LOS staff (suite mode): LOS logo + org name, the suite app switcher (same menu as the other
 * suite apps: the apps this person can open in this org from /api/suite/apps, then "All apps"), theme, and the person
 * menu with Sign out (ends the LOS session, then back to the suite).
 */
export default function SuiteTopBar({ name, orgName, suiteUrl }: { name: string; orgName: string; suiteUrl: string }) {
  const [open, setOpen] = useState<'apps' | 'me' | null>(null);
  const [apps, setApps] = useState<LauncherApp[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, []);

  const toggleApps = async () => {
    const next = open === 'apps' ? null : 'apps';
    setOpen(next);
    if (next && apps === null) {
      try {
        const r = await fetch('/api/suite/apps');
        const d = r.ok ? await r.json() : [];
        setApps(Array.isArray(d) ? d : []);
      } catch { setApps([]); }
    }
  };

  const logout = async () => {
    const r = await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-app-request': '1' } }).catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    window.location.href = d?.suite || suiteUrl;
  };

  const initials = (name || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  const menu = { background: 'var(--cu-surface)', border: '1px solid var(--cu-border)', boxShadow: 'var(--cu-shadow-popover)' };

  return (
    <header className="sticky top-0 z-40 border-b" style={{ background: 'var(--cu-surface)', borderColor: 'var(--cu-border)' }}>
      <div ref={ref} className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        <Logo size="sm" showVersion />
        <span className="h-6 w-px" style={{ background: 'var(--cu-border)' }} aria-hidden="true" />
        <span className="min-w-0 truncate text-sm font-medium" title={orgName}>{orgName}</span>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <div className="relative">
            <button type="button" onClick={toggleApps} aria-label="Switch app" aria-haspopup="menu" aria-expanded={open === 'apps'}
              className="flex h-9 w-9 items-center justify-center rounded-xl border" style={{ borderColor: 'var(--cu-border)' }}>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {[4, 12, 20].flatMap((y) => [4, 12, 20].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2" />))}
              </svg>
            </button>
            {open === 'apps' && (
              <div role="menu" className="absolute right-0 top-[calc(100%+10px)] z-50 w-64 rounded-xl p-2" style={menu}>
                {apps === null && <p className="px-2 py-2 text-xs opacity-70">Loading…</p>}
                {apps?.map((a) => (
                  <a key={a.id} role="menuitem" href={a.open_url || a.url} className="block rounded-md px-2 py-1.5 text-sm hover:bg-[var(--cu-hover)]">{a.name}</a>
                ))}
                <a role="menuitem" href={suiteUrl} className="mt-1 block border-t pt-2 text-center text-xs" style={{ borderColor: 'var(--cu-border)', color: 'var(--cu-accent)' }}>All apps</a>
              </div>
            )}
          </div>
          <div className="relative">
            <button type="button" onClick={() => setOpen(open === 'me' ? null : 'me')} aria-label="Account" aria-haspopup="menu" aria-expanded={open === 'me'}
              className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold" style={{ background: 'var(--cu-avatar, var(--cu-blue))', color: '#fff' }}>
              {initials}
            </button>
            {open === 'me' && (
              <div role="menu" className="absolute right-0 top-[calc(100%+10px)] z-50 w-56 rounded-xl p-2" style={menu}>
                <p className="truncate px-2 py-1 text-sm font-medium">{name || 'Staff'}</p>
                <p className="truncate px-2 pb-2 text-xs opacity-70">{orgName}</p>
                <button type="button" role="menuitem" onClick={logout} className="block w-full rounded-md border-t px-2 py-1.5 text-left text-sm hover:bg-[var(--cu-hover)]" style={{ borderColor: 'var(--cu-border)' }}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
