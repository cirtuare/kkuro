import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  api,
  ApiError,
  upload,
  type User,
  type Source,
  type Tag,
  type OnboardingState,
} from "./api";
import {
  go,
  usePath,
  useLoad,
  usePaged,
  Icon,
  Button,
  ErrorBox,
  Empty,
  Loading,
  Header,
  LabeledIcon,
  MoodPicker,
  SkillPicker,
  MOODS,
  sourceTitle,
  dateLabel,
  AiConsentHost,
} from "./ui";
import {
  SourceExtras,
  Inbox,
  HumanChat,
  Invitations,
  UserSearch,
  RecordCard,
} from "./community";
import {
  Preferences,
  Safety,
  Notifications,
  ProfilePhoto,
  CloseAccount,
} from "./settings";
import { Letters, LetterPage, EvidencePage } from "./writing";
import { Archive } from "./library";
import { ProjectPage } from "./projects";
import {
  ContextualGuide,
  GuidedSpotlight,
  OnboardingFarewell,
} from "./onboarding";
import "./style.css";

function Login({ onLogin }: { onLogin: (u: User | null) => void }) {
  const { data: config, error: configError } = useLoad<any>("/auth/config");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [client, setClient] = useState<SupabaseClient>();
  const authClient = useRef<SupabaseClient | null>(null);
  const callbackStarted = useRef(false);
  // 계정이 있으면 로그인, 없으면 가입 (카카오와 UT 이메일 로그인이 같이 쓴다)
  async function loginOrSignup(accountProof: string) {
    try {
      return await api("/auth/login", "POST", { accountProof });
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== "ACCOUNT_NOT_FOUND")
        throw err;
      return api("/auth/signup", "POST", { accountProof });
    }
  }
  useEffect(() => {
    if (!config?.configured) return;
    authClient.current ??= createClient(
      config.supabaseUrl,
      config.supabaseKey,
      {
        auth: {
          flowType: "pkce",
          persistSession: true,
          storage: window.sessionStorage,
          storageKey: "kkuro-oauth",
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    setClient(authClient.current);
  }, [config]);
  useEffect(() => {
    if (
      !client ||
      location.pathname !== "/auth/callback" ||
      callbackStarted.current
    )
      return;
    callbackStarted.current = true;
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    history.replaceState({}, "", "/auth/callback");
    if (!code || params.has("error")) {
      sessionStorage.removeItem("kkuro-close-account");
      setError("카카오 로그인을 완료하지 못했어요. 다시 시도해주세요.");
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        const { data, error: authError } =
          await client.auth.exchangeCodeForSession(code);
        if (authError || !data.session)
          throw Error(
            "로그인 시간이 지났거나 연결이 끊겼어요. 다시 시도해주세요.",
          );
        const accountProof = data.session.access_token;
        const closing = sessionStorage.getItem("kkuro-close-account");
        if (closing) {
          const intent = JSON.parse(closing);
          if (Date.now() - intent.at > 10 * 60000)
            throw Error(
              "탈퇴 확인 시간이 지났어요. 설정에서 다시 시작해주세요.",
            );
          await api("/me", "DELETE", { accountProof, confirm: true });
          onLogin(null);
          return;
        }
        const result = await loginOrSignup(accountProof);
        onLogin(result.user);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        sessionStorage.removeItem("kkuro-close-account");
        // The app keeps its own HttpOnly session; discard the temporary OAuth session.
        await client.auth.signOut({ scope: "local" }).catch(() => undefined);
        for (const key of Object.keys(sessionStorage))
          if (key === "kkuro-oauth" || key.startsWith("kkuro-oauth-"))
            sessionStorage.removeItem(key);
        setBusy(false);
      }
    })();
  }, [client, onLogin]);
  // UT 참가자 계정: 이메일·비밀번호로 Supabase 로그인 → 같은 증명 흐름. 서버가 표식 있는 계정만 받는다.
  async function utLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!client) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { data, error: authError } = await client.auth.signInWithPassword({
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
      });
      if (authError || !data.session)
        throw Error("이메일이나 비밀번호를 확인해주세요.");
      const result = await loginOrSignup(data.session.access_token);
      onLogin(result.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      // 앱은 자체 HttpOnly 세션을 쓰므로 임시 Supabase 세션은 버린다 (카카오 경로와 같다)
      await client.auth.signOut({ scope: "local" }).catch(() => undefined);
      for (const key of Object.keys(sessionStorage))
        if (key === "kkuro-oauth" || key.startsWith("kkuro-oauth-"))
          sessionStorage.removeItem(key);
      setBusy(false);
    }
  }
  async function kakaoLogin() {
    if (!client) return;
    setBusy(true);
    setError("");
    try {
      const { error: authError } = await client.auth.signInWithOAuth({
        provider: "kakao",
        options: {
          redirectTo: location.origin + "/auth/callback",
          // Supabase's `scopes` appends to Kakao defaults; override `scope` to request no profile fields.
          queryParams: { scope: "" },
        },
      });
      if (authError) throw authError;
    } catch {
      setError("카카오 로그인에 연결하지 못했어요. 다시 시도해주세요.");
      setBusy(false);
    }
  }
  async function demo() {
    setBusy(true);
    try {
      const r = await api("/dev/session", "POST", {});
      onLogin(r.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <section className="login-story">
        <a className="wordmark" href="/">
          꾸로<span>KKURO</span>
        </a>
        <div>
          <h1>
            작은 기록이 모여,
            <br />
            나를 보여주는
            <br />
            이야기가 되도록.
          </h1>
          <p>꾸로와 함께 나의 성장 기록을 작성하자.</p>
        </div>
        <img
          src="/design/kkuro-pose-a.svg"
          className="login-mascot"
          alt="기록을 함께 돌아보는 친구 꾸로"
        />
      </section>
      <section className="login-form">
        <img src="/design/kkuro-pose-a.svg" className="small-mascot" alt="" />
        <p>카카오 계정으로 나의 기록을 시작해요.</p>
        <ErrorBox message={error || configError} />
        <Button
          className="kakao-login"
          onClick={kakaoLogin}
          disabled={busy || !client}
        >
          <img src="/kakao.svg" alt="" />
          {busy ? "잠시만 기다려주세요" : "카카오 로그인"}
        </Button>
        {config && !config.configured && (
          <p className="helper" role="status">
            카카오 로그인을 준비하고 있어요. 조금만 기다려주세요.
          </p>
        )}
        {config?.utEmailLogin && (
          <form className="ut-login" onSubmit={utLogin}>
            <p>UT 참가자 계정으로 시작</p>
            <input
              name="email"
              type="email"
              autoComplete="username"
              placeholder="이메일"
              aria-label="UT 계정 이메일"
              required
            />
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="비밀번호"
              aria-label="UT 계정 비밀번호"
              required
            />
            <Button secondary type="submit" disabled={busy || !client}>
              UT 계정으로 로그인
            </Button>
          </form>
        )}
        {config?.devAuth && (
          <div className="demo-entry">
            <p>먼저 꾸로를 둘러보고 싶다면</p>
            <Button secondary onClick={demo} disabled={busy}>
              체험 계정으로 시작하기 <Icon name="arrow" size={18} />
            </Button>
          </div>
        )}
        <p className="privacy-note">
          기록은 기본적으로 나에게만 보여요.
          <br />
          친구를 초대하면 그 기록만 함께 볼 수 있어요.
        </p>
      </section>
    </main>
  );
}

function SourceCard({
  source,
  onboardingTarget = false,
}: {
  source: Source;
  onboardingTarget?: boolean;
}) {
  const open = () =>
    go(`/${source.kind === "artifact" ? "artifacts" : "records"}/${source.id}`);
  const photo = source.assets?.find((a) => a.mimeType.startsWith("image/"));
  const title = sourceTitle(source);
  const body = source.caption?.includes("\n")
    ? source.caption.split("\n").slice(1).join("\n")
    : "";
  const nickname = source.author?.nickname ?? "나의 기록";
  const moodText = (source.moods?.length ? source.moods : [source.mood])
    .filter(Boolean)
    .join(", ");
  return (
    <article className="record-card">
      <div className="record-meta">
        <span className="avatar">
          {source.author?.profileImageUrl ? (
            <img src={source.author.profileImageUrl} alt="" />
          ) : (
            nickname.slice(0, 1)
          )}
        </span>
        <strong>{nickname}</strong>
        <span>
          {source.kind === "artifact" ? "결과물 · " : "과정 기록 · "}
          {dateLabel(source.activityDate)}
          {source.visibility === "participants"
            ? " · 친구와 보기"
            : " · 나만 보기"}
          {moodText ? ` · ${moodText}` : ""}
        </span>
      </div>
      <button
        className="record-open"
        onClick={open}
        aria-label={`${title} 열기`}
      >
        {photo ? (
          <img className="record-photo" src={photo.url} alt={title} />
        ) : (
          <div className="artifact-cover">
            <span>PROJECT / ARCHIVE</span>
            <h2>{title}</h2>
            <Icon name="link" size={32} />
          </div>
        )}
      </button>
      <div className="post-actions">
        <button className="icon-button" aria-label="댓글·반응" onClick={open}>
          <Icon name="chat" size={20} />
        </button>
        {source.kind !== "artifact" && !source.reflectionDone && (
          <LabeledIcon
            icon="spark"
            label="이 기록 돌아보기"
            onboardingTarget={onboardingTarget ? "reflect" : undefined}
            onClick={() => go(`/messages?record=${source.id}`)}
          />
        )}
      </div>
      <p className="record-copy">
        <strong className="record-title">{title}</strong>
        {body}
      </p>
      {!!source.tags?.length && (
        <div className="tag-row">
          {source.tags.map((t) => (
            <span className="tag" key={t.id}>
              {t.name}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
// 프로젝트별 돌아보기 대시보드 (교수 면담 U31): 쌓인 기록을 한눈에
function Feed() {
  const [tagId, setTagId] = useState("");
  const [kinds, setKinds] = useState("");
  const { data: projectTags } = useLoad<any>("/tags?limit=100");
  const filter = new URLSearchParams({
    ...(kinds ? { kinds } : {}),
    ...(tagId ? { tagIds: tagId } : {}),
  }).toString();
  const { data, error, reload } = useLoad<{
    items: Source[];
    nextCursor: string | null;
  }>(`/feed${filter ? "?" + filter : ""}`);
  const [extra, setExtra] = useState<Source[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [moreError, setMoreError] = useState("");
  async function more() {
    try {
      const r = await api(
        `/feed?${filter}${filter ? "&" : ""}cursor=${encodeURIComponent(cursor ?? data?.nextCursor ?? "")}`,
      );
      setExtra((a) => [...a, ...r.items]);
      setCursor(r.nextCursor);
    } catch (e) {
      setMoreError((e as Error).message);
    }
  }
  function pick(id: string, kind = kinds) {
    setTagId(id);
    setKinds(kind);
    setExtra([]);
    setCursor(undefined);
  }
  const shown = [...(data?.items ?? []), ...extra];
  return (
    <>
      <Header title="꾸로">
        <div className="header-actions">
          <LabeledIcon
            icon="bell"
            label="알림"
            onClick={() => go("/notifications")}
          />
        </div>
      </Header>
      <main className="page-content feed">
        <div className="chips kind-chips" role="group" aria-label="기록 종류">
          {[
            ["", "전체"],
            ["record", "과정 기록"],
            ["artifact", "결과물"],
          ].map(([k, name]) => (
            <button
              key={k}
              className={`chip ${kinds === k ? "active" : ""}`}
              aria-pressed={kinds === k}
              onClick={() => pick(tagId, k)}
            >
              {name}
            </button>
          ))}
        </div>
        <div
          className="chips tag-chips"
          role="group"
          aria-label="프로젝트 태그"
        >
          {[
            { id: "", name: "모든 프로젝트" },
            // 종료한 프로젝트는 칩에서 뺀다 (기록은 '모든 프로젝트'에 그대로 보인다)
            ...(projectTags?.items ?? []).filter((t: Tag) => !t.ended),
          ].map((t: Tag) => (
            <button
              key={t.id}
              className={`chip ${tagId === t.id ? "active" : ""}`}
              aria-pressed={tagId === t.id}
              onClick={() => pick(t.id)}
            >
              {t.name}
            </button>
          ))}
        </div>
        <button
          className="quick-post"
          data-onboarding-target="start-record"
          onClick={() => go("/records/new")}
        >
          <Icon name="plus" /> 오늘 기억에 남았던 순간은?
        </button>
        <ErrorBox message={error || moreError} />
        {error && (
          <Button secondary onClick={reload}>
            다시 불러오기
          </Button>
        )}
        {!data && !error ? (
          <Loading />
        ) : shown.length ? (
          shown.map((s) => <SourceCard key={s.id} source={s} />)
        ) : (
          <Empty title="오늘 프로젝트 활동 중 기억에 남는 순간이 있었어?">
            완벽한 문장보다 사진 한 장이면 충분해.
          </Empty>
        )}
        {(cursor === undefined ? data?.nextCursor : cursor) && (
          <Button secondary onClick={more}>
            기록 더 보기
          </Button>
        )}
      </main>
    </>
  );
}

function SourceForm({
  kind: kindProp,
  sourceId,
  onboarding,
  onOnboardingChange,
  onOnboardingReload,
  onTutorialNotice,
}: {
  kind: "record" | "artifact";
  sourceId?: string;
  onboarding?: OnboardingState;
  onOnboardingChange?: (state: OnboardingState) => void;
  onOnboardingReload?: () => Promise<OnboardingState | undefined>;
  onTutorialNotice?: (message: string) => void;
}) {
  // 새 입력은 라디오로 종류를 고른다. 수정 화면·튜토리얼은 종류 고정
  const tutorial =
    !!onboarding?.enabled && onboarding.status === "active" && !sourceId;
  const [kind, setKind] = useState<"record" | "artifact">(() =>
    !sourceId &&
    !tutorial &&
    (kindProp === "artifact" ||
      new URLSearchParams(location.search).get("type") === "artifact")
      ? "artifact"
      : sourceId
        ? kindProp
        : "record",
  );
  const [source, setSource] = useState<Source>();
  const [caption, setCaption] = useState("");
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [activityDate, setDate] = useState(
    new Date().toLocaleDateString("en-CA"),
  );
  // 프로젝트 화면의 + 로 들어오면 그 프로젝트 태그를 미리 붙인다
  const [tagIds, setTagIds] = useState<string[]>(() => {
    const t = new URLSearchParams(location.search).get("tag");
    return t ? [t] : [];
  });
  const [friends, setFriends] = useState<{ id: string; nickname: string }[]>(
    [],
  );
  const [remove, setRemove] = useState(false);
  const [moods, setMoods] = useState<string[]>(() => {
    const m = new URLSearchParams(location.search).get("mood") ?? "";
    return MOODS.includes(m) ? [m] : [];
  });
  const [skills, setSkills] = useState<string[]>([]);
  const [sourceRecordIds, setSourceRecordIds] = useState<string[]>([]);
  const [linkNote, setLinkNote] = useState("");
  const linkedRecords = usePaged<Source>("/me/records");
  const [files, setFiles] = useState<File[]>([]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [keepUploads, setKeepUploads] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const { data: tags } = useLoad<{ items: Tag[] }>("/tags");
  const plural = kind === "record" ? "records" : "artifacts";
  const guided =
    !!onboarding?.enabled &&
    onboarding.status === "active" &&
    kind === "record" &&
    !sourceId;
  useEffect(() => {
    if (guided && onboarding.step === "start")
      void api<OnboardingState>("/me/onboarding", "PATCH", {
        action: "stage",
        step: "photo",
      }).then(onOnboardingChange);
  }, [guided, onboarding?.step, onOnboardingChange]);
  useEffect(() => {
    if (
      guided &&
      onboarding.uploadId &&
      !keepUploads.includes(onboarding.uploadId)
    )
      setKeepUploads([onboarding.uploadId]);
  }, [guided, onboarding?.uploadId]);
  // 저장 단계에서 새로고침하면 고른 기분이 사라져 저장도 기분 선택도 막힌다 → 기분 단계로 되돌린다
  useEffect(() => {
    if (guided && onboarding.step === "save" && !moods.length)
      void api<OnboardingState>("/me/onboarding", "PATCH", {
        action: "stage",
        step: "mood",
      })
        .then(onOnboardingChange)
        .catch(() => {});
  }, [guided, onboarding?.step, moods.length, onOnboardingChange]);
  useEffect(() => {
    if (sourceId)
      api(`/${plural}/${sourceId}`)
        .then((r) => {
          const s = r[kind];
          setSource(s);
          setCaption(s.caption ?? "");
          setTitle(s.title ?? "");
          setLink(s.url ?? "");
          setDate(s.activityDate);
          setTagIds(s.tagIds);
          setKeepUploads(s.uploadIds);
          setMoods(s.moods?.length ? s.moods : s.mood ? [s.mood] : []);
          setFriends(r.participants ?? []);
          setSkills(s.skills ?? []);
          setSourceRecordIds(s.sourceRecordIds ?? []);
        })
        .catch((e) => setError(e.message));
  }, [sourceId, kind, plural]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviewUrls(urls);
    return () => urls.forEach(URL.revokeObjectURL);
  }, [files]);
  async function erase() {
    setBusy(true);
    try {
      await api(`/${plural}/${sourceId}`, "DELETE");
      go("/library");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sourceId && !source) return;
    if (kind === "record" && !sourceId && !moods.length) {
      setError(
        "지금 기분을 하나 이상 골라줘. 나중에 이 기록이 왜 남았는지 떠올리기 쉬워져.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const uploadIds = [...keepUploads];
      for (let i = 0; i < files.length; i++) {
        setProgress(`사진과 파일 올리는 중 ${i + 1}/${files.length}`);
        uploadIds.push(
          await upload(
            files[i],
            kind === "record" ? "record_photo" : "artifact",
          ),
        );
      }
      setProgress("기록 저장 중");
      const body = {
        caption,
        ...(kind === "record"
          ? { moods, skills, friendIds: friends.map((f) => f.id) }
          : {}),
        title,
        url: link,
        activityDate,
        ...(kind === "artifact" ? { sourceRecordIds } : {}),
        tagIds,
        uploadIds,
      };
      let requestBody: Record<string, unknown> = body;
      if (guided) {
        const current = (await onOnboardingReload?.()) ?? onboarding;
        if (current?.step === "reflect" && current.recordId) {
          onOnboardingChange?.(current);
          go(`/records/${current.recordId}`, { force: true });
          return;
        }
        let attemptId = current?.attemptId;
        if (!attemptId) {
          attemptId = crypto.randomUUID();
          const prepared = await api<OnboardingState>(
            "/me/onboarding",
            "PATCH",
            {
              action: "prepareRecord",
              attemptId,
            },
          );
          onOnboardingChange?.(prepared);
        }
        requestBody = { ...body, onboardingAttemptId: attemptId };
      }
      const r = await api(
        `/${plural}${sourceId ? "/" + sourceId : ""}`,
        sourceId ? "PATCH" : "POST",
        requestBody,
      );
      if (guided && r.onboarding) onOnboardingChange?.(r.onboarding);
      go(`/${plural}/${r[kind].id}`, { force: guided });
    } catch (e) {
      setError((e as Error).message);
      if (guided)
        onTutorialNotice?.(
          `기록을 저장하지 못했어. ${(e as Error).message} 다시 시도해줘.`,
        );
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  // 종료된 프로젝트는 고를 수 없다 (이미 붙어 있는 건 그대로 보인다)
  const pickable = (tags?.items ?? []).filter(
    (t) => !t.ended || tagIds.includes(t.id),
  );
  return (
    <>
      <Header
        title={
          kind === "record"
            ? sourceId
              ? "기록 수정"
              : "기록 남기기"
            : sourceId
              ? "결과물 수정"
              : "결과물 추가"
        }
        back={sourceId ? `/${plural}/${sourceId}` : "/library"}
      />
      <main className="page-content">
        <form className="source-form" onSubmit={submit}>
          {!sourceId && (
            <fieldset className="kind-radio" role="radiogroup">
              <legend>기록 종류</legend>
              {(
                [
                  ["record", "과정 기록", "활동하는 순간의 사진과 생각"],
                  ["artifact", "결과물", "과제로 만든 파일·링크"],
                ] as const
              ).map(([k, name, hint]) => (
                <label key={k}>
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={kind === k}
                    disabled={tutorial || busy}
                    onChange={() => {
                      setKind(k);
                      // 과정 기록은 PDF를 받지 않는다
                      if (k === "record")
                        setFiles((x) =>
                          x.filter((f) => f.type.startsWith("image/")),
                        );
                    }}
                  />
                  <span>
                    <strong>{name}</strong>
                    <small>{hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <label
            className="upload-zone"
            tabIndex={guided && onboarding?.step === "photo" ? -1 : undefined}
            data-guide-id={
              kind === "artifact" && !guided ? "artifact" : undefined
            }
            data-guide-message={
              kind === "artifact" && !guided
                ? "사진이나 PDF를 파일·링크 결과물로 모아둘 수 있어. 필요한 과정 기록도 연결해봐!"
                : undefined
            }
            data-onboarding-target={
              guided && onboarding?.step === "photo" ? "photo" : undefined
            }
          >
            <Icon name={kind === "record" ? "image" : "file"} size={32} />
            <strong>
              {kind === "record"
                ? "어떤 순간이었는지 알려줘"
                : "결과물 파일 추가"}
            </strong>
            <span>
              {kind === "record" ? "JPG, PNG, WebP" : "사진 또는 PDF"} · 파일당
              10MB까지 · {files.length + keepUploads.length}/10
            </span>
            <input
              type="file"
              disabled={busy}
              accept={
                kind === "record"
                  ? "image/jpeg,image/png,image/webp"
                  : "image/jpeg,image/png,image/webp,application/pdf"
              }
              multiple
              onChange={async (e) => {
                const next = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (guided && onboarding?.step === "photo") {
                  const photo = next[0];
                  if (!photo) return;
                  setBusy(true);
                  setError("");
                  setProgress("사진 올리는 중");
                  try {
                    const uploadId = await upload(photo, "record_photo");
                    setKeepUploads([uploadId]);
                    const state = await api<OnboardingState>(
                      "/me/onboarding",
                      "PATCH",
                      { action: "stage", step: "mood", uploadId },
                    );
                    onOnboardingChange?.(state);
                    onTutorialNotice?.("");
                  } catch (e) {
                    setError((e as Error).message);
                    onTutorialNotice?.(
                      `사진을 올리지 못했어. ${(e as Error).message} 다시 골라줘.`,
                    );
                  } finally {
                    setBusy(false);
                    setProgress("");
                  }
                  return;
                }
                // 선택을 누적한다 (같은 이름·크기는 한 번만, 총 10개까지)
                const room = 10 - keepUploads.length - files.length;
                const fresh = next.filter(
                  (n) =>
                    !files.some((f) => f.name === n.name && f.size === n.size),
                );
                setError(
                  fresh.length > room
                    ? "파일은 10개까지 선택할 수 있어요."
                    : "",
                );
                setFiles([...files, ...fresh.slice(0, Math.max(room, 0))]);
              }}
            />
          </label>
          {(files.length > 0 || keepUploads.length > 0) && (
            <div className="upload-previews">
              {source?.assets
                .filter((a) => keepUploads.includes(a.id))
                .map((a) => (
                  <div key={a.id}>
                    {a.mimeType.startsWith("image/") ? (
                      <img src={a.url} alt={a.filename} />
                    ) : (
                      <span>{a.filename}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`${a.filename} 제외`}
                      onClick={() =>
                        setKeepUploads((ids) => ids.filter((i) => i !== a.id))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
              {files.map((f, i) => (
                <div key={f.name + i}>
                  {f.type.startsWith("image/") ? (
                    <img src={previewUrls[i]} alt={f.name} />
                  ) : (
                    <span>{f.name}</span>
                  )}
                  <button
                    type="button"
                    aria-label={`${f.name} 제외`}
                    onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          {guided && onboarding?.uploadId && !files.length && (
            <p className="helper" role="status">
              사진을 준비했어. 이제 그때의 기분을 골라줘.
            </p>
          )}
          {kind === "record" && (
            <div
              tabIndex={guided && onboarding?.step === "mood" ? -1 : undefined}
              role="group"
              aria-label="기분 선택"
              data-onboarding-target={
                guided && onboarding?.step === "mood" ? "mood" : undefined
              }
            >
              <MoodPicker
                value={moods}
                onChange={(value) => {
                  setMoods(value);
                  if (guided && value.length && onboarding?.step === "mood")
                    void api<OnboardingState>("/me/onboarding", "PATCH", {
                      action: "stage",
                      step: "save",
                    })
                      .then(onOnboardingChange)
                      .catch((e) => {
                        setError((e as Error).message);
                        onTutorialNotice?.(
                          `기분 선택을 저장하지 못했어. ${(e as Error).message}`,
                        );
                      });
                }}
              />
            </div>
          )}
          {kind === "record" && (
            <div
              tabIndex={-1}
              data-onboarding-target={
                guided &&
                onboarding?.step === "save" &&
                onboarding.recordGuideIndex === 0
                  ? "record-skills"
                  : undefined
              }
            >
              <SkillPicker
                value={skills}
                onChange={(value) => {
                  setSkills(value);
                  if (
                    guided &&
                    onboarding?.step === "save" &&
                    onboarding.recordGuideIndex === 0 &&
                    value.length > skills.length
                  )
                    void api<OnboardingState>("/me/onboarding", "PATCH", {
                      action: "recordGuide",
                      index: 1,
                    })
                      .then(onOnboardingChange)
                      .catch((e) => {
                        setError((e as Error).message);
                        onTutorialNotice?.(
                          `역량 선택을 저장하지 못했어. ${(e as Error).message} 다시 골라줘.`,
                        );
                      });
                }}
              />
            </div>
          )}
          {kind === "artifact" && (
            <>
              <label>
                제목
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="결과물에 이름을 붙여줘"
                  required
                  maxLength={200}
                />
              </label>
              <label>
                <span className="label-line">
                  결과물 링크 <span className="optional">선택</span>
                </span>
                <input
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://"
                />
              </label>
            </>
          )}
          <label
            tabIndex={
              guided &&
              onboarding?.step === "save" &&
              onboarding.recordGuideIndex === 1
                ? -1
                : undefined
            }
            data-onboarding-target={
              guided &&
              onboarding?.step === "save" &&
              onboarding.recordGuideIndex === 1
                ? "record-caption"
                : undefined
            }
          >
            {kind === "record" ? "한 줄 설명" : "결과물 이야기"}{" "}
            <span className="optional">선택</span>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={
                kind === "record"
                  ? "어떤 순간이었어? 짧게 적어도 괜찮아."
                  : "이 결과물을 짧게 소개해줘."
              }
              rows={2}
              maxLength={5000}
            />
          </label>
          <fieldset
            tabIndex={-1}
            data-onboarding-target={
              guided &&
              onboarding?.step === "save" &&
              onboarding.recordGuideIndex === 2
                ? "record-project"
                : undefined
            }
          >
            <legend>프로젝트 태그</legend>
            <div className="tag-row">
              {pickable.map((t) => (
                <button
                  type="button"
                  className={`tag toggle ${tagIds.includes(t.id) ? "selected" : ""}`}
                  aria-pressed={tagIds.includes(t.id)}
                  key={t.id}
                  onClick={() =>
                    setTagIds((x) => (x.includes(t.id) ? [] : [t.id]))
                  }
                >
                  {t.name}
                </button>
              ))}
            </div>
            {tags && !pickable.length && (
              <p className="helper">
                프로젝트 관리에서 프로젝트를 먼저 만들어줘.
              </p>
            )}
          </fieldset>
          {kind === "record" && (
            <fieldset
              className="friend-tag"
              tabIndex={-1}
              data-onboarding-target={
                guided &&
                onboarding?.step === "save" &&
                onboarding.recordGuideIndex === 3
                  ? "record-friends"
                  : undefined
              }
            >
              <legend>친구 태그</legend>
              {!!friends.length && (
                <div className="tag-row">
                  {friends.map((f) => (
                    <span className="tag friend-chip" key={f.id}>
                      {f.nickname}
                      <button
                        type="button"
                        aria-label={`${f.nickname} 태그 해제`}
                        onClick={() =>
                          setFriends((x) => x.filter((y) => y.id !== f.id))
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <UserSearch
                label="태그할 친구 찾기"
                action="태그"
                exclude={friends.map((f) => f.id)}
                onSelect={async (u) =>
                  setFriends((x) =>
                    x.some((y) => y.id === u.id)
                      ? x
                      : [...x, { id: u.id, nickname: u.nickname }],
                  )
                }
              />
              <p className="helper">
                태그한 친구에게 DM으로 기록이 전해져요. 태그한 친구만 볼 수
                있어요.
              </p>
            </fieldset>
          )}
          <div className="form-columns">
            <label>
              활동일
              <input
                type="date"
                value={activityDate}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </label>
          </div>
          {kind === "artifact" && (
            <fieldset className="check-list">
              <legend>관련 과정 기록</legend>
              {linkedRecords.data?.items.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={sourceRecordIds.includes(r.id)}
                    onChange={(e) =>
                      setSourceRecordIds(
                        e.target.checked
                          ? [...sourceRecordIds, r.id]
                          : sourceRecordIds.filter((x) => x !== r.id),
                      )
                    }
                  />
                  {sourceTitle(r)}
                </label>
              ))}
              {linkedRecords.data?.nextCursor && (
                <Button secondary onClick={linkedRecords.more}>
                  과정 기록 더 보기
                </Button>
              )}
              <p className="helper">
                연결한 기록에 함께한 친구가 이 결과물도 함께 볼 수 있어요.
              </p>
            </fieldset>
          )}
          {kind === "artifact" && link && (
            <>
              <Button
                secondary
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const p = await api("/link-previews", "POST", {
                      url: link,
                    });
                    if (p.title && !title) setTitle(p.title);
                    setLinkNote(
                      p.title
                        ? `링크 제목: ${p.title}`
                        : "미리보기를 불러오지 못했어요. 제목을 직접 입력해 저장할 수 있어요.",
                    );
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                링크 제목 가져오기
              </Button>
              <p className="helper" role="status">
                {linkNote}
              </p>
            </>
          )}
          <ErrorBox message={error} />
          <Button
            type="submit"
            disabled={busy || (!!sourceId && !source)}
            onboardingTarget={
              guided &&
              onboarding?.step === "save" &&
              (onboarding.recordGuideIndex ?? 4) >= 4
                ? "save"
                : undefined
            }
          >
            {busy ? progress : "기록에 저장하기"}{" "}
            <Icon name="check" size={18} />
          </Button>
          {sourceId &&
            (remove ? (
              <div className="confirm-box">
                <p>
                  기록을 삭제하면 이 기록으로 만든 편지와 회고에서도 사용할 수
                  없어요.
                </p>
                <div className="button-row">
                  <Button secondary onClick={() => setRemove(false)}>
                    취소
                  </Button>
                  <Button disabled={busy} onClick={erase}>
                    삭제하기
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="text-button danger"
                onClick={() => setRemove(true)}
              >
                기록 삭제
              </button>
            ))}
        </form>
      </main>
    </>
  );
}
function Detail({
  kind,
  sourceId,
  user,
  onboarding,
}: {
  kind: string;
  sourceId: string;
  user: User;
  onboarding?: OnboardingState;
}) {
  const plural = kind === "record" ? "records" : "artifacts";
  const { data, error, reload } = useLoad<any>(`/${plural}/${sourceId}`);
  const s: Source | undefined = data?.[kind];
  return (
    <>
      <Header
        title={kind === "record" ? "기록 상세" : "결과물 상세"}
        back="/library"
      >
        {s?.ownerId === user.id && (
          <button
            className="icon-button"
            aria-label="기록 수정"
            data-guide-id={kind === "record" ? "record-edit" : undefined}
            data-guide-message={
              kind === "record"
                ? "연필 버튼을 누르면 기록 내용과 태그를 바꾸거나 기록을 삭제할 수 있어."
                : undefined
            }
            onClick={() => go(`/${plural}/${sourceId}/edit`)}
          >
            <Icon name="edit" />
          </button>
        )}
      </Header>
      <main className="page-content">
        <ErrorBox message={error} />
        {!s && !error ? (
          <Loading />
        ) : (
          s && (
            <>
              <SourceCard
                source={s}
                onboardingTarget={
                  onboarding?.enabled &&
                  onboarding.status === "active" &&
                  onboarding.step === "reflect" &&
                  onboarding.recordId === s.id
                }
              />
              {!!data[kind].skills?.length && (
                <div className="tag-row" role="group" aria-label="배운 역량">
                  {(data[kind].skills as string[]).map((k) => (
                    <span className="tag" key={k}>
                      {k}
                    </span>
                  ))}
                </div>
              )}
              <SourceExtras
                source={s}
                user={user}
                details={data}
                reload={reload}
              >
                {s.url && (
                  <a
                    className="button secondary"
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="link" size={18} />
                    결과물 원본 열기
                  </a>
                )}
                {s.assets
                  .filter((a) => a.mimeType === "application/pdf")
                  .map((a) => (
                    <a className="button secondary" href={a.url} key={a.id}>
                      {a.filename} 다운로드
                    </a>
                  ))}
              </SourceExtras>
            </>
          )
        )}
      </main>
    </>
  );
}

type Post = Source & { reflectionDone?: boolean };
// 꾸로 채팅: /messages = 전체, ?project=<tagId> = 프로젝트별, ?record=<id> = 그 기록이 속한 채팅에서 기록 카드와 질문을 다시 연다
function Messages({
  user,
  recordId,
  projectId,
  onboarding,
  onOnboardingChange,
  onOnboardingReload,
  onTutorialNotice,
}: {
  user: User;
  recordId?: string;
  projectId?: string;
  onboarding?: OnboardingState;
  onOnboardingChange?: (state: OnboardingState) => void;
  onOnboardingReload?: () => Promise<OnboardingState | undefined>;
  onTutorialNotice?: (message: string) => void;
}) {
  const [post, setPost] = useState<Post>();
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (recordId)
      api<{ record: Post }>(`/records/${recordId}`)
        .then((r) => setPost(r.record))
        .catch((e) => setFailure(e.message));
  }, [recordId]);
  if (recordId && !post)
    return (
      <>
        <Header title="꾸로" back="/inbox" />
        <main className="page-content messages">
          {failure ? <ErrorBox message={failure} /> : <Loading />}
        </main>
      </>
    );
  return (
    <KkuroChat
      user={user}
      post={post}
      projectId={post ? post.tagIds?.[0] : projectId}
      onboarding={onboarding}
      onOnboardingChange={onOnboardingChange}
      onOnboardingReload={onOnboardingReload}
      onTutorialNotice={onTutorialNotice}
    />
  );
}

function KkuroChat({
  user,
  post,
  projectId,
  onboarding,
  onOnboardingChange,
  onOnboardingReload,
  onTutorialNotice,
}: {
  user: User;
  post?: Post;
  projectId?: string;
  onboarding?: OnboardingState;
  onOnboardingChange?: (state: OnboardingState) => void;
  onOnboardingReload?: () => Promise<OnboardingState | undefined>;
  onTutorialNotice?: (message: string) => void;
}) {
  const chatId = projectId
    ? `kkuro-${user.id}:${projectId}`
    : `kkuro-${user.id}`;
  const {
    data,
    error,
    setData: setReflections,
  } = useLoad<any>("/me/reflections");
  const { data: messages, setData: setMessages } = useLoad<any>(
    `/conversations/${chatId}/messages?limit=100`,
  );
  const [older, setOlder] = useState<any[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState("");
  const [actionError, setActionError] = useState("");
  const [key, setKey] = useState(crypto.randomUUID());
  // 이 채팅(프로젝트)의 세션만, 기록으로 들어왔으면 그 기록의 세션만
  const mine = (data?.sessions ?? []).filter(
    (s: any) =>
      (s.tagId ?? undefined) === projectId && (!post || s.recordId === post.id),
  );
  const active = mine.find((s: any) => s.status === "active");
  // 마지막 질문까지 마쳤고 하루 안이면 응원 장면 (포즈 C)
  const done =
    post?.reflectionDone ||
    mine.some(
      (s: any) =>
        s.status === "completed" &&
        s.questionIndex >= 3 &&
        Date.now() - Date.parse(s.updatedAt) < 86400000,
    );
  const guided =
    onboarding?.enabled &&
    onboarding.status === "active" &&
    onboarding.recordId === post?.id;
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible")
        void refresh().catch((e) => setActionError(e.message));
    };
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [chatId]);
  useEffect(() => {
    const latest = messages?.items[0];
    if (latest)
      void api(`/conversations/${chatId}/read`, "PUT", {
        lastReadMessageId: latest.id,
      }).catch(() => {});
  }, [messages?.items[0]?.id, chatId]);
  useEffect(() => {
    scrollTo(0, document.body.scrollHeight);
  }, [messages?.items[0]?.id, pending]);
  // '이 기록 돌아보기'로 들어오면 빠져나왔던 세션을 다시 연다 (이미 끝난 기록은 다시 묻지 않는다)
  useEffect(() => {
    if (post && !post.reflectionDone) void start();
  }, [post?.id]);
  async function refresh() {
    const [reflections, conversation] = await Promise.all([
      api("/me/reflections"),
      api(`/conversations/${chatId}/messages?limit=100`),
    ]);
    setReflections(reflections);
    setMessages(conversation);
  }
  async function start(promptId?: string) {
    setBusy(true);
    setActionError("");
    try {
      const r = await api("/reflection-sessions", "POST", {
        ...(post ? { recordId: post.id } : {}),
        mode: "manual",
        ...(promptId ? { promptId } : {}),
      });
      // 꾸로의 질문에서 답하러 온 세션이 다른 프로젝트 채팅에 있으면 그리로 간다
      if (r.conversationId !== chatId) {
        go(
          r.session.tagId
            ? `/messages?project=${r.session.tagId}`
            : "/messages",
        );
        return;
      }
      if (guided) await onOnboardingReload?.();
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
      if (guided)
        onTutorialNotice?.(
          `꾸로가 질문을 준비하지 못했어. ${(e as Error).message} 다시 시도할게.`,
        );
    } finally {
      setBusy(false);
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!active || !text.trim()) return;
    setBusy(true);
    setActionError("");
    try {
      await api(`/reflection-sessions/${active.id}/answers`, "POST", {
        text,
        questionId: active.question.id,
        clientMessageId: key,
      });
      setText("");
      setKey(crypto.randomUUID());
      await refresh();
      if (guided) await onOnboardingReload?.();
    } catch (e) {
      setActionError((e as Error).message);
      if (guided)
        onTutorialNotice?.(
          `답변을 보내지 못했어. ${(e as Error).message} 다시 눌러줘.`,
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title={messages?.conversation.title ?? "꾸로"} back="/inbox" />
      <main className="page-content messages">
        <div
          className="buddy"
          tabIndex={-1}
          data-guide-id={
            !post && !guided
              ? projectId
                ? "project-chat"
                : "overall-chat"
              : undefined
          }
          data-guide-message={
            !post && projectId
              ? "이 대화에서는 지금 보고 있는 프로젝트의 기록을 꾸로와 돌아볼 수 있어."
              : !post && !projectId
                ? "전체 꾸로 대화에서 기록과 관계없이 편하게 이야기를 나눌 수 있어."
                : undefined
          }
        >
          <img src="/design/kkuro-pose-a.svg" alt="" />
          <span>
            <strong>나의 기록 친구 꾸로</strong>
            <small>AI와 나누는 개인 대화</small>
          </span>
        </div>
        {messages && !messages.items.length && (
          <div className="chat-intro">
            <img src="/design/kkuro-pose-a.svg" alt="" />
            <h2>네가 지나온 순간이 궁금해.</h2>
            <p>정답은 없어. 떠오르는 이야기부터 시작하자.</p>
          </div>
        )}
        <ErrorBox message={error || actionError} />
        {(cursor === undefined ? messages?.nextCursor : cursor) && (
          <Button
            secondary
            onClick={async () => {
              try {
                const r = await api(
                  `/conversations/${chatId}/messages?cursor=${encodeURIComponent(cursor ?? messages.nextCursor)}`,
                );
                setOlder([...older, ...r.items]);
                setCursor(r.nextCursor);
              } catch (e) {
                setActionError((e as Error).message);
              }
            }}
          >
            이전 대화 더 보기
          </Button>
        )}
        <div className="message-list thread">
          {[
            ...new Map(
              [...(messages?.items ?? []), ...older].map((m) => [m.id, m]),
            ).values(),
          ]
            .sort((a, b) => a.sequence - b.sequence)
            .map((m: any) => (
              <div
                key={m.id}
                className={`message ${m.sender === "user" ? "mine" : "theirs"} ${m.promptId && m.promptStatus === "delivered" ? "with-reply" : ""}`}
              >
                <p>{m.text}</p>
                {m.letterId && !m.letterHidden && (
                  <Button
                    secondary
                    onClick={() => go(`/letters/${m.letterId}`)}
                  >
                    성장 편지 읽기
                  </Button>
                )}
                {m.promptId && m.promptStatus === "delivered" && (
                  <button
                    className="reply-chip"
                    aria-label="질문에 답하기"
                    disabled={busy}
                    onClick={() => start(m.promptId)}
                  >
                    <Icon name="arrow" size={18} />
                  </button>
                )}
                {m.promptId && m.promptStatus !== "delivered" && (
                  <small>
                    {
                      (
                        {
                          snoozed: "나중에 다시 알려줄게.",
                          skipped: "이번 질문은 쉬어가자.",
                          answered: "이어지는 회고에서 이야기하고 있어.",
                        } as any
                      )[m.promptStatus]
                    }
                  </small>
                )}
                {m.skipped && <small>건너뛴 질문</small>}
              </div>
            ))}
          {pending && (
            <>
              <div className="message mine">
                <p>{pending}</p>
              </div>
              <div className="message theirs">
                <p className="typing" aria-label="꾸로가 입력 중">
                  <i />
                  <i />
                  <i />
                </p>
              </div>
            </>
          )}
        </div>
        {active ? (
          <div className="chat-next">
            {active.recordId && <RecordCard recordId={active.recordId} />}
            <div className="current-question">
              <div className="q-row">
                <img className="q-pose" src="/design/kkuro-pose-b.svg" alt="" />
                <div>
                  <span>꾸로의 질문 · {active.questionIndex + 1}/3</span>
                  <p>{active.question?.text}</p>
                </div>
              </div>
            </div>
            <form onSubmit={send} className="dm-composer">
              <label className="sr-only" htmlFor="answer">
                꾸로에게 답변하기
              </label>
              <textarea
                id="answer"
                disabled={busy}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setKey(crypto.randomUUID());
                }}
                placeholder="그때의 이야기를 들려줘"
                rows={1}
                required
                maxLength={5000}
              />
              <button
                type="submit"
                className="send-button"
                aria-label="답변 보내기"
                disabled={busy || !text.trim()}
              >
                <Icon name="send" size={22} />
              </button>
            </form>
          </div>
        ) : (
          <div className="chat-next">
            {done && (
              <div className="reflection-done" role="status">
                <img src="/design/kkuro-pose-c.svg" alt="" />
                <strong>질문에 모두 답했어</strong>
                <small>
                  마무리 인사는 그 기록의 댓글로 남겼어. 다음에도 기억에 남는
                  순간이 생기면 기록을 남겨줘.
                </small>
              </div>
            )}
            {post && !done && (
              <div className="chips">
                <button
                  className="chip"
                  data-onboarding-target={guided ? "chat-start" : undefined}
                  onClick={() => start()}
                  disabled={busy}
                >
                  이 기록 돌아보기
                </button>
              </div>
            )}
            <form
              className="dm-composer"
              onSubmit={async (e) => {
                e.preventDefault();
                const sent = text;
                setBusy(true);
                setActionError("");
                setText("");
                setPending(sent);
                try {
                  await api(`/conversations/${chatId}/messages`, "POST", {
                    text: sent,
                    clientMessageId: key,
                  });
                  setKey(crypto.randomUUID());
                  await refresh();
                } catch (e) {
                  setText(sent);
                  setActionError((e as Error).message);
                } finally {
                  setPending("");
                  setBusy(false);
                }
              }}
            >
              <textarea
                aria-label="꾸로에게 메시지"
                placeholder="메시지 보내기..."
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setKey(crypto.randomUUID());
                }}
                rows={1}
                maxLength={5000}
                required
              />
              <button
                type="submit"
                className="send-button"
                aria-label="꾸로에게 보내기"
                disabled={busy || !text.trim()}
              >
                <Icon name="send" size={22} />
              </button>
            </form>
          </div>
        )}
      </main>
    </>
  );
}

function Profile({
  user,
  setUser,
}: {
  user: User;
  setUser: (u: User | null) => void;
}) {
  const [nickname, setNickname] = useState(user.nickname);
  const [bio, setBio] = useState(user.bio);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api("/me", "PATCH", { nickname, bio });
      setUser(r.user);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="마이페이지">
        <LabeledIcon
          icon="settings"
          label="설정"
          onClick={() => go("/settings")}
        />
      </Header>
      <main className="page-content">
        <div className="profile-heading">
          <ProfilePhoto user={user} setUser={setUser} />
          <h2>{user.nickname}</h2>
          <p className="muted">@{user.handle}</p>
        </div>
        <form onSubmit={submit} className="profile-form">
          <label>
            이름
            <input
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setSaved(false);
              }}
              required
              maxLength={40}
            />
          </label>
          <label>
            나를 소개하는 한마디
            <textarea
              value={bio}
              onChange={(e) => {
                setBio(e.target.value);
                setSaved(false);
              }}
              maxLength={300}
              rows={4}
              placeholder="좋아하는 일, 궁금한 것, 해보고 싶은 일"
            />
          </label>
          <ErrorBox message={error} />
          <Button type="submit" disabled={busy || saved}>
            프로필 저장
          </Button>
        </form>
      </main>
    </>
  );
}
function Settings({
  user,
  setUser,
}: {
  user: User;
  setUser: (u: User | null) => void;
}) {
  const [error, setError] = useState("");
  return (
    <>
      <Header title="설정" back="/profile" />
      <main className="page-content">
        <div className="profile-links">
          <button
            tabIndex={-1}
            data-guide-id="settings"
            data-guide-message="꾸로 질문과 알림, AI 동의, 성장 편지 수신일을 여기서 조절할 수 있어."
            onClick={() => go("/preferences")}
          >
            질문과 알림 설정 <Icon name="arrow" size={18} />
          </button>
          <button onClick={() => go("/safety")}>
            차단과 신고 내역 <Icon name="arrow" size={18} />
          </button>
          <button
            onClick={async () => {
              try {
                await api("/auth/logout", "POST", {});
                setUser(null);
                go("/");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            로그아웃
          </button>
        </div>
        <ErrorBox message={error} />
        <CloseAccount user={user} />
      </main>
    </>
  );
}
function wasAnswerGuideDismissed(key: string) {
  if (!key) return false;
  try {
    return (
      sessionStorage.getItem(`kkuro-answer-guide-dismissed:${key}`) === "true"
    );
  } catch {
    return false;
  }
}
function App() {
  const path = usePath();
  const [user, setUser] = useState<User | null>();
  const [authError, setAuthError] = useState("");
  const [onboarding, setOnboarding] = useState<OnboardingState>();
  const [onboardingError, setOnboardingError] = useState("");
  const [tutorialNotice, setTutorialNotice] = useState("");
  const [farewellDismissed, setFarewellDismissed] = useState(false);
  const [dismissedAnswerGuideKey, setDismissedAnswerGuideKey] = useState("");
  const approvedPath = useRef("");
  const [newLetter, setNewLetter] = useState(false);
  useEffect(() => {
    api("/me")
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setUser(null);
        else setAuthError(e.message);
      });
  }, []);
  const [pathname, query = ""] = path.split("?");
  // 성장 편지 탭의 안 읽은 편지 점: 라우트가 바뀔 때만 한 번 확인한다
  useEffect(() => {
    if (!user?.id) return;
    api("/letters?hidden=false")
      .then((r) =>
        setNewLetter(
          r.items.some((l: any) => l.status === "ready" && !l.seenAt),
        ),
      )
      .catch(() => {});
  }, [user?.id, pathname]);
  // 결과물 입력은 기록 입력(/records/new)으로 일원화됐다
  useEffect(() => {
    if (pathname === "/artifacts/new") {
      const q = new URLSearchParams(query);
      q.set("type", "artifact");
      history.replaceState({}, "", `/records/new?${q}`);
      window.dispatchEvent(
        new PopStateEvent("popstate", { state: { navigationConfirmed: true } }),
      );
    }
  }, [pathname, query]);
  // 글자 입력 중(키보드가 올라온 동안)에는 html 에 kb-open 을 붙여 하단 탭 바를 숨긴다.
  // 아이폰은 키보드 위로 탭 바가 떠올라 화면 중간에 걸린다. 터치 기기에서는 입력칸을 키보드 위로 끌어올린다.
  useEffect(() => {
    const isText = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      el.matches(
        "textarea, input:not([type=file], [type=radio], [type=checkbox], [type=button], [type=submit], [type=range])",
      );
    const root = document.documentElement;
    let timer = 0;
    const open = (e: FocusEvent) => {
      if (!isText(e.target)) return;
      window.clearTimeout(timer);
      root.classList.add("kb-open");
      if (matchMedia("(pointer: coarse)").matches)
        window.setTimeout(() => {
          if (document.activeElement === e.target)
            (e.target as HTMLElement).scrollIntoView({
              block: "center",
              behavior: "smooth",
            });
        }, 350);
    };
    // 탭 바를 바로 되살리면 방금 누르던 버튼(게시·저장 등)을 가로채므로 잠깐 늦춘다
    const close = (e: FocusEvent) => {
      if (isText(e.relatedTarget)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => root.classList.remove("kb-open"), 300);
    };
    document.addEventListener("focusin", open);
    document.addEventListener("focusout", close);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("focusin", open);
      document.removeEventListener("focusout", close);
      root.classList.remove("kb-open");
    };
  }, []);
  const acceptOnboarding = useCallback((state: OnboardingState) => {
    setOnboarding(state);
    setOnboardingError("");
    setTutorialNotice("");
  }, []);
  const reloadOnboarding = useCallback(async () => {
    const state = await api<OnboardingState>("/me/onboarding");
    acceptOnboarding(state);
    return state;
  }, [acceptOnboarding]);
  const patchOnboarding = useCallback(
    async (body: Record<string, unknown>) => {
      const state = await api<OnboardingState>("/me/onboarding", "PATCH", body);
      acceptOnboarding(state);
      return state;
    },
    [acceptOnboarding],
  );
  useEffect(() => {
    if (!user?.id) {
      setOnboarding(undefined);
      return;
    }
    let live = true;
    setOnboarding(undefined);
    setOnboardingError("");
    api<OnboardingState>("/me/onboarding")
      .then((state) => {
        if (live) acceptOnboarding(state);
      })
      .catch((e) => {
        if (live) setOnboardingError((e as Error).message);
      });
    return () => {
      live = false;
    };
  }, [user?.id, acceptOnboarding]);
  const activeOnboarding =
    onboarding?.enabled && onboarding.status === "active"
      ? onboarding
      : undefined;
  const answerGuideKey =
    activeOnboarding?.step === "answer"
      ? `${user?.id ?? ""}:${activeOnboarding.sessionId ?? ""}`
      : "";
  const showOnboardingGuide =
    !!activeOnboarding &&
    (activeOnboarding.step !== "answer" ||
      (dismissedAnswerGuideKey !== answerGuideKey &&
        !wasAnswerGuideDismissed(answerGuideKey)));
  const farewellKey =
    user?.id && onboarding?.recordId
      ? `kkuro-onboarding-farewell:${user.id}:${onboarding.recordId}`
      : "";
  useEffect(() => {
    if (!farewellKey || onboarding?.status !== "complete") return;
    try {
      setFarewellDismissed(sessionStorage.getItem(farewellKey) === "dismissed");
    } catch {
      setFarewellDismissed(false);
    }
  }, [farewellKey, onboarding?.status]);
  const dismissFarewell = () => {
    if (farewellKey) {
      try {
        sessionStorage.setItem(farewellKey, "dismissed");
      } catch {
        // The farewell still closes for this render if session storage is unavailable.
      }
    }
    setFarewellDismissed(true);
  };
  const routeForOnboarding = (state: OnboardingState) => {
    if (["project", "start"].includes(state.step ?? "")) return "/";
    if (["photo", "mood", "save"].includes(state.step ?? ""))
      return "/records/new";
    if (state.step === "reflect" && state.recordId)
      return `/records/${state.recordId}`;
    if (state.step === "answer" && state.recordId)
      return `/messages?record=${state.recordId}`;
    return "/";
  };
  const routeAllowed = (target: string, state: OnboardingState) => {
    const [toPath, toQuery = ""] = target.split("?");
    const params = new URLSearchParams(toQuery);
    if (state.step === "project")
      return toPath === "/" || toPath === "/library";
    if (state.step === "start")
      return toPath === "/" || toPath === "/records/new";
    if (["photo", "mood", "save"].includes(state.step ?? ""))
      return toPath === "/records/new";
    if (state.step === "reflect" && state.recordId)
      return (
        toPath === `/records/${state.recordId}` ||
        (toPath === "/messages" && params.get("record") === state.recordId)
      );
    if (state.step === "answer" && state.recordId)
      return toPath === "/messages" && params.get("record") === state.recordId;
    return false;
  };
  useEffect(() => {
    if (!activeOnboarding) return;
    const guard = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string; force?: boolean }>)
        .detail;
      if (detail?.force && detail.path) {
        approvedPath.current = detail.path;
        return;
      }
      if (!detail?.path || !routeAllowed(detail.path, activeOnboarding))
        event.preventDefault();
    };
    window.addEventListener("before-navigate", guard);
    return () => window.removeEventListener("before-navigate", guard);
  }, [activeOnboarding]);
  useEffect(() => {
    if (!activeOnboarding || routeAllowed(path, activeOnboarding)) {
      if (activeOnboarding && approvedPath.current === path)
        approvedPath.current = "";
      return;
    }
    if (approvedPath.current === path) return;
    const target = routeForOnboarding(activeOnboarding);
    history.replaceState({ navigationConfirmed: true }, "", target);
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: { navigationConfirmed: true } }),
    );
  }, [path, activeOnboarding]);
  const currentPathAllowed =
    !activeOnboarding || routeAllowed(path, activeOnboarding);
  if (authError)
    return (
      <main className="page-content">
        <ErrorBox message={authError} />
        <Button onClick={() => location.reload()}>다시 불러오기</Button>
      </main>
    );
  if (user === undefined) return <Loading />;
  if (!user || pathname === "/auth/callback")
    return (
      <Login
        onLogin={(u) => {
          setUser(u);
          go("/");
        }}
      />
    );
  if (onboardingError)
    return (
      <main className="page-content">
        <ErrorBox message={onboardingError} />
        <Button
          onClick={() =>
            void reloadOnboarding().catch((e) => setOnboardingError(e.message))
          }
        >
          다시 불러오기
        </Button>
      </main>
    );
  if (!onboarding) return <Loading />;
  const record = pathname.match(/^\/(records|artifacts)\/([^/]+)(\/edit)?$/);
  let screen: ReactNode;
  if (pathname === "/records/new" || pathname === "/artifacts/new")
    screen = (
      <SourceForm
        key={pathname}
        kind={pathname.startsWith("/records") ? "record" : "artifact"}
        onboarding={onboarding}
        onOnboardingChange={acceptOnboarding}
        onOnboardingReload={reloadOnboarding}
        onTutorialNotice={setTutorialNotice}
      />
    );
  else if (record)
    screen = record[3] ? (
      <SourceForm
        key={pathname}
        kind={record[1] === "records" ? "record" : "artifact"}
        sourceId={record[2]}
      />
    ) : (
      <Detail
        kind={record[1] === "records" ? "record" : "artifact"}
        sourceId={record[2]}
        user={user}
        onboarding={onboarding}
      />
    );
  else if (pathname === "/library")
    screen = (
      <Archive
        onProjectCreated={
          activeOnboarding?.step === "project"
            ? () => void reloadOnboarding().catch(() => {})
            : undefined
        }
      />
    );
  else if (pathname.startsWith("/projects/"))
    screen = <ProjectPage key={pathname} tagId={pathname.split("/")[2]} />;
  else if (pathname === "/messages")
    screen = (
      <Messages
        key={query}
        user={user}
        recordId={new URLSearchParams(query).get("record") ?? undefined}
        projectId={new URLSearchParams(query).get("project") ?? undefined}
        onboarding={onboarding}
        onOnboardingChange={acceptOnboarding}
        onOnboardingReload={reloadOnboarding}
        onTutorialNotice={setTutorialNotice}
      />
    );
  else if (pathname === "/inbox") screen = <Inbox />;
  else if (pathname.startsWith("/conversations/"))
    screen = (
      <HumanChat
        key={pathname}
        conversationId={pathname.split("/")[2]}
        user={user}
      />
    );
  else if (pathname === "/collaborations") screen = <Invitations />;
  else if (pathname === "/settings")
    screen = <Settings user={user} setUser={setUser} />;
  else if (pathname === "/preferences") screen = <Preferences />;
  else if (pathname === "/safety") screen = <Safety />;
  else if (pathname === "/notifications") screen = <Notifications />;
  else if (pathname === "/letters") screen = <Letters />;
  else if (pathname.startsWith("/letters/"))
    screen = (
      <LetterPage
        key={pathname}
        letterId={pathname.split("/")[2]}
        nickname={user.nickname}
      />
    );
  else if (pathname.startsWith("/evidence/"))
    screen = (
      <EvidencePage key={pathname} evidenceId={pathname.split("/")[2]} />
    );
  else if (pathname === "/profile")
    screen = <Profile user={user} setUser={setUser} />;
  else screen = <Feed />;
  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname.startsWith(href) ||
        (href === "/library" && pathname.startsWith("/projects")) ||
        (href === "/inbox" && /^\/(messages|conversations)/.test(pathname));
  const nav = [
    ["/", "home", "피드"],
    ["/library", "folder", "프로젝트 관리"],
    ["/inbox", "send", "돌아보기"],
    ["/letters", "mail", "성장 편지"],
    ["/profile", "user", "마이페이지"],
  ];
  const guidedMessage: Record<string, string> = {
    project:
      "안녕! 먼저 프로젝트부터 만들어볼까? 지금 듣는 수업이나 개인 프로젝트를 하나 만들어줘!",
    projectNew:
      "'새 프로젝트'를 눌러 수업 이름이나 하고 있는 프로젝트 이름을 적어줘.",
    start:
      "프로젝트가 생겼어! 이제 사진과 기분을 기록하고 나랑 함께 돌아보자. 첫 기록을 남겨볼까?",
    photo: "기억하고 싶은 순간이 담긴 사진을 한 장 골라줘.",
    mood: "그때 어떤 기분이었어? 태그를 고르거나 +를 눌러 직접 적어도 좋아.",
    save: "좋아! 기록을 저장하고 나랑 같이 돌아보자.",
    recordSkills:
      "무엇을 배운 것 같아? 선택 사항이야. 태그를 고르거나 +를 눌러 직접 적어도 좋아.",
    recordCaption: "한 줄 설명은 선택이야. 이 순간을 짧게 덧붙여도 좋아!",
    recordProject:
      "방금 만든 프로젝트 태그를 골라 이 기록에 추가해봐. 선택 사항이라 건너뛰어도 괜찮아!",
    recordFriends:
      "함께한 친구를 태그할 수도 있어. 태그는 선택이고, 언제든 건너뛰어도 괜찮아!",
    reflect: "기록이 잘 저장됐어! 나랑 같이 이 기록에 대해서 얘기해보자.",
    answer: "꾸로가 질문 세 개를 할게. 하나씩 답해줘!",
  };
  const guidedSelector = activeOnboarding
    ? activeOnboarding.step === "project"
      ? pathname === "/library"
        ? '[data-onboarding-target="new-project"]'
        : '[data-onboarding-target="nav-projects"]'
      : activeOnboarding.step === "start"
        ? '[data-onboarding-target="start-record"]'
        : activeOnboarding.step === "photo"
          ? '[data-onboarding-target="photo"]'
          : activeOnboarding.step === "mood"
            ? '[data-onboarding-target="mood"]'
            : activeOnboarding.step === "save"
              ? (activeOnboarding.recordGuideIndex ?? 4) === 0
                ? '[data-onboarding-target="record-skills"]'
                : activeOnboarding.recordGuideIndex === 1
                  ? '[data-onboarding-target="record-caption"]'
                  : activeOnboarding.recordGuideIndex === 2
                    ? '[data-onboarding-target="record-project"]'
                    : activeOnboarding.recordGuideIndex === 3
                      ? '[data-onboarding-target="record-friends"]'
                      : '[data-onboarding-target="save"]'
              : activeOnboarding.step === "reflect"
                ? pathname === "/messages"
                  ? '[data-onboarding-target="chat-start"]'
                  : '[data-onboarding-target="reflect"]'
                : '[data-onboarding-target="answer-chat"]'
    : "";
  return (
    <div
      className={`app-shell ${/^\/(messages|conversations\/)/.test(pathname) ? "chat" : ""}`}
    >
      <aside className="desktop-brand">
        <button className="wordmark" onClick={() => go("/")}>
          꾸로<span>KKURO</span>
        </button>
        <img src="/design/kkuro-pose-a.svg" alt="" />
      </aside>
      <div
        className="screen"
        tabIndex={
          activeOnboarding?.step === "answer" && pathname === "/messages"
            ? -1
            : undefined
        }
        data-onboarding-target={
          activeOnboarding?.step === "answer" && pathname === "/messages"
            ? "answer-chat"
            : undefined
        }
      >
        {currentPathAllowed ? screen : <Loading />}
      </div>
      <nav aria-label="주요 메뉴" className="main-nav">
        {nav.map(([href, icon, label]) => (
          <button
            key={href}
            className={isActive(href) ? "active" : ""}
            aria-current={isActive(href) ? "page" : undefined}
            data-onboarding-target={
              href === "/library" ? "nav-projects" : undefined
            }
            onClick={() => go(href)}
          >
            {href === "/letters" && newLetter ? (
              <span className="nav-dot">
                <Icon name={icon} />
              </span>
            ) : (
              <Icon name={icon} />
            )}
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {showOnboardingGuide && activeOnboarding && (
        <GuidedSpotlight
          selector={guidedSelector}
          placement={activeOnboarding.step === "answer" ? "answer" : "auto"}
          message={
            tutorialNotice ||
            (activeOnboarding.step === "save" &&
            (activeOnboarding.recordGuideIndex ?? 4) < 4
              ? guidedMessage[
                  [
                    "recordSkills",
                    "recordCaption",
                    "recordProject",
                    "recordFriends",
                  ][activeOnboarding.recordGuideIndex ?? 0]
                ]
              : guidedMessage[
                  activeOnboarding.step === "project" && pathname === "/library"
                    ? "projectNew"
                    : (activeOnboarding.step ?? "start")
                ])
          }
          required
          dismissOnGuideClick={activeOnboarding.step === "answer"}
          onClose={
            activeOnboarding.step === "answer"
              ? () => {
                  setDismissedAnswerGuideKey(answerGuideKey);
                  try {
                    sessionStorage.setItem(
                      `kkuro-answer-guide-dismissed:${answerGuideKey}`,
                      "true",
                    );
                  } catch {
                    // The in-memory state still dismisses the guide.
                  }
                }
              : undefined
          }
          scrollAlignment={
            pathname === "/records/new" &&
            activeOnboarding.step === "save" &&
            activeOnboarding.recordGuideIndex === 0
              ? "upper-middle"
              : undefined
          }
          advanceOnClick={
            pathname === "/records/new" &&
            activeOnboarding.step === "save" &&
            (activeOnboarding.recordGuideIndex ?? 4) < 4
          }
          onAdvance={
            pathname === "/records/new" &&
            activeOnboarding.step === "save" &&
            (activeOnboarding.recordGuideIndex ?? 4) < 4
              ? async () => {
                  try {
                    await patchOnboarding({
                      action: "recordGuide",
                      index: (activeOnboarding.recordGuideIndex ?? 0) + 1,
                    });
                  } catch (e) {
                    setTutorialNotice(
                      `다음 안내를 불러오지 못했어. ${(e as Error).message} 다시 눌러줘.`,
                    );
                  }
                }
              : undefined
          }
        />
      )}
      {!activeOnboarding && onboarding.status === "complete" && (
        <ContextualGuide
          seen={onboarding.seenGuides ?? []}
          pageKey={path}
          onDismiss={(guideId) =>
            void patchOnboarding({ action: "dismissGuide", guideId }).catch(
              (e) => setOnboardingError((e as Error).message),
            )
          }
        />
      )}
      {!activeOnboarding &&
        onboarding.status === "complete" &&
        onboarding.recordId &&
        onboarding.recordId === new URLSearchParams(query).get("record") &&
        !farewellDismissed && (
          <OnboardingFarewell
            message="앞으로도 꾸로랑 재미있게 기록해줘!"
            onDismiss={dismissFarewell}
          />
        )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <AiConsentHost />
  </React.StrictMode>,
);
