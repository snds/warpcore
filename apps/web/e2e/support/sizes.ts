/** The screen sizes the browser tests and the pictures use, in CSS pixels. */
export type Size = { readonly name: string; readonly width: number; readonly height: number };

/** Every screen is drawn at these two: an iPhone and a laptop (the Figma frames are 390 and 1440 wide). */
export const PHONE = { name: "phone", width: 390, height: 844 } as const;
export const DESKTOP = { name: "desktop", width: 1440, height: 900 } as const;
/** Opt-in: an iPad in portrait, in the medium width class (600 to 1023 px). Never goes to Sean's folder. */
export const MEDIUM = { name: "medium", width: 820, height: 1180 } as const;
/** Opt-in: an iPhone on its side, where height is scarce. The one short picture cross-app decisions §14 asks for. */
export const SHORT = { name: "short", width: 844, height: 390 } as const;

export const SIZES = { phone: PHONE, desktop: DESKTOP, medium: MEDIUM, short: SHORT } as const;
export type SizeName = keyof typeof SIZES;

/**
 * The 15 sizes real devices give the shell, tested in e2e/form-factors.e2e.ts. iPhone Duo's are Safari's own, from
 * https://webkit.org/blog/18486/webkit-features-for-safari-27-1/.
 */
export const FORM_FACTORS: readonly Size[] = [
  { name: "small iPhone", width: 375, height: 667 },
  { name: "iPhone", width: 390, height: 844 },
  { name: "small iPhone in landscape", width: 667, height: 375 },
  { name: "iPhone in landscape", width: 844, height: 390 },
  { name: "large iPhone in landscape", width: 956, height: 440 },
  { name: "iPhone Duo folded", width: 382, height: 580 },
  { name: "iPhone Duo folded, in landscape", width: 594, height: 368 },
  { name: "iPhone Duo open", width: 669, height: 867 },
  { name: "iPhone Duo open, in landscape", width: 951, height: 585 },
  { name: "iPhone Duo, two windows", width: 385, height: 571 },
  { name: "Android foldable, cover", width: 344, height: 882 },
  { name: "Android foldable, open", width: 884, height: 1104 },
  { name: "iPad mini", width: 744, height: 1133 },
  { name: "iPad in portrait", width: 820, height: 1180 },
  { name: "iPad in landscape", width: 1180, height: 820 },
];
