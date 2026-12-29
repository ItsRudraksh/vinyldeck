// src/components/LiquidGlass/index.tsx
// VinylDeck optical glass primitive inspired by rust-glass (SDF rounded bevel,
// RGB chromatic edge dispersion, directional Fresnel rim light, and GPU-only
// backdrop-filter compositing without CPU feDisplacementMap jank).

import { forwardRef } from "react";
import type { HTMLAttributes, ReactNode } from "react";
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
 * Retained as a lightweight no-op mount so existing App.tsx references stay
 * backwards-compatible while removing heavy CPU SVG displacement filters.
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
      ...props
    },
    ref,
  ) => {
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
      <div ref={ref} className={classes} {...props}>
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
