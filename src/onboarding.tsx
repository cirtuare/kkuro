import { useEffect, useRef, useState } from "react";

export function OnboardingFarewell({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      className="onboarding-farewell"
      role="dialog"
      aria-modal="true"
      aria-label="꾸로의 마무리 인사"
      tabIndex={0}
      onClick={onDismiss}
      onKeyDown={(event) => {
        if (["Enter", " ", "Escape"].includes(event.key)) {
          event.preventDefault();
          onDismiss();
        }
      }}
    >
      <section className="kkuro-guide farewell-guide" role="status">
        <img src="/design/kkuro-pose-a.svg" alt="" />
        <p>{message}</p>
      </section>
    </div>
  );
}

type SpotlightProps = {
  selector: string;
  targetElement?: HTMLElement;
  message: string;
  required?: boolean;
  placement?: "auto" | "right-top" | "answer";
  scrollAlignment?: "upper-middle";
  onClose?: () => void;
  advanceOnClick?: boolean;
  onAdvance?: () => void | Promise<void>;
  advanceOnTargetClick?: boolean;
  dismissOnGuideClick?: boolean;
};

export function GuidedSpotlight({
  selector,
  targetElement,
  message,
  required = false,
  placement = "auto",
  scrollAlignment,
  onClose,
  advanceOnClick = false,
  onAdvance,
  advanceOnTargetClick = false,
  dismissOnGuideClick = false,
}: SpotlightProps) {
  const [rect, setRect] = useState<DOMRect>();
  const [cornerRadius, setCornerRadius] = useState(16);
  const [tip, setTip] = useState({ left: 16, top: 16, above: false });
  const advancing = useRef(false);
  // 안내 대상 안의 입력칸에 글자를 치는 동안은 어둡게 가리지 않는다 (키보드가 올라오면 좌표가 어긋나 엉뚱한 곳을 비춘다)
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const sync = () => {
      const el = document.activeElement;
      const t = targetElement ?? document.querySelector<HTMLElement>(selector);
      setTyping(
        !!t &&
          el instanceof HTMLElement &&
          t.contains(el) &&
          el.matches(
            "textarea, input:not([type=file], [type=radio], [type=checkbox], [type=button], [type=submit])",
          ),
      );
    };
    const later = () => window.setTimeout(sync, 0);
    sync();
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", later);
    };
  }, [selector, targetElement]);
  useEffect(() => {
    let target: HTMLElement | null = null;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    let initialScrollDone = false;
    const measure = () => {
      const next =
        targetElement ?? document.querySelector<HTMLElement>(selector);
      if (!next || !next.isConnected) {
        setRect(undefined);
        return;
      }
      if (next !== target) {
        if (target) target.removeAttribute("data-spotlight-active");
        target = next;
        initialScrollDone = false;
        target.setAttribute("data-spotlight-active", "true");
        // 대상 안의 입력칸에 이미 글자를 치는 중이면 포커스를 빼앗지 않는다
        if (!next.contains(document.activeElement))
          target.focus({ preventScroll: true });
        observer?.disconnect();
        observer = new ResizeObserver(() => schedule());
        observer.observe(target);
      }
      const bounds = next.getBoundingClientRect();
      if (!bounds.width || !bounds.height) {
        setRect(undefined);
        return;
      }
      const padX = 2;
      const padY = 2;
      const headerElement = document.querySelector<HTMLElement>(
        ".screen .page-header",
      );
      const header = headerElement?.getBoundingClientRect();
      const targetIsInHeader = !!headerElement?.contains(next);
      // 시트는 헤더·하단 탭 위에 덮여 뜨므로 그 안의 대상은 두 영역과 겹쳐도 잘라내지 않는다
      const aboveChrome = !!next.closest(".sheet-backdrop");
      const headerOverlapsTarget =
        !!header &&
        !targetIsInHeader &&
        !aboveChrome &&
        bounds.left - padX < window.innerWidth &&
        bounds.right + padX > 0 &&
        bounds.top - padY < header.bottom &&
        bounds.bottom + padY > header.top;
      const safeTop = headerOverlapsTarget ? header!.bottom + 8 : padY;
      const menuElement = document.querySelector<HTMLElement>(".main-nav");
      const menu = menuElement?.getBoundingClientRect();
      const targetIsInMenu = !!menuElement?.contains(next);
      const menuOverlapsTarget =
        !!menu &&
        !targetIsInMenu &&
        !aboveChrome &&
        bounds.left - padX < menu.right &&
        bounds.right + padX > menu.left &&
        bounds.top - padY < menu.bottom &&
        bounds.bottom + padY > menu.top;
      const safeBottom = menuOverlapsTarget
        ? Math.max(padY, menu!.top - 8)
        : window.innerHeight - padY;
      const safeHeight = safeBottom - safeTop;
      const canFit =
        bounds.width + padX * 2 <= window.innerWidth &&
        bounds.height + padY * 2 <= safeHeight;
      const needsPositioning =
        scrollAlignment === "upper-middle" ||
        bounds.top < safeTop ||
        bounds.bottom > safeBottom ||
        bounds.left < padX ||
        bounds.right > window.innerWidth - padX;
      if (!initialScrollDone && canFit && needsPositioning) {
        const maxScrollX = Math.max(
          0,
          document.documentElement.scrollWidth - window.innerWidth,
        );
        const maxScrollY = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        const left =
          bounds.left < padX || bounds.right > window.innerWidth - padX
            ? Math.min(
                maxScrollX,
                Math.max(
                  0,
                  window.scrollX +
                    bounds.left -
                    (window.innerWidth - bounds.width) / 2,
                ),
              )
            : window.scrollX;
        const desiredTop =
          scrollAlignment === "upper-middle"
            ? safeTop + safeHeight * 0.42
            : safeTop + (safeHeight - bounds.height) / 2;
        const top = Math.min(
          maxScrollY,
          Math.max(
            0,
            window.scrollY + bounds.top + bounds.height / 2 - desiredTop,
          ),
        );
        initialScrollDone = true;
        if (left !== window.scrollX || top !== window.scrollY) {
          window.scrollTo({ left, top, behavior: "auto" });
          schedule();
          return;
        }
      } else if (!initialScrollDone) {
        initialScrollDone = true;
      }
      const x = Math.max(0, bounds.left - padX);
      const y = Math.max(safeTop, bounds.top - padY);
      const right = Math.min(window.innerWidth, bounds.right + padX);
      const bottom = Math.min(safeBottom, bounds.bottom + padY);
      const w = Math.max(0, right - x);
      const h = Math.max(0, bottom - y);
      if (!w || !h) {
        setRect(undefined);
        return;
      }
      const targetRadius =
        Number.parseFloat(getComputedStyle(next).borderTopLeftRadius) || 0;
      setCornerRadius(
        Math.min(
          w / 2,
          h / 2,
          targetRadius + Math.min(padX, padY, targetRadius),
        ),
      );
      setRect(new DOMRect(x, y, w, h));
      const above = y + h + 174 > window.innerHeight;
      const guideHeight =
        document.querySelector<HTMLElement>(".kkuro-guide")?.offsetHeight ??
        100;
      let answerTop = y + 12;
      if (placement === "answer") {
        const buddyBottom =
          document
            .querySelector<HTMLElement>(".messages .buddy")
            ?.getBoundingClientRect().bottom ?? y;
        const messageBottom = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".message-list.thread .message",
          ),
        ).reduce((bottom, item) => {
          const bounds = item.getBoundingClientRect();
          return bounds.bottom > 0 && bounds.top < window.innerHeight
            ? Math.max(bottom, bounds.bottom)
            : bottom;
        }, buddyBottom);
        const nextContentTop =
          document
            .querySelector<HTMLElement>(".chat-next .record-card")
            ?.getBoundingClientRect().top ??
          document
            .querySelector<HTMLElement>(".current-question")
            ?.getBoundingClientRect().top ??
          window.innerHeight;
        const gapStart = Math.max(buddyBottom, messageBottom) + 12;
        const gapEnd = Math.min(
          window.innerHeight - guideHeight - 12,
          nextContentTop - guideHeight - 12,
        );
        answerTop =
          gapEnd >= gapStart
            ? gapStart + (gapEnd - gapStart) / 2
            : Math.max(
                12,
                Math.min(
                  window.innerHeight * 0.32,
                  window.innerHeight - guideHeight - 12,
                ),
              );
      }
      setTip(
        placement === "right-top"
          ? {
              left: Math.max(
                12,
                Math.min(x - 322 - 12, window.innerWidth - 322),
              ),
              top: Math.max(12, y + 12),
              above: false,
            }
          : placement === "answer"
            ? {
                left: Math.max(
                  12,
                  Math.min(x + w - 322, window.innerWidth - 322),
                ),
                top: Math.max(12, answerTop),
                above: false,
              }
            : {
                left: Math.min(
                  Math.max(12, x + w / 2 - 155),
                  window.innerWidth - 322,
                ),
                top: above
                  ? Math.max(12, y - 164)
                  : Math.min(y + h + 16, window.innerHeight - 164),
                above,
              },
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const initial = window.setTimeout(schedule, 0);
    const mutation = new MutationObserver(schedule);
    mutation.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-onboarding-target"],
    });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    // 아이폰은 키보드가 열리고 닫혀도 window resize 가 오지 않아 visualViewport 로 다시 잰다
    const vv = window.visualViewport;
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    const trapTab = (event: KeyboardEvent) => {
      if (!required || event.key !== "Tab") return;
      event.preventDefault();
      document
        .querySelector<HTMLElement>(selector)
        ?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", trapTab, true);
    return () => {
      window.clearTimeout(initial);
      cancelAnimationFrame(frame);
      mutation.disconnect();
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      window.removeEventListener("keydown", trapTab, true);
      target?.removeAttribute("data-spotlight-active");
    };
  }, [placement, scrollAlignment, selector, targetElement]);

  useEffect(() => {
    if (!advanceOnClick || !onAdvance) return;
    const advance = (event: MouseEvent) => {
      const target =
        targetElement ?? document.querySelector<HTMLElement>(selector);
      if (
        target &&
        event.target instanceof Node &&
        target.contains(event.target)
      ) {
        if (advanceOnTargetClick && !advancing.current) {
          advancing.current = true;
          void Promise.resolve(onAdvance()).finally(() => {
            advancing.current = false;
          });
        }
        return;
      }
      if (advancing.current) return;
      advancing.current = true;
      const focused = document.activeElement;
      if (target && focused instanceof HTMLElement && target.contains(focused))
        focused.blur();
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void Promise.resolve(onAdvance()).finally(() => {
        advancing.current = false;
      });
    };
    window.addEventListener("click", advance, true);
    return () => window.removeEventListener("click", advance, true);
  }, [
    advanceOnClick,
    advanceOnTargetClick,
    onAdvance,
    selector,
    targetElement,
  ]);

  if (typing) return null;
  const x = rect?.left ?? 0;
  const y = rect?.top ?? 0;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const radius = rect
    ? Math.min(cornerRadius, rect.width / 2, rect.height / 2)
    : 0;
  const maskPath = rect
    ? `M 0 0 H ${viewportWidth} V ${viewportHeight} H 0 Z M ${x + radius} ${y} H ${rect.right - radius} Q ${rect.right} ${y} ${rect.right} ${y + radius} V ${rect.bottom - radius} Q ${rect.right} ${rect.bottom} ${rect.right - radius} ${rect.bottom} H ${x + radius} Q ${x} ${rect.bottom} ${x} ${rect.bottom - radius} V ${y + radius} Q ${x} ${y} ${x + radius} ${y} Z`
    : "";
  return (
    <div
      className={`spotlight ${required ? "required" : "optional"}`}
      role="dialog"
      aria-modal={required}
      aria-label="꾸로 온보딩"
    >
      {rect ? (
        <>
          <svg
            className="spotlight-scrim"
            width={viewportWidth}
            height={viewportHeight}
            viewBox={`0 0 ${viewportWidth} ${viewportHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={maskPath} fillRule="evenodd" />
          </svg>
          <div
            className="spotlight-ring"
            style={{
              left: x,
              top: y,
              width: rect.width,
              height: rect.height,
              borderRadius: radius,
            }}
            aria-hidden="true"
          />
        </>
      ) : (
        <div className="spotlight-mask full" />
      )}
      <section
        className={`kkuro-guide ${dismissOnGuideClick ? "dismiss-on-click" : ""}`}
        style={{ left: tip.left, top: tip.top }}
        role={dismissOnGuideClick ? "button" : "status"}
        tabIndex={dismissOnGuideClick ? 0 : undefined}
        aria-label={dismissOnGuideClick ? `${message} 안내 닫기` : undefined}
        aria-live={dismissOnGuideClick ? undefined : "polite"}
        onClick={dismissOnGuideClick ? onClose : undefined}
        onKeyDown={
          dismissOnGuideClick
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onClose?.();
                }
              }
            : undefined
        }
      >
        <img src="/design/kkuro-pose-a.svg" alt="" />
        <p>{message}</p>
        {(advanceOnClick || dismissOnGuideClick) && (
          <small className="guide-click-hint">클릭해서 넘어가기 &gt;&gt;</small>
        )}
        {!required && onClose && (
          <button
            type="button"
            className="guide-close"
            aria-label="안내 닫기"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </section>
    </div>
  );
}

export function ContextualGuide({
  seen,
  pageKey,
  onDismiss,
}: {
  seen: string[];
  pageKey: string;
  onDismiss: (id: string) => void;
}) {
  const [guide, setGuide] = useState<{
    id: string;
    message: string;
    target: HTMLElement;
  }>();
  useEffect(() => {
    const find = () => {
      const target = Array.from(
        document.querySelectorAll<HTMLElement>("[data-guide-id]"),
      ).find((el) => {
        const id = el.dataset.guideId;
        const bounds = el.getBoundingClientRect();
        return (
          !!id &&
          !seen.includes(id) &&
          bounds.width > 0 &&
          bounds.height > 0 &&
          getComputedStyle(el).visibility !== "hidden"
        );
      });
      setGuide(
        target?.dataset.guideId && target.dataset.guideMessage
          ? {
              id: target.dataset.guideId,
              message: target.dataset.guideMessage,
              target,
            }
          : undefined,
      );
    };
    const timer = window.setTimeout(find, 0);
    const observer = new MutationObserver(find);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-guide-id", "data-guide-message"],
    });
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [seen, pageKey]);
  if (!guide) return null;
  return (
    <GuidedSpotlight
      selector={`[data-guide-id="${guide.id}"]`}
      targetElement={guide.target}
      message={guide.message}
      placement={guide.id === "record-edit" ? "right-top" : "auto"}
      advanceOnClick
      advanceOnTargetClick
      onAdvance={() => onDismiss(guide.id)}
    />
  );
}
