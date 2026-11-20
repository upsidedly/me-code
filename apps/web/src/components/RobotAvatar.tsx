import { useState, type CSSProperties } from "react";
import { useStableCallback } from "../hooks/useStableCallback";
import { observeIntersection } from "../lib/observeIntersection";
import { cn } from "../lib/utils";
import { useAvatarMotionAllowed } from "./AvatarImage";
import "./RobotAvatar.css";

export const robotShapes = [
  "pebble",
  "drop",
  "bloom",
  "pillow",
  "bean",
  "ripple",
  "comet",
] as const;

type RobotShape = (typeof robotShapes)[number];

const robotGeometry = {
  pebble: {
    shell:
      "M20 36C29 20 50 17 69 22c18 5 25 21 20 42-4 14-16 20-37 20-23 0-40-8-42-25-1-8 3-17 10-23Z",
    eyes: [
      [37, 51, 6, 8],
      [62, 51, 6, 8],
    ],
  },
  drop: {
    shell:
      "M24 47c9-13 9-26 24-34 6-3 11 0 12 7 2 14 18 21 24 35 10 22-8 33-30 33-23 0-41-9-39-24 1-6 4-11 9-17Z",
    eyes: [
      [40, 61, 6, 6],
      [61, 60, 6, 6],
    ],
  },
  bloom: {
    shell:
      "M17 45c-4-15 13-24 25-16 4-17 25-17 33 0 17-2 21 15 14 25 8 20-9 29-34 29-25 2-48-5-45-21 0-8 2-13 7-17Z",
    eyes: [
      [38, 56, 5.5, 8],
      [62, 56, 5.5, 8],
    ],
  },
  pillow: {
    shell:
      "M17 29c11 0 18 4 29 3 14-1 24-9 36-8 11 1 8 18 6 29-2 8 4 17-1 23-7 9-17 1-29 3-16 2-30 10-41 1-7-7-2-19-4-30-2-10-6-21 4-21Z",
    eyes: [
      [37, 55, 7, 6.5],
      [63, 52, 6, 7.5],
    ],
  },
  bean: {
    shell:
      "M9 49c2-15 19-23 34-19 11 3 13 12 22 12 10 0 17-8 23 0 11 14-1 32-18 36C45 85 5 73 9 49Z",
    eyes: [
      [33, 52, 7, 6],
      [57, 58, 7, 6],
    ],
  },
  ripple: {
    shell:
      "M19 53c-5-13-2-29 11-32 11-3 16 12 24 10 9-1 10-15 21-12 13 3 11 21 12 33 2 19-7 31-29 31-20 0-33-11-39-30Z",
    eyes: [
      [43, 54, 5.5, 7.5],
      [67, 53, 5.5, 7.5],
    ],
  },
  comet: {
    shell:
      "M14 48c9-17 31-17 49-22 15-4 20-15 25-11 6 5-1 17-1 29 3 20-13 37-39 39-22 2-40-8-39-23 0-4 2-8 5-12Z",
    eyes: [
      [34, 57, 6.5, 7],
      [59, 52, 6.5, 7],
    ],
  },
} as const satisfies Record<
  RobotShape,
  { shell: string; eyes: readonly (readonly [number, number, number, number])[] }
>;

export function RobotAvatar({
  shape,
  seed,
  hue,
  className,
  animated,
  portrait,
  thinking,
}: {
  shape: RobotShape;
  seed: number;
  hue: number;
  className: string;
  animated: boolean;
  portrait: boolean;
  thinking: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const motionAllowed = useAvatarMotionAllowed();
  const { shell, eyes } = robotGeometry[shape];
  const canMove = animated && motionAllowed;
  const attach = useStableCallback((element: HTMLSpanElement | null) => {
    if (!element) return;
    const area = element.closest<HTMLElement>(portrait ? '[role="dialog"]' : "button") ?? element;
    let returnTimer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      clearTimeout(returnTimer);
      delete element.dataset.following;
      delete element.dataset.settling;
      element.style.removeProperty("--avatar-target-x");
      element.style.removeProperty("--avatar-target-y");
      element.style.removeProperty("--avatar-lean");
    };
    const release = () => {
      if (!element.hasAttribute("data-following")) return;
      reset();
      element.dataset.settling = "";
      returnTimer = setTimeout(() => {
        delete element.dataset.settling;
      }, 600);
    };
    const aim = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !element.hasAttribute("data-moving")) return;
      clearTimeout(returnTimer);
      delete element.dataset.settling;
      const { left, top, width, height } = element.getBoundingClientRect();
      const x = Math.tanh((event.clientX - left - width / 2) / 108);
      const y = Math.tanh((event.clientY - top - height / 2) / 100);
      element.dataset.following = "";
      element.style.setProperty("--avatar-target-x", `${x * 4.5}%`);
      element.style.setProperty("--avatar-target-y", `${y * 3}%`);
      element.style.setProperty("--avatar-lean", `${x * 3.5}deg`);
    };
    area.addEventListener("pointerenter", aim);
    area.addEventListener("pointermove", aim);
    area.addEventListener("pointerleave", release);
    area.addEventListener("pointercancel", release);
    const observer = observeIntersection(element, (entry) => {
      if (!entry.isIntersecting) reset();
      setVisible(entry.isIntersecting);
    });
    return () => {
      observer();
      area.removeEventListener("pointerenter", aim);
      area.removeEventListener("pointermove", aim);
      area.removeEventListener("pointerleave", release);
      area.removeEventListener("pointercancel", release);
      reset();
    };
  });
  const moving = canMove && visible;
  return (
    <span
      key={`${portrait}:${shape}`}
      ref={canMove ? attach : undefined}
      aria-hidden="true"
      data-me-code-bot-avatar
      data-moving={moving || undefined}
      data-thinking={thinking || undefined}
      className={cn("relative inline-block", className)}
      style={
        {
          "--avatar-hue": hue,
          "--avatar-gaze-period": `${6 + (seed % 17) / 10}s`,
          "--avatar-blink-period": `${4.7 + ((seed >>> 5) % 21) / 10}s`,
          "--avatar-phase": `${-((seed >>> 10) % 45) / 10}s`,
        } as CSSProperties
      }
    >
      <span data-avatar-face className="pointer-events-none absolute inset-0">
        <svg viewBox="0 0 100 100" className="block size-full">
          <path d={shell} data-avatar-shell />
          <g data-avatar-gaze>
            <g data-avatar-wander>
              {eyes.map(([cx, cy, rx, ry]) => (
                <g key={cx} data-avatar-eye>
                  <ellipse data-avatar-blink cx={cx} cy={cy} rx={rx} ry={ry} />
                </g>
              ))}
            </g>
          </g>
        </svg>
      </span>
    </span>
  );
}
