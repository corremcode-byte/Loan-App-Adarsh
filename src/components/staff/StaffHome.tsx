'use client';

import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  Building2, Check, Copy, ExternalLink, HelpCircle, ImageIcon, Inbox, Link2, MonitorSmartphone, Power, Upload,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import {
  formatBytes, LOGO_MAX_BYTES, linkNameProblem, linkOrigin, linkState, logoFileProblem, previewLink, sniffImage, tidyLinkName,
} from '@/lib/staffSettings';
import BorrowerPreview, { HeaderPreview } from './BorrowerPreview';
import LinkQr from './LinkQr';
import { ConfirmDialog, Hint, LoadState, Note, SettingsSection, StatusBadge } from './StaffUi';

interface OrgView { name: string; slug: string; publicLink: boolean; losOn: boolean; link: string; hasLogo: boolean; logoPreview: string | null }
interface LauncherApp { id: string; name: string; url?: string; open_url?: string }

const NET_ERROR = 'Could not reach LOS. Check your internet connection and try again.';

const api = (path: string, method: string, body?: BodyInit, type?: string) =>
  fetch(path, { method, headers: { 'x-app-request': '1', ...(type ? { 'content-type': type } : {}) }, body });

const SECTIONS = [
  { id: 'link', label: 'Application link', icon: Link2 },
  { id: 'logo', label: 'Company logo', icon: ImageIcon },
  { id: 'preview', label: 'What borrowers see', icon: MonitorSmartphone },
  { id: 'organisation', label: 'Organisation', icon: Building2 },
  { id: 'applications', label: 'Applications', icon: Inbox },
  { id: 'help', label: 'Help', icon: HelpCircle },
] as const;

const FAQ: { q: string; a: string }[] = [
  { q: 'How do borrowers apply?', a: 'Share your application link or QR code (on WhatsApp, email, your website or a printed poster). Borrowers open it, fill in the form and upload their documents. They do not need an account.' },
  { q: 'What happens when I turn the link off?', a: 'New borrowers see "This link is not active right now" and cannot apply. Applications you already received are kept. Turn the link on again at any time.' },
  { q: 'Can I change the link name later?', a: 'Yes. The old link stops working at once, so share the new link and print a new QR code.' },
  { q: 'Which logo files can I use?', a: `PNG, JPG or WEBP, up to ${formatBytes(LOGO_MAX_BYTES)}. A square logo with a transparent or white background looks best. SVG files are not accepted.` },
  { q: 'Why can I not change the organisation name here?', a: 'The name comes from Correm Suite, so it is the same in every app. Change it in Correm Suite; LOS picks it up the next time someone signs in.' },
  { q: 'Who can change these settings?', a: 'Only the admins of your organisation in Correm Suite. Other team members can see the link and the QR code, and share them.' },
  { q: 'Where do I see the applications?', a: 'In LOS Admin Login. Each application sent through your link becomes a lead there for your team to review.' },
];

type OrgLoad = { kind: 'ok'; org: OrgView } | { kind: 'signed-out' } | { kind: 'error'; error: string };

/** GET /api/suite/org, with every failure turned into a plain sentence. */
async function fetchOrg(): Promise<OrgLoad> {
  const r = await fetch('/api/suite/org', { cache: 'no-store' }).catch(() => null);
  if (!r) return { kind: 'error', error: NET_ERROR };
  if (r.status === 401) return { kind: 'signed-out' };
  const d = await r.json().catch(() => null);
  if (r.ok && d?.org) return { kind: 'ok', org: d.org };
  if (r.status === 404) return { kind: 'error', error: 'Your organisation was not found in LOS. Please contact Correm support.' };
  return { kind: 'error', error: d?.error || 'Something went wrong on our side. Please try again in a minute.' };
}

/** Copy text: the Clipboard API, or the old select-and-copy way where it is not available. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

/** "Copy link" that says "Copied" for 2 seconds (and tells screen readers). */
export function CopyLinkButton({ link, variant = 'primary', label = 'Copy link' }: { link: string; variant?: 'primary' | 'secondary'; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } else toast.error('Could not copy. Select the link and copy it by hand.');
  };
  return (
    <>
      <Button type="button" variant={variant} size="md" onClick={copy} data-testid="copy-link">
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? 'Copied' : label}
      </Button>
      <span className="sr-only" aria-live="polite">{copied ? 'Link copied' : ''}</span>
    </>
  );
}

/** The signed-in staff member's LOS settings (suite mode): public link, QR, logo, previews, org info and help. */
export default function StaffHome({ isAdmin, orgName, personName, suiteUrl }: { isAdmin: boolean; orgName: string; personName: string; suiteUrl: string }) {
  const [org, setOrg] = useState<OrgView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'link-off' | 'slug' | 'logo-remove' | null>(null);
  const [slug, setSlug] = useState('');
  const [slugServerError, setSlugServerError] = useState('');
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const [logoError, setLogoError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [apps, setApps] = useState<LauncherApp[] | null | 'failed'>(null);
  const [active, setActive] = useState<string>('link');
  const fileRef = useRef<HTMLInputElement>(null);
  const ids = { slug: useId(), slugHelp: useId(), slugErr: useId(), drop: useId(), logoErr: useId() };

  const take = useCallback((o: OrgView) => { setOrg(o); setSlug(o.slug); }, []);

  const show = useCallback((r: OrgLoad) => {
    if (r.kind === 'ok') { take(r.org); setLoadError(null); }
    else if (r.kind === 'signed-out') setSignedOut(true);
    else setLoadError(r.error);
  }, [take]);

  const load = useCallback(async () => { setLoadError(null); show(await fetchOrg()); }, [show]);

  useEffect(() => {
    let live = true;
    fetchOrg().then((r) => { if (live) show(r); });
    fetch('/api/suite/apps').then((r) => (r.ok ? r.json() : Promise.reject(new Error('apps'))))
      .then((d) => { if (live) setApps(Array.isArray(d) ? d : []); })
      .catch(() => { if (live) setApps('failed'); });
    return () => { live = false; };
  }, [show]);

  // Highlight the menu item of the section on screen.
  useEffect(() => {
    if (!org) return;
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (seen[0]) setActive(seen[0].target.id);
    }, { rootMargin: '-96px 0px -55% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [org]);

  // Free the picked file's preview when it is replaced or the page closes.
  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.url); }, [pending]);

  /** One change at a time; the answer is a toast (and the fresh settings). */
  const run = async (req: () => Promise<Response>, done: string): Promise<{ ok: boolean; error?: string }> => {
    setBusy(true);
    const r = await req().catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (r?.status === 401) { setSignedOut(true); return { ok: false }; }
    if (r?.ok) {
      toast.success(done);
      if (d?.org) take(d.org); else await load();
      return { ok: true };
    }
    const error = r ? d?.error || 'Could not save. Please try again.' : NET_ERROR;
    toast.error(error);
    return { ok: false, error };
  };

  const setLink = async (on: boolean) => {
    await run(() => api('/api/suite/org', 'PUT', JSON.stringify({ publicLink: on }), 'application/json'),
      on ? 'Your link is on. Borrowers can apply now.' : 'Your link is off. New borrowers cannot apply.');
    setConfirm(null);
  };

  const saveSlug = async () => {
    const r = await run(() => api('/api/suite/org', 'PUT', JSON.stringify({ slug }), 'application/json'), 'Link name saved. Share your new link.');
    if (!r.ok && r.error) setSlugServerError(r.error);
    setConfirm(null);
  };

  const pickLogo = async (file: File | undefined) => {
    setLogoError('');
    if (!file) return;
    const problem = logoFileProblem(file);
    if (problem) { setLogoError(problem); return; }
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (!sniffImage(head)) { setLogoError('This file does not look like a PNG, JPG or WEBP image. Please choose another file.'); return; }
    setPending({ file, url: URL.createObjectURL(file) });
  };

  const saveLogo = async () => {
    if (!pending) return;
    const r = await run(() => api('/api/suite/org/logo', 'PUT', pending.file, 'application/octet-stream'), 'Logo saved. Borrowers see it now.');
    if (r.ok) setPending(null);
    else if (r.error) setLogoError(r.error);
  };

  const removeLogo = async () => {
    await run(() => api('/api/suite/org/logo', 'DELETE'), 'Logo removed.');
    setConfirm(null);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!isAdmin || busy) return;
    void pickLogo(e.dataTransfer.files?.[0]);
  };

  if (!org) return <LoadState error={loadError} signedOut={signedOut} onRetry={() => void load()} />;
  if (signedOut) return <LoadState error={null} signedOut onRetry={() => void load()} />;

  const state = linkState(org);
  const slugChanged = slug !== org.slug;
  const slugProblem = slugChanged ? linkNameProblem(slug) : null;
  const newLink = previewLink(org.link, slug);
  const linkHost = linkOrigin(org.link).replace(/^https?:\/\//, '');
  const logoShown = pending?.url ?? org.logoPreview;
  const crm = Array.isArray(apps) ? apps.find((a) => a.id === 'lendercrm') : undefined;

  const statusBadge = state === 'open'
    ? <StatusBadge tone="success" testId="link-status">Open for applications</StatusBadge>
    : <StatusBadge tone="neutral" testId="link-status">Closed</StatusBadge>;

  const submitSlug = (e: FormEvent) => {
    e.preventDefault();
    setSlugServerError('');
    if (!slugChanged || slugProblem) return;
    setConfirm('slug');
  };

  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
      {/* Settings menu: a column on wide screens, a scrolling row of tabs on phones. */}
      <nav aria-label="Settings sections" className="sticky top-14 z-30 -mx-4 mb-6 border-b border-line bg-page/95 px-4 py-2 backdrop-blur-sm lg:top-20 lg:mx-0 lg:mb-0 lg:self-start lg:border-0 lg:bg-transparent lg:p-0">
        <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <li key={id} className="shrink-0">
              <a href={`#${id}`} aria-current={active === id ? 'true' : undefined} onClick={() => setActive(id)}
                className={`flex h-9 items-center gap-2 whitespace-nowrap rounded-cu-sm px-3 text-sm font-medium transition-colors ${
                  active === id ? 'bg-accent-soft text-accent' : 'text-body hover:bg-subtle hover:text-foreground'}`}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-6">
        {!isAdmin && (
          <Note>Only organisation admins can change these settings. You can still copy the link, open it and download the QR code. Ask an admin of {org.name} in Correm Suite if something needs to change.</Note>
        )}

        {/* ── Application link ── */}
        <SettingsSection id="link" title="Public application link" action={statusBadge}
          description="Borrowers apply for a loan through this link. Share it on WhatsApp, email, your website or a printed QR code.">
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-faint">Your link</p>
                <p className="mt-1 break-all rounded-cu-sm border border-line bg-raised px-3 py-2 font-mono text-sm text-foreground" data-testid="public-link">{org.link}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CopyLinkButton link={org.link} />
                <a href={org.link} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-cu-sm border border-line-strong bg-card px-4 text-sm font-semibold text-body shadow-card hover:bg-subtle">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Open
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </div>
              <Hint>“Copy link” puts the link on your clipboard so you can paste it anywhere. “Open” shows your page as borrowers see it, in a new tab.</Hint>

              {state === 'open' && <Note>Your link is open. Anyone with the link can apply for a loan.</Note>}
              {state === 'closed' && <Note tone="warning">Your link is closed. Borrowers who open it see “This link is not active right now” and cannot apply.{isAdmin ? ' Turn it on below when you are ready.' : ''}</Note>}
              {state === 'los-off' && <Note tone="warning">LOS is turned off for your organisation in Correm Suite, so the link is closed. Ask your Correm Suite admin to turn LOS on.</Note>}

              {isAdmin && (
                <div className="space-y-2 border-t border-line pt-4">
                  <p className="text-sm font-semibold text-foreground">Accept applications</p>
                  {org.publicLink ? (
                    <Button type="button" variant="outline" disabled={busy || !org.losOn} onClick={() => setConfirm('link-off')} data-testid="link-off"
                      className="text-danger-text">
                      <Power className="h-4 w-4" aria-hidden="true" /> Turn the link off
                    </Button>
                  ) : (
                    <Button type="button" variant="primary" disabled={busy || !org.losOn} loading={busy && confirm === null} onClick={() => void setLink(true)} data-testid="link-on">
                      <Power className="h-4 w-4" aria-hidden="true" /> Turn the link on
                    </Button>
                  )}
                  <Hint>{org.publicLink ? 'Stops new applications. You can turn it on again at any time.' : 'Borrowers can apply as soon as you turn it on.'}</Hint>
                </div>
              )}
            </div>
            <div className="flex flex-col items-center gap-2 md:border-l md:border-line md:pl-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-faint">QR code</p>
              <LinkQr link={org.link} linkName={org.slug} />
              <Hint>Print it or add it to a poster. Scanning opens your link.</Hint>
            </div>
          </div>

          {isAdmin && (
            <form onSubmit={submitSlug} noValidate className="space-y-2 border-t border-line pt-4">
              <label htmlFor={ids.slug} className="block text-sm font-semibold text-foreground">Link name</label>
              <Hint id={ids.slugHelp}>The last part of your link. Use small letters, numbers and hyphens, 3 to 40 characters (for example: sharma-finance).</Hint>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className={`flex min-w-0 flex-1 items-stretch overflow-hidden rounded-cu-sm border bg-card focus-within:ring-2 ${slugProblem || slugServerError ? 'border-danger focus-within:ring-danger' : 'border-line-strong focus-within:ring-accent'}`}>
                  <span className="hidden items-center border-r border-line bg-raised px-3 text-sm text-muted sm:flex" aria-hidden="true">{linkHost}/</span>
                  <input id={ids.slug} value={slug} maxLength={60} autoComplete="off" spellCheck={false} disabled={busy}
                    onChange={(e) => { setSlug(tidyLinkName(e.target.value)); setSlugServerError(''); }}
                    aria-invalid={!!(slugProblem || slugServerError)}
                    aria-describedby={`${ids.slugHelp}${slugProblem || slugServerError ? ` ${ids.slugErr}` : ''}`}
                    className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm text-foreground" data-testid="slug-input" />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" disabled={busy || !slugChanged || !!slugProblem}>Save link name</Button>
                  {slugChanged && <Button type="button" variant="outline" disabled={busy} onClick={() => { setSlug(org.slug); setSlugServerError(''); }}>Undo</Button>}
                </div>
              </div>
              {(slugProblem || slugServerError) && (
                <p id={ids.slugErr} role="alert" className="text-sm text-danger-text" data-testid="slug-error">{slugProblem || slugServerError}</p>
              )}
              {slugChanged && !slugProblem && (
                <p className="text-sm text-body" data-testid="slug-preview">
                  New link: <span className="break-all font-mono text-foreground">{newLink}</span>
                </p>
              )}
              <Hint>Changing the link name breaks the old link and old QR codes. You will be asked to confirm.</Hint>
            </form>
          )}
        </SettingsSection>

        {/* ── Company logo ── */}
        <SettingsSection id="logo" title="Company logo"
          description="Your logo appears next to your company name at the top of your public pages, so borrowers know they are applying to you.">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-faint">{pending ? 'New logo (not saved yet)' : 'Current logo'}</p>
              <div className="flex h-44 items-center justify-center rounded-cu border border-line bg-raised p-4" data-testid="logo-large">
                {logoShown
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={logoShown} alt={pending ? 'New company logo (not saved yet)' : 'Company logo'} className="max-h-full max-w-full object-contain" />
                  : <span className="flex flex-col items-center gap-2 text-sm text-muted"><ImageIcon className="h-8 w-8 text-faint" aria-hidden="true" />No logo yet</span>}
              </div>
              {pending && <Hint>{pending.file.name} · {formatBytes(pending.file.size)}</Hint>}
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-faint">On the borrower’s page</p>
              <div className="overflow-hidden rounded-cu border border-line">
                <HeaderPreview orgName={org.name} logo={logoShown} />
              </div>
              <Hint>The logo is shown small (28 × 28 pixels) next to your name. A simple, square logo is easiest to read.</Hint>
            </div>
          </div>

          {isAdmin && (
            <div className="space-y-3 border-t border-line pt-4">
              <div
                id={ids.drop}
                role="button"
                tabIndex={busy ? -1 : 0}
                aria-disabled={busy}
                aria-describedby={logoError ? ids.logoErr : undefined}
                aria-label="Upload a logo: drop an image here, or press Enter to choose a file"
                onClick={() => !busy && fileRef.current?.click()}
                onKeyDown={(e) => { if (!busy && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fileRef.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); if (!busy) setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                data-testid="logo-dropzone"
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-cu border-2 border-dashed px-4 py-6 text-center transition-colors ${
                  dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-card hover:bg-subtle'} ${busy ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <Upload className="h-6 w-6 text-muted" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">{dragging ? 'Drop the image to use it' : 'Drag and drop your logo here'}</p>
                <p className="text-sm text-muted">or <span className="font-semibold text-accent underline">choose a file</span></p>
                <p className="text-xs text-muted">PNG, JPG or WEBP · up to {formatBytes(LOGO_MAX_BYTES)}</p>
              </div>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} data-testid="logo-file" />
              {logoError && <p id={ids.logoErr} role="alert" className="text-sm text-danger-text" data-testid="logo-error">{logoError}</p>}
              <div className="flex flex-wrap items-center gap-2">
                {pending && (
                  <>
                    <Button type="button" variant="primary" loading={busy} onClick={() => void saveLogo()} data-testid="logo-save">Save logo</Button>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => { setPending(null); setLogoError(''); }}>Cancel</Button>
                  </>
                )}
                {!pending && org.hasLogo && (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirm('logo-remove')} className="text-danger-text">Remove logo</Button>
                )}
              </div>
              <Hint>{pending ? 'Check the previews above, then save. Borrowers see the new logo right after you save.' : 'You see a preview first. Nothing changes for borrowers until you press “Save logo”.'}</Hint>
            </div>
          )}
        </SettingsSection>

        {/* ── What borrowers see ── */}
        <SettingsSection id="preview" title="What borrowers see"
          description="A preview of the top of your public page, with your company name and logo.">
          <BorrowerPreview orgName={org.name} logo={logoShown} link={org.link} />
          {state !== 'open' && <Note tone="warning">Your link is closed now, so borrowers see “This link is not active right now” instead of this page.</Note>}
        </SettingsSection>

        {/* ── Organisation ── */}
        <SettingsSection id="organisation" title="Organisation"
          description="Details of your organisation in LOS. The name comes from Correm Suite and can only be changed there.">
          <dl className="divide-y divide-line rounded-cu border border-line text-sm">
            {[
              { k: 'Organisation name', v: <>{org.name}<span className="mt-0.5 block text-xs text-muted">Managed in Correm Suite</span></> },
              { k: 'Link name', v: <span className="font-mono">{org.slug}</span> },
              { k: 'Application link', v: statusBadge },
              { k: 'LOS for this organisation', v: org.losOn ? <StatusBadge tone="success">On</StatusBadge> : <StatusBadge tone="neutral">Off</StatusBadge> },
              { k: 'Your role', v: isAdmin ? <StatusBadge tone="info">Admin</StatusBadge> : <StatusBadge tone="neutral">Member (view only)</StatusBadge> },
              { k: 'Signed in as', v: personName || 'Staff' },
            ].map(({ k, v }) => (
              <div key={k} className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                <dt className="text-muted">{k}</dt>
                <dd className="min-w-0 break-words text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <a href={suiteUrl} className="inline-flex h-10 items-center gap-2 rounded-cu-sm border border-line-strong bg-card px-4 text-sm font-semibold text-body shadow-card hover:bg-subtle">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open Correm Suite
            </a>
            <Hint>To change the organisation name or who is an admin of {orgName}.</Hint>
          </div>
        </SettingsSection>

        {/* ── Applications ── */}
        <SettingsSection id="applications" title="Applications"
          description="Where the loan applications from your link go, and where your team reviews them.">
          {apps === null && <p role="status" className="text-sm text-muted">Checking your apps…</p>}
          {crm && (
            <div className="space-y-3">
              <p className="text-sm text-body">Each application sent through your link becomes a lead in <strong>LOS Admin Login</strong>, where your team reviews it.</p>
              <div className="flex flex-wrap items-center gap-2">
                <a href={crm.open_url || crm.url} className="inline-flex h-10 items-center gap-2 rounded-cu-sm bg-brand px-4 text-sm font-semibold text-white shadow-card hover:bg-brand-hover">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open LOS Admin Login
                </a>
                <Hint>Opens LOS Admin Login, where your applications are listed.</Hint>
              </div>
            </div>
          )}
          {apps !== null && !crm && (
            <div className="flex flex-col items-center gap-3 rounded-cu border border-dashed border-line-strong px-4 py-8 text-center" data-testid="applications-empty">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent"><Inbox className="h-6 w-6" aria-hidden="true" /></span>
              <p className="font-semibold text-foreground">{apps === 'failed' ? 'We could not check your apps right now' : 'LOS Admin Login is not set up for your organisation'}</p>
              <p className="max-w-md text-sm text-muted">
                {apps === 'failed'
                  ? 'Applications from your link are saved in LOS. Open Correm Suite to find LOS Admin Login, where your team reviews them.'
                  : 'Applications from your link are saved in LOS. To review them, ask your Correm Suite admin to add LOS Admin Login to your organisation.'}
              </p>
              <p className="max-w-md text-sm text-muted">To get applications, share your link with borrowers.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <CopyLinkButton link={org.link} label="Copy link to share" />
                <a href={suiteUrl} className="inline-flex h-10 items-center gap-2 rounded-cu-sm border border-line-strong bg-card px-4 text-sm font-semibold text-body shadow-card hover:bg-subtle">
                  Open Correm Suite
                </a>
              </div>
            </div>
          )}
        </SettingsSection>

        {/* ── Help ── */}
        <SettingsSection id="help" title="Help and common questions" description="Short answers to the questions lenders ask most.">
          <div className="divide-y divide-line rounded-cu border border-line">
            {FAQ.map(({ q, a }) => (
              <details key={q} className="group px-4 py-3">
                <summary className="cursor-pointer list-none rounded-cu-sm text-sm font-semibold text-foreground marker:hidden">
                  <span className="flex items-center justify-between gap-3">
                    {q}
                    <span className="text-muted transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                  </span>
                </summary>
                <p className="mt-2 text-sm text-body">{a}</p>
              </details>
            ))}
          </div>
        </SettingsSection>
      </div>

      <ConfirmDialog open={confirm === 'link-off'} tone="danger" title="Turn the link off?" confirmLabel="Turn the link off" busy={busy}
        onCancel={() => setConfirm(null)} onConfirm={() => void setLink(false)}>
        <p>If you turn the link off, new borrowers will not be able to apply.</p>
        <p className="text-muted">Applications you already received are kept. You can turn the link on again at any time.</p>
      </ConfirmDialog>

      <ConfirmDialog open={confirm === 'slug'} tone="danger" title="Change the link name?" confirmLabel="Yes, change the link" busy={busy}
        onCancel={() => setConfirm(null)} onConfirm={() => void saveSlug()}>
        <p>The old link will stop working. Anyone who has it (on WhatsApp, your website or a printed QR code) will get an error.</p>
        <p className="text-muted">Old link: <span className="break-all font-mono line-through">{org.link}</span></p>
        <p>New link: <span className="break-all font-mono font-semibold">{newLink}</span></p>
        <p className="text-muted">After saving, share the new link and download a new QR code.</p>
      </ConfirmDialog>

      <ConfirmDialog open={confirm === 'logo-remove'} tone="danger" title="Remove the logo?" confirmLabel="Remove logo" busy={busy}
        onCancel={() => setConfirm(null)} onConfirm={() => void removeLogo()}>
        <p>Borrowers will see only your company name, without a logo. You can upload a logo again at any time.</p>
      </ConfirmDialog>
    </div>
  );
}
