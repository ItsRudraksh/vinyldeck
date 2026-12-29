import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { RELEASE, type InstallerArtifact } from '../../data/release';

export function InstallerMatrix() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyHash = async (artifact: InstallerArtifact) => {
    try {
      await navigator.clipboard.writeText(artifact.sha256);
      setCopiedId(artifact.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {RELEASE.installers.map((art) => (
        <div
          key={art.id}
          className="chassis-panel flex flex-col justify-between rounded-[3px] p-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-spec text-xs font-semibold uppercase tracking-wider text-[var(--ink-0)]">
                {art.shortLabel}
              </span>
              <span className="font-mono-spec rounded-[2px] border border-[var(--line-0)] px-2 py-0.5 text-[11px] text-[var(--ink-1)]">
                {art.size}
              </span>
            </div>
            <p className="mt-2 text-sm text-[var(--ink-2)]">{art.notes}</p>

            <div className="mt-4 rounded-[2px] border border-[var(--line-0)] bg-[var(--surface-0)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-spec text-[10px] uppercase tracking-widest text-[var(--ink-2)]">
                  SHA-256 CHECKSUM
                </span>
                <button
                  type="button"
                  onClick={() => copyHash(art)}
                  className="font-mono-spec inline-flex items-center gap-1 text-[11px] text-[var(--ink-1)] hover:text-[var(--ink-0)]"
                >
                  {copiedId === art.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--accent-ok)]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <code className="font-mono-spec mt-1.5 block break-all text-[11px] leading-relaxed text-[var(--ink-1)]">
                {art.sha256}
              </code>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <a
              href={art.url}
              data-download-trigger={art.id}
              className={art.recommended ? 'cta-primary flex-1' : 'cta-secondary flex-1'}
            >
              <Download className="h-4 w-4" />
              <span>Download {art.id === 'exe' ? '.exe' : '.msi'}</span>
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SmartScreenDrawer() {
  const [activeArtifact, setActiveArtifact] = useState<InstallerArtifact | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('[data-download-trigger]');
      if (!target) return;
      const id = target.getAttribute('data-download-trigger');
      const found =
        RELEASE.installers.find((i) => i.id === id) || RELEASE.installers[0];
      setActiveArtifact(found);
      setCopied(false);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  if (!activeArtifact) return null;

  const copyChecksum = async () => {
    try {
      await navigator.clipboard.writeText(activeArtifact.sha256);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <aside
      role="dialog"
      aria-label="Windows SmartScreen installation guide"
      className="fixed bottom-4 right-4 z-50 w-[min(420px,calc(100vw-2rem))] rounded-[3px] border border-[var(--line-1)] bg-[var(--surface-1)] p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-signal)]" />
          <p className="font-mono-spec text-xs font-semibold uppercase tracking-wider text-[var(--ink-0)]">
            Downloading {activeArtifact.filename}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveArtifact(null)}
          aria-label="Close installation guide"
          className="rounded-[2px] p-1 text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink-0)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-1)]">
        Because VinylDeck {RELEASE.tag} is an independent MIT open-source build without a paid
        commercial signing cert, Windows Defender SmartScreen may show{' '}
        <strong className="font-semibold text-[var(--ink-0)]">“Windows protected your PC.”</strong>
      </p>

      <ol className="mt-3 space-y-1.5 border-l border-[var(--line-1)] pl-3 text-xs text-[var(--ink-1)]">
        <li>
          <span className="font-mono-spec text-[var(--ink-0)]">01.</span> Click{' '}
          <strong className="text-[var(--ink-0)]">More info</strong> on the SmartScreen prompt.
        </li>
        <li>
          <span className="font-mono-spec text-[var(--ink-0)]">02.</span> Click{' '}
          <strong className="text-[var(--ink-0)]">Run anyway</strong> to install ({activeArtifact.size}).
        </li>
      </ol>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-[2px] border border-[var(--line-0)] bg-[var(--surface-0)] px-2.5 py-2">
        <code className="font-mono-spec truncate text-[10px] text-[var(--ink-2)]">
          sha256:{activeArtifact.sha256}
        </code>
        <button
          type="button"
          onClick={copyChecksum}
          className="font-mono-spec shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-0)] hover:underline"
        >
          {copied ? 'Copied' : 'Copy SHA-256'}
        </button>
      </div>

      <div className="mt-3 flex items-center justify-between text-[11px]">
        <a
          href={RELEASE.releaseTagUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[var(--ink-2)] hover:text-[var(--ink-0)]"
        >
          Verify on GitHub Releases <ExternalLink className="h-3 w-3" />
        </a>
        <span className="font-mono-spec text-[var(--ink-2)]">{RELEASE.license}</span>
      </div>
    </aside>
  );
}
