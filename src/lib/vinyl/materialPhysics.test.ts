import { describe, expect, it } from "vitest";
import { getPhysicalDiscProfile } from "./materialPhysics";

describe("materialPhysics", () => {
  it("maps every pressing recipe to a valid physical material profile", () => {
    expect(getPhysicalDiscProfile("marble-blend").materialClass).toBe("marble");
    expect(getPhysicalDiscProfile("liquid-filled").materialClass).toBe("liquid");
    expect(getPhysicalDiscProfile("brushed-dubplate").materialClass).toBe("dubplate");
    expect(getPhysicalDiscProfile("stoneware-ceramic").materialClass).toBe("ceramic");
    expect(getPhysicalDiscProfile("frosted-glass").materialClass).toBe("frosted");
    expect(getPhysicalDiscProfile("holographic-cdr").materialClass).toBe("cdr");
    expect(getPhysicalDiscProfile("audiophile-black").materialClass).toBe("vinyl");
  });

  it("orders physical mass & inertia realistically from featherweight CD-R to heavyweight marble", () => {
    const cdr = getPhysicalDiscProfile("holographic-cdr");
    const vinyl = getPhysicalDiscProfile("audiophile-black");
    const marble = getPhysicalDiscProfile("marble-blend");

    expect(cdr.massKg).toBeLessThan(vinyl.massKg);
    expect(vinyl.massKg).toBeLessThan(marble.massKg);

    // Heavier marble has slower spin-up and slower coast-down than light CD-R
    expect(marble.spinUpLerp).toBeLessThan(cdr.spinUpLerp);
    expect(marble.coastDownLerp).toBeLessThan(cdr.coastDownLerp);
    expect(marble.wobbleScale).toBeLessThan(cdr.wobbleScale);
  });
});
