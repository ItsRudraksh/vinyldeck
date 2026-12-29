// src/components/LiquidGlass/index.tsx
// VinylDeck optical glass primitive inspired by MasterKPG/rust-glass:
//   - Cursor-tracked Fresnel rim specular (zero React re-renders, direct CSS vars)
//   - RGB chromatic prism edge dispersion (cyan/magenta/amber optical fringe)
//   - Layered refractive depth + high-saturation GPU backdrop blur
//   - Tuned independently for Noir (smoked obsidian optical lens) & Glass (crystal display case)

import { forwardRef, useCallback } from "react";
import type { HTMLAttributes, PointerEvent, ReactNode } from "react";
import "./LiquidGlass.css";

export type LiquidGlassVariant = "panel" | "dock" | "pill" | "button" | "icon";
export type LiquidGlassIntensity = "subtle" | "normal" | "strong" | "debug";

interface LiquidGlassProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: LiquidGlassVariant;
  intensity?: LiquidGlassIntensity;
  contentClassName?: string;
  asLayout?: boolean;
}

/**
 * Lightweight shared SVG optical filter defs (kept minimal & optional)
 * so existing App.tsx references remain backwards-compatible.
 */
export function LiquidGlassFilters() {
  return null;
}

export const LiquidGlass = forwardRef<HTMLDivElement, LiquidGlassProps>(
  (
    {
      children,
      className = "",
      contentClassName = "",
      variant = "panel",
      intensity = "normal",
      asLayout = false,
      onPointerMove,
      onPointerLeave,
      ...props
    },
    ref,
  ) => {
    const handlePointerMove = useCallback(
      (event: PointerEvent<HTMLDivElement>) => {
        const el = event.currentTarget;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const x = ((event.clientX - rect.left) / rect.width) * 100;
          const y = ((event.clientY - rect.top) / rect.height) * 100;
          el.style.setProperty("--glass-px", `${x.toFixed(1)}%`);
          el.style.setProperty("--glass-py", `${y.toFixed(1)}%`);
          el.style.setProperty("--glass-hover", "1");
        }
        onPointerMove?.(event);
      },
      [onPointerMove],
    );

    const handlePointerLeave = useCallback(
      (event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.style.setProperty("--glass-hover", "0");
        onPointerLeave?.(event);
      },
      [onPointerLeave],
    );

    const classes = [
      "liquid-glass",
      `liquid-glass--${variant}`,
      `liquid-glass--${intensity}`,
      asLayout ? "liquid-glass--as-layout" : "",
      className,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div
        ref={ref}
        className={classes}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        {...props}
      >
        <div className="liquid-glass__refract" aria-hidden="true" />
        <div className="liquid-glass__bend" aria-hidden="true" />
        <div className="liquid-glass__face" aria-hidden="true" />
        <div className="liquid-glass__edge" aria-hidden="true" />
        <div className="liquid-glass__specular" aria-hidden="true" />
        <div className={`liquid-glass__content ${contentClassName}`.trim()}>
          {children}
        </div>
      </div>
    );
  },
);

LiquidGlass.displayName = "LiquidGlass";
