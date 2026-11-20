import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { observeIntersection } from "../lib/observeIntersection";

function allowed() {
  return (
    document.visibilityState === "visible" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
function subscribe(onChange: () => void) {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  preference.addEventListener("change", onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    preference.removeEventListener("change", onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

export function useAvatarMotionAllowed() {
  return useSyncExternalStore(subscribe, allowed, () => false);
}

export function AvatarImage({
  stillSrc,
  animatedSrc,
  animated,
  className,
  style,
}: {
  stillSrc: string;
  animatedSrc: string;
  animated: boolean;
  className?: string | undefined;
  style?: CSSProperties;
}) {
  const [visible, setVisible] = useState(false);
  const canAnimate = useAvatarMotionAllowed();
  const ref = (element: HTMLImageElement | null) => {
    if (!element) return;
    return observeIntersection(element, (entry) => setVisible(entry.isIntersecting));
  };
  return (
    <img
      ref={ref}
      src={animated && visible && canAnimate ? animatedSrc : stillSrc}
      alt=""
      className={className}
      style={style}
      draggable={false}
    />
  );
}
