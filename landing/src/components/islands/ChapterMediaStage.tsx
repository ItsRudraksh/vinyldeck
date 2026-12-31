import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

export interface MediaTab {
  id: string;
  label: string;
  code: string;
  caption: string;
  poster: string;
  src?: string;
  alt?: string;
  fit?: 'cover' | 'contain';
  captureLabel?: string;
}

interface Props {
  tabs: MediaTab[];
  ariaLabel: string;
}

export default function ChapterMediaStage({ tabs, ariaLabel }: Props) {
  const [active, setActive] = useState(0);
  const [pausedByUser, setPausedByUser] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = tabs[active] ?? tabs[0];
  const isVideo = Boolean(current.src);

  useEffect(() => {
    const el = videoRef.current;
    const wrap = wrapRef.current;
    if (!isVideo || !el || !wrap) return;

    // Enforce muted attribute directly on the DOM node for reliable autoplay across browsers
    el.defaultMuted = true;
    el.muted = true;
    el.playsInline = true;
    el.load();

    if (!pausedByUser) {
      el.play().catch(() => {});
    }

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting;
        if (visible && !pausedByUser) {
          el.muted = true;
          el.play().catch(() => {});
        } else {
          el.pause();
        }
      },
      { threshold: 0.1 }
    );
    io.observe(wrap);
    return () => io.disconnect();
  }, [active, current.src, isVideo, pausedByUser]);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      setPausedByUser(false);
      el.muted = true;
      el.play().catch(() => {});
    } else {
      setPausedByUser(true);
      el.pause();
    }
  };

  const fitClass = current.fit === 'contain' ? 'object-contain' : 'object-cover';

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
                onClick={() => {
                  setPausedByUser(false);
                  setActive(idx);
                }}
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
        {isVideo ? (
          <>
            <video
              key={current.src}
              ref={videoRef}
              src={current.src}
              poster={current.poster}
              muted
              loop
              playsInline
              autoPlay
              preload="auto"
              aria-label={current.alt ?? current.caption}
              className={`h-full w-full ${fitClass}`}
            />
            <button
              type="button"
              onClick={togglePlay}
              aria-label={pausedByUser ? 'Play capture' : 'Pause capture'}
              className="font-mono-spec absolute bottom-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--line-1)] bg-[var(--surface-elevated)] px-2.5 text-[10px] uppercase tracking-wider text-[var(--ink-0)] backdrop-blur-md transition-colors hover:border-[var(--ink-0)]"
            >
              {pausedByUser ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              <span>{pausedByUser ? 'Play' : 'Pause'}</span>
            </button>
          </>
        ) : (
          <img
            key={current.poster}
            src={current.poster}
            alt={current.alt ?? current.caption}
            loading="lazy"
            decoding="async"
            className={`h-full w-full ${fitClass}`}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--line-0)] bg-[var(--surface-1)] px-4 py-2.5">
        <p className="text-xs text-[var(--ink-1)]">{current.caption}</p>
        <span className="font-mono-spec shrink-0 text-[10px] uppercase tracking-wider text-[var(--ink-2)]">
          {current.captureLabel ?? (isVideo ? 'CAPTURE' : 'NATIVE STILL')}
        </span>
      </div>
    </div>
  );
}
