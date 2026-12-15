'use client';

import { IndianRupee } from 'lucide-react';
import { APP_VERSION } from '@/lib/version';

interface LogoProps {
  /** 'sm' = 32px icon, 'md' = 40px icon (default) */
  size?: 'sm' | 'md';
  /**
   * 'light' (default) — navy icon background, dark text — for white headers.
   * 'dark' — translucent white icon background, white text — for dark footers.
   */
  theme?: 'light' | 'dark';
  /** Show the LOS version ("v0.1.0") under the wordmark, like the LMS header. Header only. */
  showVersion?: boolean;
}

export default function Logo({ size = 'md', theme = 'light', showVersion = false }: LogoProps) {
  const iconSize  = size === 'sm' ? 'w-8 h-8'  : 'w-10 h-10';
  const svgSize   = size === 'sm' ? 'w-5 h-5'  : 'w-6 h-6';
  const textSize  = size === 'sm' ? 'text-lg'  : 'text-xl';
  const iconBg    = theme === 'dark' ? 'bg-white/15' : 'bg-brand';
  const textColor = theme === 'dark' ? 'text-white'  : 'text-wordmark';

  return (
    <div className="flex items-center gap-2.5">
      <div className={`${iconSize} ${iconBg} rounded-cu-sm flex items-center justify-center flex-shrink-0`}>
        <IndianRupee className={`${svgSize} text-white`} strokeWidth={2} aria-hidden="true" />
      </div>
      {showVersion ? (
        <span className="flex flex-col items-start">
          <span className={`${textSize} font-bold tracking-tight ${textColor} leading-none`}>LOS</span>
          <span className="mt-0.5 text-[10px] leading-none font-normal text-faint tracking-wide" data-testid="app-version" title={'Version ' + APP_VERSION}>
            v{APP_VERSION}
          </span>
        </span>
      ) : (
        <span className={`${textSize} font-bold tracking-tight ${textColor}`}>LOS</span>
      )}
    </div>
  );
}
