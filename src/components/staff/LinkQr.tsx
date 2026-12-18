'use client';

import { useEffect, useRef } from 'react';
import qrcode from 'qrcode-generator';
import { Download } from 'lucide-react';
import { qrFileName } from '@/lib/staffSettings';

/** Quiet zone around the code, in modules (the QR standard asks for 4). */
const MARGIN = 4;

/** Draws the QR code of `text` on a canvas: black on white (always, also in dark mode, so every phone can scan it). */
function draw(canvas: HTMLCanvasElement, text: string, px: number) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = Math.max(1, Math.floor(px / (n + MARGIN * 2)));
  const size = cell * (n + MARGIN * 2);
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'black';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + MARGIN) * cell, (r + MARGIN) * cell, cell, cell);
    }
  }
}

/**
 * The QR code of the public link, made in the browser (no outside service), and a button to download it as a PNG
 * (a larger picture, good for print).
 */
export default function LinkQr({ link, linkName }: { link: string; linkName: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (ref.current) draw(ref.current, link, 360);
  }, [link]);

  const download = () => {
    const big = document.createElement('canvas');
    draw(big, link, 1024);
    const a = document.createElement('a');
    a.href = big.toDataURL('image/png');
    a.download = qrFileName(linkName);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="rounded-cu border border-line bg-white p-2">
        <canvas ref={ref} role="img" aria-label={`QR code for ${link}`} className="block h-40 w-40" data-testid="link-qr" />
      </div>
      <button type="button" onClick={download}
        className="inline-flex h-8 items-center gap-1.5 rounded-cu-sm border border-line-strong bg-card px-3 text-sm font-semibold text-body hover:bg-subtle">
        <Download className="h-4 w-4" aria-hidden="true" />
        Download QR code
      </button>
    </div>
  );
}
