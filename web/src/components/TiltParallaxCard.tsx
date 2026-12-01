import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

interface TiltParallaxCardProps {
  children: ReactNode;
  className?: string;
  cardTilt?: number;
  bgShift?: number;
  contentShift?: number;
  disabled?: boolean;
  cardId?: string;
}

interface TiltState {
  rx: number;
  ry: number;
  bgX: number;
  bgY: number;
  contentX: number;
  contentY: number;
  hovered: boolean;
}

const REST_STATE: TiltState = {
  rx: 0,
  ry: 0,
  bgX: 0,
  bgY: 0,
  contentX: 0,
  contentY: 0,
  hovered: false,
};

export function TiltParallaxCard({
  children,
  className,
  cardTilt = 22,
  bgShift = 28,
  contentShift = 16,
  disabled = false,
  cardId,
}: TiltParallaxCardProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const [tilt, setTilt] = useState<TiltState>(REST_STATE);

  function clearResetTimer() {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      clearResetTimer();
    };
  }, []);

  function updateFromPointer(e: PointerEvent<HTMLDivElement>) {
    if (disabled || e.pointerType === "touch") return;
    clearResetTimer();
    const el = outerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const percentX = Math.max(
      -0.5,
      Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5)
    );
    const percentY = Math.max(
      -0.5,
      Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5)
    );

    setTilt({
      ry: percentX * cardTilt,
      rx: percentY * -cardTilt,
      bgX: percentX * -bgShift,
      bgY: percentY * -bgShift,
      contentX: percentX * contentShift,
      contentY: percentY * contentShift,
      hovered: true,
    });
  }

  function handlePointerLeave(e: PointerEvent<HTMLDivElement>) {
    if (disabled || e.pointerType === "touch") return;
    clearResetTimer();
    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = null;
      setTilt(REST_STATE);
    }, 350);
  }

  const wrapTransition = tilt.hovered
    ? "transform 0.6s cubic-bezier(0.23, 1, 0.32, 1), box-shadow 1s cubic-bezier(0.23, 1, 0.32, 1)"
    : "transform 0.45s cubic-bezier(0.445, 0.05, 0.55, 0.95), box-shadow 0.45s cubic-bezier(0.445, 0.05, 0.55, 0.95)";

  const layerTransition = tilt.hovered
    ? "transform 0.6s cubic-bezier(0.23, 1, 0.32, 1)"
    : "transform 0.45s cubic-bezier(0.445, 0.05, 0.55, 0.95)";

  return (
    <div
      ref={outerRef}
      data-tilt-card={cardId}
      onPointerEnter={updateFromPointer}
      onPointerMove={updateFromPointer}
      onPointerLeave={handlePointerLeave}
      className={cn("relative rounded-2xl", className)}
      style={{
        perspective: "800px",
        transformStyle: "preserve-3d",
      }}
    >
      <div
        data-tilt-wrap
        className={cn(
          "relative overflow-hidden rounded-2xl",
          "shadow-[0_20px_44px_-14px_rgba(15,23,42,0.26)] dark:shadow-[0_24px_54px_-14px_rgba(0,0,0,0.62)]",
          tilt.hovered &&
            "shadow-[0_34px_72px_-12px_rgba(15,23,42,0.42)] dark:shadow-[0_36px_78px_-12px_rgba(0,0,0,0.82)]"
        )}
        style={{
          transform: disabled
            ? "none"
            : `rotateY(${tilt.ry.toFixed(2)}deg) rotateX(${tilt.rx.toFixed(2)}deg)`,
          transition: wrapTransition,
          willChange: disabled ? "auto" : "transform",
        }}
      >
        {/* Camada profunda em contra-movimento (inspirada em ue-3d-content-card-img) */}
        <div
          data-tilt-bg
          aria-hidden="true"
          className="pointer-events-none absolute -inset-6 z-0"
          style={{
            transform: disabled
              ? "none"
              : `translate3d(${tilt.bgX.toFixed(2)}px, ${tilt.bgY.toFixed(2)}px, 0)`,
            transition: layerTransition,
            background:
              "radial-gradient(circle 280px at 26% 18%, rgba(255,255,255,0.45), rgba(255,255,255,0) 70%), radial-gradient(circle 320px at 80% 88%, rgba(56,189,248,0.16), rgba(56,189,248,0) 70%)",
          }}
        />

        {/* Conteudo principal em parallax sutil na direcao do ponteiro */}
        <div
          data-tilt-content
          className="relative z-10"
          style={{
            transform: disabled
              ? "none"
              : `translate3d(${tilt.contentX.toFixed(2)}px, ${tilt.contentY.toFixed(2)}px, 0)`,
            transition: layerTransition,
            willChange: disabled ? "auto" : "transform",
          }}
        >
          {children}
        </div>

        {/* Moldura luminosa interna que intensifica no hover */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-[7px] z-20 rounded-[12px] border transition-[border-color,opacity] duration-500",
            tilt.hovered
              ? "border-white/75 opacity-100 dark:border-white/35"
              : "border-white/35 opacity-60 dark:border-white/12"
          )}
        />
      </div>
    </div>
  );
}
