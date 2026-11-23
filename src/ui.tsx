import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, setAiAsker, type Source } from "./api";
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
    bell: (
      <>
        <path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4Z" />
        <path d="M10 21h4" />
      </>
    ),
    send: <path d="M21 3 3 10l7 3 3 8ZM10 13l11-10" />,
    // 톱니바퀴: 이전 아이콘은 해(sun)처럼 보여 설정으로 인식되지 않았다 (UT U2)
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      </>
    ),
    // 꾸로와 돌아보기 전용: 쪽지(send)와 같은 아이콘을 쓰면 헷갈린다 (UT U3)
    spark: (
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8ZM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7Z" />
    ),
    sliders: (
      <>
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="8" cy="17" r="2" />
      </>
    ),
    plus: <path d="M12 4v16M4 12h16" />,
    palette: (
      <>
        <path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a4 4 0 0 0 4-4c0-5-4.5-10-9-10Z" />
        <circle cx="8" cy="11" r="1" />
        <circle cx="12" cy="7" r="1" />
        <circle cx="16" cy="10" r="1" />
      </>
    ),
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
    file: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
        <path d="M14 3v5h5M9 13h6M9 17h6" />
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
    trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="m4 7 8 6 8-6" />
      </>
    ),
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
export function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            type="button"
            role="radio"
            aria-checked={value === o.value}
            key={o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
// 감정 칩 (교수 면담 U25·U26): 기록의 최소 정보 단위
export const MOODS = [
  "뿌듯해요",
  "재밌어요",
  "힘들어요",
  "막막해요",
  "아쉬워요",
];
// 프리셋 칩 + 줄 끝 '+' 로 직접 입력(12자 이하), 여러 개 선택
function ChipPicker({
  label,
  presets,
  value,
  onChange,
  max,
}: {
  label: string;
  presets: string[];
  value: string[];
  onChange: (v: string[]) => void;
  max: number;
}) {
  const [adding, setAdding] = useState(false),
    [draft, setDraft] = useState("");
  const full = value.length >= max;
  function add() {
    const t = draft.trim();
    if (t && !value.includes(t) && !full) onChange([...value, t]);
    setDraft("");
    setAdding(false);
  }
  return (
    <div className="field">
      <span className="field-label">
        {label} <small>({max}개까지)</small>
      </span>
      <div className="mood-chips" role="group" aria-label={label}>
        {[...presets, ...value.filter((v) => !presets.includes(v))].map((m) => {
          const on = value.includes(m);
          return (
            <button
              type="button"
              aria-pressed={on}
              key={m}
              disabled={!on && full}
              onClick={() =>
                onChange(on ? value.filter((v) => v !== m) : [...value, m])
              }
            >
              {m}
            </button>
          );
        })}
        {adding ? (
          <input
            className="chip-input"
            autoFocus
            aria-label={`${label} 직접 입력`}
            value={draft}
            maxLength={12}
            placeholder="직접 입력"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              } else if (e.key === "Escape") {
                setDraft("");
                setAdding(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="chip-add"
            aria-label={`${label} 직접 입력해서 추가`}
            disabled={full}
            onClick={() => setAdding(true)}
          >
            +
          </button>
        )}
      </div>
    </div>
  );
}
export function MoodPicker({
  value,
  onChange,
  label = "어떤 기분을 느꼈어?",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  label?: string;
}) {
  return (
    <ChipPicker
      label={label}
      presets={MOODS}
      value={value}
      onChange={onChange}
      max={5}
    />
  );
}
// 역량 칩 ("무엇을 배운 것 같아?"): 선택 사항, 최대 5개
export const SKILLS = [
  "문제 해결 능력",
  "협업 능력",
  "의사소통 능력",
  "창의적 사고",
  "자기 관리",
  "끈기",
];
export function SkillPicker({
  value,
  onChange,
  label = "무엇을 배운 것 같아?",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  label?: string;
}) {
  return (
    <ChipPicker
      label={label}
      presets={SKILLS}
      value={value}
      onChange={onChange}
      max={5}
    />
  );
}
export function Sheet({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
export function AiConsentHost() {
  const [answer, setAnswer] = useState<((v: boolean) => void) | null>(null);
  useEffect(() => {
    setAiAsker(() => new Promise<boolean>((r) => setAnswer(() => r)));
    return () => setAiAsker();
  }, []);
  if (!answer) return null;
  const done = (v: boolean) => {
    answer(v);
    setAnswer(null);
  };
  return (
    <Sheet onClose={() => done(false)}>
      <div className="ai-consent">
        <strong>AI로 질문과 편지를 만들까요?</strong>
        <ul>
          <li>
            <b>무엇이 가나요</b> 고른 기록의 글·제목·활동일과 꾸로와 나눈 대화
            글만 가요. 사진과 파일은 가지 않아요.
          </li>
          <li>
            <b>누가 보나요</b> 답을 만드는 외부 AI 서비스로만 가요. 다른
            사용자에게는 보이지 않아요.
          </li>
          <li>
            <b>보관은요</b> AI 서비스에는 저장·학습에 쓰지 않도록 요청해요.
            꾸로는 AI에 보낸 글을 따로 저장하지 않고, 만들어진 질문·편지만 내
            계정에 남아요.
          </li>
        </ul>
        <p className="helper">
          동의는 설정의 '질문과 알림'에서 언제든 바꿀 수 있어요. 동의하지 않아도
          직접 쓰는 기능은 그대로 써요.
        </p>
        <Button onClick={() => done(true)}>동의하고 계속하기</Button>
        <Button secondary onClick={() => done(false)}>
          AI 없이 직접 할래요
        </Button>
      </div>
    </Sheet>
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
      <img src="/design/kkuro-pose-e.svg" alt="" />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
// 아이콘 옆에 글자를 붙인 헤더·카드 버튼 (UT U2·U3)
export function LabeledIcon({
  icon,
  label,
  onClick,
  art,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  art?: string; // 아이콘 대신 보이는 그림 (새 소식 표시)
}) {
  return (
    <button className="icon-button labeled" onClick={onClick}>
      {art ? (
        <img className="labeled-art" src={art} alt="" />
      ) : (
        <Icon name={icon} size={20} />
      )}
      <span>{label}</span>
    </button>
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
