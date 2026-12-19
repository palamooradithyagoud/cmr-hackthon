"use client";

import { useEffect, useRef, useState } from "react";
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import {
  BRAND_REVEAL_TIME,
  BRAND_SETTLED_TIME,
  DOCK_EASE,
  DOCK_END_TIME,
  DOCK_START_TIME,
  GROUP_TIMELINES,
  INTRO_DURATION,
  LOGO_HEIGHT,
  LOGO_PIECES,
  LOGO_WIDTH,
  PIECE_TIMELINES,
  applyExpandBoost,
  type PieceGeometry,
} from "@/lib/logoAnimationSpec";

export interface AnimatedLogoMarkProps {
  /** Optional additional className on the outer container. */
  className?: string;
  /** Keep docked lockup vertically centered for the compact Sign In / Sign Up choice screen. */
  compactCenter?: boolean;
  /** Called with the docked header bottom Y offset (in px) so content below stays aligned. */
  onDockedBottomChange?: (bottomPx: number) => void;
  /** Called once the logo mark + ANGADI finish docking at the top-center. */
  onIntroComplete?: () => void;
}

interface StageMetrics {
  width: number;
  height: number;
  centerScale: number;
  expandBoost: number;
  textWidth: number;
  textHeight: number;
  ready: boolean;
}

const PIECE_ORDER: PieceGeometry["id"][] = ["coral", "lavender", "mint"];

const t = (seconds: number) => Number((seconds / INTRO_DURATION).toFixed(6));

export function AnimatedLogoMark({
  className = "",
  compactCenter = false,
  onDockedBottomChange,
  onIntroComplete,
}: AnimatedLogoMarkProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textMeasureRef = useRef<HTMLSpanElement>(null);
  const completedRef = useRef(false);
  const [introDone, setIntroDone] = useState(false);
  const [metrics, setMetrics] = useState<StageMetrics>({
    width: 390,
    height: 844,
    centerScale: 0.38,
    expandBoost: 2.3,
    textWidth: 196,
    textHeight: 36,
    ready: false,
  });
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateMetrics = () => {
      const { clientWidth, clientHeight } = el;
      if (clientWidth <= 0 || clientHeight <= 0) return;

      const centerScale = Math.min(
        1,
        (clientWidth * 0.84) / LOGO_WIDTH,
        (clientHeight * 0.54) / LOGO_HEIGHT
      );

      const needHeight = clientHeight / (LOGO_HEIGHT * centerScale);
      const needWidth = clientWidth / (LOGO_WIDTH * centerScale);
      const expandBoost = Number(
        Math.max(1.45, needHeight * 0.78, needWidth * 0.85).toFixed(3)
      );

      const textRect = textMeasureRef.current?.getBoundingClientRect();
      const textWidth = textRect && textRect.width > 0 ? textRect.width : 196;
      const textHeight = textRect && textRect.height > 0 ? textRect.height : 36;

      setMetrics((prev) => {
        // Lock initial animation metrics once ready so scrollbar or chrome changes never restart the intro.
        if (prev.ready) return prev;
        return {
          width: clientWidth,
          height: clientHeight,
          centerScale,
          expandBoost,
          textWidth,
          textHeight,
          ready: true,
        };
      });
    };

    updateMetrics();
    const observer = new ResizeObserver(updateMetrics);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const {
    width,
    height,
    centerScale,
    expandBoost,
    textWidth,
    textHeight,
    ready,
  } = metrics;

  const isMobile = width < 640;
  const baseFontSize = isMobile ? 36 : 46;
  const trailingTrack = baseFontSize * 0.22;

  // Center lockup: logo mark (exact 858:758 aspect ratio) with "ANGADI" directly underneath
  const centerMarkW = LOGO_WIDTH * centerScale;
  const centerMarkH = LOGO_HEIGHT * centerScale;
  const centerTextGap = isMobile ? 22 : 28;
  const totalCenterH = centerMarkH + centerTextGap + textHeight;

  const centerMarkX = (width - centerMarkW) / 2;
  const centerMarkY = (height - totalCenterH) / 2;

  const centerTextX = (width - textWidth) / 2 + trailingTrack / 2;
  const centerTextY = centerMarkY + centerMarkH + centerTextGap;

  // Top-center docked lockup: centered in the viewport for choice mode, shifted higher for forms
  const topMarkW = isMobile ? 84 : 100;
  const topScale = topMarkW / LOGO_WIDTH;
  const topMarkH = LOGO_HEIGHT * topScale;
  const topMarkX = (width - topMarkW) / 2;
  const formTopMarkY = isMobile
    ? Math.max(28, Math.min(76, Math.round((height - 640) / 2)))
    : Math.max(32, Math.min(88, Math.round((height - 680) / 2)));
  const choiceTopMarkY = Math.max(
    44,
    Math.round((height - (isMobile ? 380 : 410)) / 2)
  );
  const topMarkY = compactCenter ? choiceTopMarkY : formTopMarkY;

  const topTextScale = isMobile ? 20 / 36 : 24 / 46;
  const topTextGap = isMobile ? 12 : 14;
  const topTextX =
    (width - textWidth) / 2 + (trailingTrack * topTextScale) / 2;
  const topTextY =
    topMarkY +
    topMarkH +
    topTextGap +
    (textHeight * topTextScale) / 2 -
    textHeight / 2;
  const dockedBottom = topMarkY + topMarkH + topTextGap + textHeight * topTextScale;

  useEffect(() => {
    if (ready && onDockedBottomChange) {
      onDockedBottomChange(Math.round(dockedBottom));
    }
  }, [ready, dockedBottom, onDockedBottomChange]);

  useEffect(() => {
    if (ready && prefersReducedMotion && !completedRef.current) {
      completedRef.current = true;
      setIntroDone(true);
      onIntroComplete?.();
    }
  }, [ready, prefersReducedMotion, onIntroComplete]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={containerRef}
        className={`pointer-events-none relative overflow-hidden bg-transparent ${className}`}
        aria-label="ANGADI animated logo mark"
      >
        {/* Offscreen measurement span matching exact font size & tracking */}
        <span
          ref={textMeasureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap font-sans text-[36px] font-extrabold uppercase leading-[0.85] tracking-[0.22em] sm:text-[46px]"
        >
          ANGADI
        </span>

        {ready && (
          <>
            {/* Logo mark wrapper: centered through spin, then glides smoothly to top-center */}
            <motion.div
              className="absolute left-0 top-0 origin-top-left bg-transparent will-change-transform"
              style={{
                width: LOGO_WIDTH,
                height: LOGO_HEIGHT,
              }}
              initial={
                prefersReducedMotion
                  ? { x: topMarkX, y: topMarkY, scale: topScale }
                  : { x: centerMarkX, y: centerMarkY, scale: centerScale }
              }
              animate={
                prefersReducedMotion || introDone
                  ? { x: topMarkX, y: topMarkY, scale: topScale }
                  : {
                      x: [centerMarkX, centerMarkX, topMarkX],
                      y: [centerMarkY, centerMarkY, topMarkY],
                      scale: [centerScale, centerScale, topScale],
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : introDone
                    ? { duration: 0.36, ease: DOCK_EASE }
                    : {
                        duration: INTRO_DURATION,
                        times: [0, t(DOCK_START_TIME), t(DOCK_END_TIME)],
                        ease: ["linear", DOCK_EASE],
                      }
              }
              onAnimationComplete={() => {
                if (!completedRef.current) {
                  completedRef.current = true;
                  setIntroDone(true);
                  onIntroComplete?.();
                }
              }}
            >
              {/* Group position layer */}
              <motion.div
                className="relative h-full w-full bg-transparent"
                initial={
                  prefersReducedMotion
                    ? { x: 0, y: 0 }
                    : {
                        x: GROUP_TIMELINES.x.values[0],
                        y: GROUP_TIMELINES.y.values[0],
                      }
                }
                animate={
                  prefersReducedMotion
                    ? { x: 0, y: 0 }
                    : {
                        x: GROUP_TIMELINES.x.values,
                        y: GROUP_TIMELINES.y.values,
                      }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: INTRO_DURATION,
                        times: GROUP_TIMELINES.x.times,
                        ease: GROUP_TIMELINES.x.ease,
                      }
                }
              >
                {/* Group scale layer (pivoted around assembled mark center 429, 379) */}
                <motion.div
                  className="relative h-full w-full bg-transparent"
                  style={{ transformOrigin: "50% 50%" }}
                  initial={
                    prefersReducedMotion
                      ? { scale: 1 }
                      : { scale: GROUP_TIMELINES.scale.values[0] }
                  }
                  animate={
                    prefersReducedMotion
                      ? { scale: 1 }
                      : { scale: GROUP_TIMELINES.scale.values }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          duration: INTRO_DURATION,
                          times: GROUP_TIMELINES.scale.times,
                          ease: GROUP_TIMELINES.scale.ease,
                        }
                  }
                >
                  {/* Group spin layer (pivoted around assembled mark center 429, 379) */}
                  <motion.div
                    className="relative h-full w-full bg-transparent"
                    style={{ transformOrigin: "50% 50%" }}
                    initial={
                      prefersReducedMotion
                        ? { rotate: 0 }
                        : { rotate: GROUP_TIMELINES.rotate.values[0] }
                    }
                    animate={
                      prefersReducedMotion
                        ? { rotate: 0 }
                        : { rotate: GROUP_TIMELINES.rotate.values }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            duration: INTRO_DURATION,
                            times: GROUP_TIMELINES.rotate.times,
                            ease: GROUP_TIMELINES.rotate.ease,
                          }
                    }
                  >
                    {PIECE_ORDER.map((id) => {
                      const piece = LOGO_PIECES[id];
                      const timeline = PIECE_TIMELINES[id];
                      const [minX, minY] = piece.bbox;
                      const scaleXTrack = applyExpandBoost(
                        timeline.scaleX,
                        timeline.expandWeight,
                        expandBoost
                      );
                      const scaleYTrack = applyExpandBoost(
                        timeline.scaleY,
                        timeline.expandWeight,
                        expandBoost
                      );

                      return (
                        <motion.div
                          key={id}
                          className="absolute bg-transparent will-change-transform"
                          style={{
                            left: minX,
                            top: minY,
                            width: piece.width,
                            height: piece.height,
                            transformOrigin: "50% 50%",
                          }}
                          initial={
                            prefersReducedMotion
                              ? { x: 0, y: 0, scaleX: 1, scaleY: 1 }
                              : {
                                  x: timeline.x[0],
                                  y: timeline.y[0],
                                  scaleX: scaleXTrack[0],
                                  scaleY: scaleYTrack[0],
                                }
                          }
                          animate={
                            prefersReducedMotion
                              ? { x: 0, y: 0, scaleX: 1, scaleY: 1 }
                              : {
                                  x: timeline.x,
                                  y: timeline.y,
                                  scaleX: scaleXTrack,
                                  scaleY: scaleYTrack,
                                }
                          }
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                  duration: INTRO_DURATION,
                                  times: timeline.times,
                                  ease: timeline.ease,
                                }
                          }
                        >
                          <svg
                            width={piece.width}
                            height={piece.height}
                            viewBox={`${minX} ${minY} ${piece.width} ${piece.height}`}
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            className="block h-full w-full overflow-visible"
                          >
                            <path d={piece.pathD} fill={piece.color} />
                          </svg>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                </motion.div>
              </motion.div>
            </motion.div>

            {/* Brand wordmark: reveals beneath the mark, then stays underneath as both move to top-center */}
            <motion.span
              className="absolute left-0 top-0 select-none whitespace-nowrap font-sans text-[36px] font-extrabold uppercase leading-[0.85] tracking-[0.22em] text-neutral-900 will-change-transform sm:text-[46px]"
              style={{ transformOrigin: "50% 50%" }}
              initial={
                prefersReducedMotion
                  ? {
                      opacity: 1,
                      x: topTextX,
                      y: topTextY,
                      scale: topTextScale,
                    }
                  : {
                      opacity: 0,
                      x: centerTextX,
                      y: centerTextY + 14,
                      scale: 0.92,
                    }
              }
              animate={
                prefersReducedMotion || introDone
                  ? {
                      opacity: 1,
                      x: topTextX,
                      y: topTextY,
                      scale: topTextScale,
                    }
                  : {
                      opacity: [0, 0, 1, 1, 1],
                      x: [
                        centerTextX,
                        centerTextX,
                        centerTextX,
                        centerTextX,
                        topTextX,
                      ],
                      y: [
                        centerTextY + 14,
                        centerTextY + 14,
                        centerTextY,
                        centerTextY,
                        topTextY,
                      ],
                      scale: [0.92, 0.92, 1, 1, topTextScale],
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : introDone
                    ? { duration: 0.36, ease: DOCK_EASE }
                    : {
                        duration: INTRO_DURATION,
                        times: [
                          0,
                          t(BRAND_REVEAL_TIME),
                          t(BRAND_SETTLED_TIME),
                          t(DOCK_START_TIME),
                          t(DOCK_END_TIME),
                        ],
                        ease: [
                          "linear",
                          [0.22, 1, 0.36, 1],
                          "linear",
                          DOCK_EASE,
                        ],
                      }
              }
            >
              ANGADI
            </motion.span>
          </>
        )}
      </div>
    </MotionConfig>
  );
}
