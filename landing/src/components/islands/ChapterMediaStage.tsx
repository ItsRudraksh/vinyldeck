import React, { useEffect, useRef, useState } from 'react';

export interface MediaTab {
  id: string;
  label: string;
  code: string;
  caption: string;
  poster: string;
  /** Ordered list of MP4/WebM sources; browser picks the first available */
  sources: { src: string; type: string }[];
}

interface Props {
  tabs: MediaTab[];
  ariaLabel: string;
}

export default function ChapterMediaStage({ tabs, ariaLabel }: Props) {
  const [active, setActive] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = tabs[active] ?? tabs[0];

  useEffect(() => {
    const el = videoRef.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting;
        if (visible) {
          el.play().catch(() => {});
        } else {
          el.pause();
        }
      },
      { threshold: 0.15 }
    );
    io.observe(wrap);
    return () => io.disconnect();
  }, [active]);

  return (
    <div ref={wrapRef} className="chassis-well overflow-hidden rounded-[3px]">
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="swatch-rail border-b border-[var(--line-0)] bg-[var(--surface-1)] px-3 py-2.5"
        >
          {tabs.map((tab, idx) => {
            const selected = idx === active;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActive(idx)}
                className={`font-mono-spec inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] border px-3 text-[11px] uppercase tracking-wider transition-colors ${
                  selected
                    ? 'border-[var(--ink-0)] bg-[var(--ink-0)] text-[var(--surface-0)]'
                    : 'border-[var(--line-0)] text-[var(--ink-2)] hover:border-[var(--line-1)] hover:text-[var(--ink-0)]'
                }`}
              >
                <span className="opacity-65">{tab.code}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="relative aspect-video w-full bg-[var(--stage-well)]">
        <video
          key={current.id}
          ref={videoRef}
          poster={current.poster}
          muted
          loop
          playsInline
          autoPlay
          preload="metadata"
          className="h-full w-full object-cover"
        >
          {current.sources.map((s) => (
            <source key={s.src} src={s.src} type={s.type} />
          ))}
        </video>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--line-0)] bg-[var(--surface-1)] px-4 py-2.5">
        <p className="text-xs text-[var(--ink-1)]">{current.caption}</p>
        <span className="font-mono-spec shrink-0 text-[10px] uppercase tracking-wider text-[var(--ink-2)]">
          REAL CAPTURE
        </span>
      </div>
    </div>
  );
}
