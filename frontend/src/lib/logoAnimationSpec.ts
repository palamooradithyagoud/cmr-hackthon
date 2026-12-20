export const LOGO_WIDTH = 858;
export const LOGO_HEIGHT = 758;
const ANIM_REF_DURATION = 3.45;
export const INTRO_DURATION = 1.65;

export type EasingName = "linear" | "easeIn" | "easeOut" | "easeInOut";
export type EasingCurve = EasingName | [number, number, number, number];

export interface PieceGeometry {
  id: "coral" | "lavender" | "mint";
  label: string;
  color: string;
  pathD: string;
  /** Tight bounding box [minX, minY, maxX, maxY] in the 858x758 assembled coordinate space */
  bbox: readonly [number, number, number, number];
  width: number;
  height: number;
}

export interface PieceIntroTimeline {
  times: number[];
  ease: EasingName[];
  x: number[];
  y: number[];
  scaleX: number[];
  scaleY: number[];
  /** Per-keyframe weight in [0, 1] controlling how viewport-cover boost applies to expanded states. */
  expandWeight: number[];
}

export interface GroupTrack<T = number> {
  times: number[];
  ease: EasingCurve[];
  values: T[];
}

const t = (seconds: number): number =>
  Number((seconds / ANIM_REF_DURATION).toFixed(6));

/**
 * Applies viewport-cover boost to expanded keyframes while preserving the
 * exact assembled, 97% overshoot, and 93% wind-up scales (weight = 0).
 */
export function applyExpandBoost(
  values: number[],
  weights: number[],
  expandBoost: number
): number[] {
  if (expandBoost <= 1) return values;
  return values.map((val, i) => {
    const w = weights[i] ?? 0;
    if (w <= 0) return val;
    const factor = w === 1 ? expandBoost : Math.pow(expandBoost, w);
    return Number((val * factor).toFixed(4));
  });
}

export const LOGO_PIECES: Record<PieceGeometry["id"], PieceGeometry> = {
  coral: {
    id: "coral",
    label: "Coral",
    color: "#FF827D",
    bbox: [0.02, 0.0, 506.23, 337.99],
    width: 506.21,
    height: 337.99,
    pathD:
      "M 336.68 337.99 C 294.09 306.17, 258.26 257.26, 201.31 252.99 C 138.60 249.15, 79.05 275.00, 18.15 285.39 L 0.44 225.47 L 102.56 202.25 C 134.20 196.30, 165.94 186.35, 190.74 164.92 L 86.95 139.43 L 105.75 79.94 L 223.55 107.56 L 256.05 5.58 L 324.83 21.51 L 298.28 110.74 C 331.20 105.80, 358.76 84.24, 382.87 62.15 L 454.54 0.00 L 481.29 21.51 L 506.23 43.82 C 468.88 77.52, 427.50 107.12, 393.41 144.21 C 375.90 167.44, 368.89 198.62, 376.31 227.06 L 400.39 306.74 L 336.68 337.99 Z",
  },
  lavender: {
    id: "lavender",
    label: "Lavender",
    color: "#BBA5FF",
    bbox: [482.04, 136.57, 858.0, 621.18],
    width: 375.96,
    height: 484.61,
    pathD:
      "M 694.22 620.64 L 669.54 540.94 C 661.47 515.73, 655.10 488.41, 636.10 468.60 C 596.66 425.44, 534.20 426.23, 482.22 410.31 L 482.74 346.57 C 535.50 331.04, 598.69 331.25, 637.69 286.83 C 669.97 243.02, 674.85 185.60, 695.02 136.57 L 763.51 152.01 L 738.94 233.44 C 729.13 262.58, 717.43 294.71, 730.06 325.18 L 806.51 260.35 L 858.00 303.55 L 771.15 378.44 L 857.91 453.33 L 806.51 497.16 L 731.66 431.95 C 726.33 435.93, 726.96 445.95, 725.28 452.53 L 725.28 476.44 L 738.35 521.85 L 763.69 604.71 L 694.22 620.64 Z",
  },
  mint: {
    id: "mint",
    label: "Mint",
    color: "#63EDD3",
    bbox: [0.0, 419.19, 506.23, 758.0],
    width: 506.23,
    height: 338.81,
    pathD:
      "M 456.13 758.00 L 384.46 696.46 L 347.83 666.32 L 325.53 654.72 L 312.79 649.94 C 308.34 649.17, 302.63 645.04, 298.64 647.73 L 325.09 735.37 L 257.05 752.11 C 248.80 736.43, 245.58 717.46, 240.21 700.31 L 223.60 649.94 L 105.75 676.85 L 86.82 617.46 L 139.19 605.24 L 164.68 599.19 C 172.99 596.68, 183.20 596.66, 190.16 591.98 C 166.21 570.46, 134.84 561.73, 104.16 555.31 L 0.00 531.41 L 18.15 472.07 L 105.75 492.10 C 136.22 498.07, 166.46 508.41, 198.12 504.75 C 256.11 501.03, 293.50 451.72, 336.68 419.19 L 400.92 451.74 L 376.32 531.41 C 369.17 560.61, 375.37 592.58, 395.61 615.07 C 411.04 634.45, 431.14 649.24, 449.76 665.26 L 506.23 714.65 L 456.13 758.00 Z",
  },
};

// Piece fly-in & assembly keyframes (0.00s -> 1.14s), then stay settled (1.14s -> 3.45s)
// so the assembled mark + ANGADI smoothly move to the top-left corner together.
export const PIECE_TIMELINES: Record<PieceGeometry["id"], PieceIntroTimeline> = {
  coral: {
    times: [t(0.0), t(0.28), t(0.43), t(0.96), t(1.07), t(3.45)],
    ease: ["easeOut", "linear", "easeInOut", "easeOut", "linear"],
    x: [-310, -84.69, -84.69, 3.36, 0, 0],
    y: [-335, -113.79, -113.79, 4.98, 0, 0],
    scaleX: [2.8, 8.074, 8.074, 0.97, 1, 1],
    scaleY: [3.8, 8.441, 8.441, 0.97, 1, 1],
    expandWeight: [1, 1, 1, 0, 0, 0],
  },
  lavender: {
    times: [t(0.0), t(0.04), t(0.3), t(0.445), t(1.0), t(1.105), t(3.45)],
    ease: ["linear", "easeOut", "linear", "easeInOut", "easeOut", "linear"],
    x: [330, 330, 83.56, 83.56, -6, 0, 0],
    y: [36, 36, 41.08, 41.08, 0, 0, 0],
    scaleX: [3.4, 3.4, 7.694, 7.694, 0.97, 1, 1],
    scaleY: [2.6, 2.6, 4.229, 4.229, 0.97, 1, 1],
    expandWeight: [1, 1, 1, 1, 0, 0, 0],
  },
  mint: {
    times: [t(0.0), t(0.075), t(0.32), t(0.46), t(1.04), t(1.14), t(3.45)],
    ease: ["linear", "easeOut", "linear", "easeInOut", "easeOut", "linear"],
    x: [-320, -320, -104.33, -104.33, 3.36, 0, 0],
    y: [343, 343, 149.16, 149.16, -4.98, 0, 0],
    scaleX: [3.2, 3.2, 6.299, 6.299, 0.97, 1, 1],
    scaleY: [3.3, 3.3, 4.245, 4.245, 0.97, 1, 1],
    expandWeight: [1, 1, 1, 1, 0, 0, 0],
  },
};

export const GROUP_TIMELINES: {
  x: GroupTrack<number>;
  y: GroupTrack<number>;
  scale: GroupTrack<number>;
  rotate: GroupTrack<number>;
} = {
  x: {
    times: [t(0.0), t(0.43), t(1.14), t(2.52), t(3.45)],
    ease: ["linear", "easeInOut", "linear", [0.22, 1, 0.36, 1]],
    values: [0, 0, -4, -4, 0],
  },
  y: {
    times: [t(0.0), t(0.43), t(1.14), t(2.52), t(3.45)],
    ease: ["linear", "easeInOut", "linear", [0.22, 1, 0.36, 1]],
    values: [0, 0, -10, -10, 0],
  },
  scale: {
    times: [t(0.0), t(1.22), t(1.57), t(2.06), t(2.42), t(3.45)],
    ease: ["linear", "easeInOut", "linear", "easeInOut", "linear"],
    values: [1, 1, 0.925, 0.925, 1, 1],
  },
  // Figma rotation -360deg corresponds to one full clockwise turn (+360deg in CSS).
  rotate: {
    times: [t(0.0), t(1.22), t(2.42), t(3.45)],
    ease: ["linear", "easeInOut", "linear"],
    values: [0, 0, 360, 360],
  },
};

export const DOCK_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const BRAND_REVEAL_TIME = 0.5;
export const BRAND_SETTLED_TIME = 0.72;
export const DOCK_START_TIME = 1.22;
export const DOCK_END_TIME = INTRO_DURATION;
