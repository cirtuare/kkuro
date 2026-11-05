import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Source } from "./api";
export function go(path: string) {
  if (!window.dispatchEvent(new Event("before-navigate", { cancelable: true })))
    return;
  history.pushState({}, "", path);
  window.dispatchEvent(
    new PopStateEvent("popstate", { state: { navigationConfirmed: true } }),
  );
  window.scrollTo(0, 0);
}
export function usePath() {
  const [path, set] = useState(location.pathname + location.search);
  useEffect(() => {
    let current = location.pathname + location.search;
    const update = (e: PopStateEvent) => {
      if (
        !e.state?.navigationConfirmed &&
        !window.dispatchEvent(
          new Event("before-navigate", { cancelable: true }),
        )
      ) {
        history.pushState({}, "", current);
        return;
      }
      current = location.pathname + location.search;
      set(current);
    };
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return path;
}
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const lastPath = useRef(path);
  useEffect(() => {
    let live = true;
    setError("");
    if (lastPath.current !== path) {
      setData(undefined);
      lastPath.current = path;
    }
    api<T>(path)
      .then((x) => {
        if (live) setData(x);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [path, version]);
  return { data, error, reload: () => setVersion((v) => v + 1), setData };
}
export function usePaged<T = any>(path: string) {
  const { data, error, reload, setData } = useLoad<{
    items: T[];
    nextCursor: string | null;
  }>(path);
  const [busy, setBusy] = useState(false),
    [moreError, setMoreError] = useState("");
  const activePath = useRef(path);
  activePath.current = path;
  async function more() {
    if (!data?.nextCursor || busy) return;
    setBusy(true);
    setMoreError("");
    try {
      const next = await api(
        path +
          (path.includes("?") ? "&" : "?") +
          "cursor=" +
          encodeURIComponent(data.nextCursor),
      );
      if (activePath.current === path)
        setData({ ...next, items: [...data.items, ...next.items] });
    } catch (e) {
      setMoreError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { data, error: error || moreError, reload, more, busy };
}
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    home: (
      <>
        <path d="m3 10 9-7 9 7v11H3Z" />
        <path d="M9 21v-8h6v8" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <ellipse cx="12" cy="12" rx="4" ry="9" />
        <path d="M3 12h18" />
      </>
    ),
    folder: <path d="M3 5h7l2 3h9v12H3Z" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </>
    ),
    chat: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
    plus: <path d="M12 4v16M4 12h16" />,
    back: <path d="m15 5-7 7 7 7" />,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8" cy="8" r="1" />
        <path d="m3 17 5-5 4 4 4-6 5 7" />
      </>
    ),
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    link: (
      <>
        <path d="m9 15 6-6m-5-3 2-2a5 5 0 0 1 7 7l-2 2m-3 5-2 2a5 5 0 0 1-7-7l2-2" />
      </>
    ),
    edit: (
      <>
        <path d="m15 4 5 5-11 11H4v-5Z" />
        <path d="m13 6 5 5" />
      </>
    ),
    close: <path d="m5 5 14 14M5 19 19 5" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.plus}
    </svg>
  );
}
export function Button({
  children,
  onClick,
  secondary = false,
  disabled = false,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  secondary?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${secondary ? "button secondary" : "button"} ${className}`}
    >
      {children}
    </button>
  );
}
export function ErrorBox({ message }: { message?: string }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <img src="/kkuro.svg" alt="" />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Loading() {
  return (
    <p className="loading" role="status">
      기록을 불러오고 있어요…
    </p>
  );
}
export function Header({
  title,
  back,
  children,
}: {
  title: string;
  back?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {back && (
          <button
            className="icon-button"
            aria-label="뒤로 가기"
            onClick={() => go(back)}
          >
            <Icon name="back" />
          </button>
        )}
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  );
}
export const sourceTitle = (s: Source) =>
  s.title ||
  s.caption?.split("\n")[0] ||
  s.text?.slice(0, 50) ||
  "사진으로 남긴 순간";
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(
    new Date(date),
  );
