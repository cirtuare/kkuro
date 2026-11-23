import React, {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { api, ApiError, upload, type User, type Source, type Tag } from "./api";
import {
  go,
  usePath,
  useLoad,
  usePaged,
  Icon,
  Segmented,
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
import { SourceExtras, Inbox, HumanChat, Invitations } from "./community";
import {
  Preferences,
  Safety,
  Notifications,
  ProfilePhoto,
  CloseAccount,
} from "./settings";
import { Letters, LetterPage, EvidencePage } from "./writing";
import { Archive } from "./library";
import { ProjectPage, PublicProject } from "./projects";
import "./style.css";

function Login({ onLogin }: { onLogin: (u: User | null) => void }) {
  const { data: config, error: configError } = useLoad<any>("/auth/config");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [client, setClient] = useState<SupabaseClient>();
  const authClient = useRef<SupabaseClient | null>(null);
  const callbackStarted = useRef(false);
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
        let result;
        try {
          result = await api("/auth/login", "POST", { accountProof });
        } catch (err) {
          if (!(err instanceof ApiError) || err.code !== "ACCOUNT_NOT_FOUND")
            throw err;
          result = await api("/auth/signup", "POST", {
            accountProof,
          });
        }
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

function Fold({ fold, children }: { fold: boolean; children: ReactNode }) {
  return fold ? (
    <details className="manage">
      <summary>
        더 입력하기
        <small>이야기 · 프로젝트 태그 · 활동일 · 관련 과정 기록</small>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  ) : (
    <>{children}</>
  );
}
function SourceCard({ source }: { source: Source }) {
  const open = () =>
    go(`/${source.kind === "artifact" ? "artifacts" : "records"}/${source.id}`);
  const photo = source.assets?.find((a) => a.mimeType.startsWith("image/"));
  const title = sourceTitle(source);
  const body = source.caption?.includes("\n")
    ? source.caption.split("\n").slice(1).join("\n")
    : "";
  const nickname = source.author?.nickname ?? "나의 기록";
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
          {dateLabel(source.activityDate)}
          {source.visibility === "participants"
            ? " · 함께한 친구와 보기"
            : " · 나만 보기"}
          {source.mood ? ` · ${source.mood}` : ""}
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
        <LabeledIcon icon="chat" label="댓글·반응" onClick={open} />
        {source.kind !== "artifact" && (
          <LabeledIcon
            icon="spark"
            label="이 기록 돌아보기"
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
              #{t.name}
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
  const { data: projectTags } = useLoad<any>("/tags?limit=100");
  const { data: letters } = useLoad<any>("/letters");
  const newLetter = letters?.items.some(
    (l: any) => l.status === "ready" && !l.seenAt,
  );
  const { data, error, reload } = useLoad<{
    items: Source[];
    nextCursor: string | null;
  }>(`/feed${tagId ? "?tagIds=" + encodeURIComponent(tagId) : ""}`);
  const [extra, setExtra] = useState<Source[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [moreError, setMoreError] = useState("");
  async function more() {
    try {
      const r = await api(
        `/feed?tagIds=${encodeURIComponent(tagId)}&cursor=${encodeURIComponent(cursor ?? data?.nextCursor ?? "")}`,
      );
      setExtra((a) => [...a, ...r.items]);
      setCursor(r.nextCursor);
    } catch (e) {
      setMoreError((e as Error).message);
    }
  }
  function pick(id: string) {
    setTagId(id);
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
          <LabeledIcon
            icon="mail"
            label={newLetter ? "새 편지" : "성장 편지"}
            art={newLetter ? "/design/letter-closed.svg" : undefined}
            onClick={() => go("/letters")}
          />
        </div>
      </Header>
      <main className="page-content feed">
        <div
          className="chips tag-chips"
          role="group"
          aria-label="프로젝트 태그"
        >
          {[{ id: "", name: "전체" }, ...(projectTags?.items ?? [])].map(
            (t: Tag) => (
              <button
                key={t.id}
                className={`chip ${tagId === t.id ? "active" : ""}`}
                aria-pressed={tagId === t.id}
                onClick={() => pick(t.id)}
              >
                {t.name}
              </button>
            ),
          )}
        </div>
        <button className="quick-post" onClick={() => go("/records/new")}>
          <Icon name="plus" /> 오늘 기억에 남았던 순간은?
        </button>
        {/* 언제 기록하면 되는지 계기를 준다 (교수 면담 U25) */}
        <p className="helper trigger-label">이럴 때 남겨봐</p>
        <div
          className="chips wrap trigger-chips"
          role="group"
          aria-label="이럴 때 남겨봐"
        >
          {MOODS.map((m) => (
            <button
              key={m}
              className="chip"
              onClick={() => go(`/records/new?mood=${encodeURIComponent(m)}`)}
            >
              {m}
            </button>
          ))}
        </div>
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
  kind,
  sourceId,
}: {
  kind: "record" | "artifact";
  sourceId?: string;
}) {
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
  const [tagName, setTagName] = useState("");
  const [visibility, setVisibility] = useState("private");
  // 프로젝트 친구가 정해진 태그를 고르면 새 기록은 '함께한 친구'가 기본이다 (서버가 자동으로 초대)
  const [tagFriends, setTagFriends] = useState<{ id: string; count: number }[]>(
    [],
  );
  useEffect(() => {
    if (kind !== "record" || sourceId) return;
    let live = true;
    Promise.all(
      tagIds.map((id) =>
        api(`/me/projects/${id}/friends`)
          .then((r) => ({ id, count: r.friends.length }))
          .catch(() => ({ id, count: 0 })),
      ),
    ).then((list) => {
      if (!live) return;
      const withFriends = list.filter((x) => x.count);
      setTagFriends(withFriends);
      if (withFriends.length) setVisibility("participants");
    });
    return () => {
      live = false;
    };
  }, [tagIds, kind, sourceId]);
  const [mood, setMood] = useState(() => {
    const m = new URLSearchParams(location.search).get("mood") ?? "";
    return MOODS.includes(m) ? m : "";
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
  const { data: tags, reload: reloadTags } = useLoad<{ items: Tag[] }>("/tags");
  const plural = kind === "record" ? "records" : "artifacts";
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
          setVisibility(s.visibility);
          setMood(s.mood ?? "");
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
  async function addTag() {
    if (!tagName.trim()) return;
    try {
      const r = await api("/tags", "POST", { name: tagName });
      setTagIds((ids) => [...new Set([...ids, r.tag.id])]);
      setTagName("");
      reloadTags();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sourceId && !source) return;
    if (kind === "record" && !sourceId && !mood) {
      setError(
        "지금 기분을 하나 골라줘. 나중에 이 기록이 왜 남았는지 떠올리기 쉬워져.",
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
        ...(kind === "record" ? { mood, skills } : {}),
        title,
        url: link,
        activityDate,
        visibility,
        ...(kind === "artifact" ? { sourceRecordIds } : {}),
        tagIds,
        uploadIds,
      };
      const r = await api(
        `/${plural}${sourceId ? "/" + sourceId : ""}`,
        sourceId ? "PATCH" : "POST",
        body,
      );
      go(`/${plural}/${r[kind].id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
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
          <label className="upload-zone">
            <Icon name="image" size={32} />
            <strong>
              {kind === "record"
                ? "어떤 순간이었는지 알려줘"
                : "결과물 파일 추가"}
            </strong>
            <span>
              {kind === "record" ? "JPG, PNG, WebP" : "사진 또는 PDF"} · 파일당
              10MB까지
            </span>
            <input
              type="file"
              accept={
                kind === "record"
                  ? "image/jpeg,image/png,image/webp"
                  : "image/jpeg,image/png,image/webp,application/pdf"
              }
              multiple
              onChange={(e) => {
                const next = Array.from(e.target.files ?? []);
                if (next.length + keepUploads.length > 10) {
                  setError("파일은 10개까지 선택할 수 있어요.");
                  return;
                }
                setFiles(next);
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
          {kind === "record" && <MoodPicker value={mood} onChange={setMood} />}
          {kind === "record" && (
            <SkillPicker value={skills} onChange={setSkills} />
          )}
          {kind === "artifact" && (
            <>
              <p className="helper">
                기록은 과정을 남기는 곳이고, 결과물은 그 결과로 나온 파일·링크를
                모아두는 곳이에요.
              </p>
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
          <Fold fold={kind === "artifact"}>
            <label>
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
                rows={4}
                maxLength={5000}
              />
            </label>
            <fieldset>
              <legend>프로젝트 태그</legend>
              <div className="tag-row">
                {tags?.items.map((t) => (
                  <button
                    type="button"
                    className={`tag toggle ${tagIds.includes(t.id) ? "selected" : ""}`}
                    aria-pressed={tagIds.includes(t.id)}
                    key={t.id}
                    onClick={() =>
                      setTagIds((x) =>
                        x.includes(t.id)
                          ? x.filter((i) => i !== t.id)
                          : [...x, t.id],
                      )
                    }
                  >
                    #{t.name}
                  </button>
                ))}
              </div>
              <div className="inline-input">
                <input
                  aria-label="새 프로젝트 태그"
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                  placeholder="새 프로젝트 이름"
                  maxLength={40}
                />
                <Button secondary onClick={addTag}>
                  추가
                </Button>
              </div>
            </fieldset>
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
          </Fold>
          {/* 공개 범위는 접지 않고, 고르는 즉시 누가 볼 수 있는지 문장으로 보여준다 (UT U11) */}
          <div className="access-box">
            <Segmented
              label="게시글 공개 범위"
              value={visibility}
              onChange={setVisibility}
              options={[
                { value: "private", label: "나만 보기" },
                { value: "participants", label: "함께한 친구" },
              ]}
            />
            <p className="helper" role="status">
              {visibility === "private"
                ? "나만 볼 수 있어요."
                : "내가 초대해서 수락한 친구도 볼 수 있어요. 그 밖의 사람에게는 보이지 않아요."}
            </p>
            {!!tagFriends.length && (
              <p className="helper">
                {tagFriends
                  .map(
                    (f) =>
                      `#${tags?.items.find((t) => t.id === f.id)?.name ?? "프로젝트"} 친구 ${f.count}명`,
                  )
                  .join(", ")}
                {visibility === "participants"
                  ? "에게 자동으로 공개돼요."
                  : "에게 초대가 가지만 '나만 보기'라 아직 볼 수 없어요."}
              </p>
            )}
          </div>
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
          <Button type="submit" disabled={busy || (!!sourceId && !source)}>
            {busy ? progress : "기록에 저장하기"}{" "}
            <Icon name="check" size={18} />
          </Button>
        </form>
      </main>
    </>
  );
}
function Detail({
  kind,
  sourceId,
  user,
}: {
  kind: string;
  sourceId: string;
  user: User;
}) {
  const plural = kind === "record" ? "records" : "artifacts";
  const { data, error, reload } = useLoad<any>(`/${plural}/${sourceId}`);
  const [remove, setRemove] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const s: Source | undefined = data?.[kind];
  async function erase() {
    setBusy(true);
    try {
      await api(`/${plural}/${sourceId}`, "DELETE");
      go("/library");
    } catch (e) {
      setActionError((e as Error).message);
      setBusy(false);
    }
  }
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
            onClick={() => go(`/${plural}/${sourceId}/edit`)}
          >
            <Icon name="edit" />
          </button>
        )}
      </Header>
      <main className="page-content">
        <ErrorBox message={error || actionError} />
        {!s && !error ? (
          <Loading />
        ) : (
          s && (
            <>
              <SourceCard source={s} />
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
                {s.ownerId === user.id && (
                  <div className="detail-actions">
                    {remove ? (
                      <div className="confirm-box">
                        <p>
                          기록을 삭제하면 이 기록으로 만든 편지와 회고에서도
                          사용할 수 없어요.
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
                        className="text-button danger"
                        onClick={() => setRemove(true)}
                      >
                        기록 삭제
                      </button>
                    )}
                  </div>
                )}
              </SourceExtras>
            </>
          )
        )}
      </main>
    </>
  );
}

function Messages({ user, recordId }: { user: User; recordId?: string }) {
  const {
    data,
    error,
    setData: setReflections,
  } = useLoad<any>("/me/reflections");
  const { data: messages, setData: setMessages } = useLoad<any>(
    `/conversations/kkuro-${user.id}/messages?limit=100`,
  );
  const [editingAnswer, setEditingAnswer] = useState<any>();
  const [editedText, setEditedText] = useState("");
  const [older, setOlder] = useState<any[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState("");
  const [actionError, setActionError] = useState("");
  const [post, setPost] = useState<Source>();
  useEffect(() => {
    if (recordId)
      api<{ record: Source }>(`/records/${recordId}`)
        .then((r) => setPost(r.record))
        .catch(() => {});
  }, [recordId]);
  const [key, setKey] = useState(crypto.randomUUID());
  // 가장 최근 회고를 3개 질문까지 마쳤고 하루 안이면 응원 장면 (포즈 C)
  const last = data?.sessions?.[0];
  const done =
    last?.status === "completed" &&
    last.questionIndex >= 3 &&
    Date.now() - Date.parse(last.updatedAt) < 86400000;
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
  }, [user.id]);
  useEffect(() => {
    const latest = messages?.items[0];
    if (latest)
      void api(`/conversations/kkuro-${user.id}/read`, "PUT", {
        lastReadMessageId: latest.id,
      }).catch(() => {});
  }, [messages?.items[0]?.id, user.id]);
  useEffect(() => {
    scrollTo(0, document.body.scrollHeight);
  }, [messages?.items[0]?.id, pending]);
  const active = data?.sessions.find(
    (s: any) => s.status === "active" && (!recordId || s.recordId === recordId),
  );
  async function refresh() {
    const [reflections, conversation] = await Promise.all([
      api("/me/reflections"),
      api(`/conversations/kkuro-${user.id}/messages?limit=100`),
    ]);
    setReflections(reflections);
    setMessages(conversation);
  }
  async function start(mode: "manual" | "ai" = "manual", promptId?: string) {
    setBusy(true);
    setActionError("");
    try {
      await api("/reflection-sessions", "POST", {
        ...(recordId ? { recordId } : {}),
        mode,
        ...(promptId ? { promptId } : {}),
      });
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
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
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    setBusy(true);
    try {
      await api(`/reflection-sessions/${active.id}`, "PATCH", {
        action: "finish",
      });
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="꾸로" back="/inbox">
        <LabeledIcon
          icon="mail"
          label="성장 편지"
          onClick={() => go("/letters")}
        />
      </Header>
      <main className="page-content messages">
        <div className="buddy">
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
                  `/conversations/kkuro-${user.id}/messages?cursor=${encodeURIComponent(cursor ?? messages.nextCursor)}`,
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
        {editingAnswer && (
          <form
            className="stack-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api(
                  `/reflection-answers/${editingAnswer.answerId}`,
                  "PATCH",
                  { text: editedText },
                );
                setEditingAnswer(undefined);
                setOlder([]);
                setCursor(undefined);
                await refresh();
              } catch (e) {
                setActionError((e as Error).message);
              }
            }}
          >
            <label>
              회고 답변 고치기
              <textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                maxLength={5000}
                required
              />
            </label>
            <Button type="submit">수정한 답변 저장</Button>
            <button
              type="button"
              className="text-button"
              onClick={() => setEditingAnswer(undefined)}
            >
              수정 취소
            </button>
          </form>
        )}
        <div className="message-list thread">
          {post && (
            <div className="story-reply">
              {post.assets?.[0] && (
                <img src={post.assets[0].url} alt={sourceTitle(post)} />
              )}
              <span>
                {post.tags?.[0] && <small>#{post.tags[0].name}</small>}
                <strong>{sourceTitle(post)}</strong>
              </span>
            </div>
          )}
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
                    onClick={() => start("manual", m.promptId)}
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
                {m.answerId && !m.cancelled && (
                  <div className="message-tools">
                    <button
                      className="icon-button"
                      aria-label="답변 수정"
                      onClick={() => {
                        setEditingAnswer(m);
                        setEditedText(m.text);
                      }}
                    >
                      <Icon name="edit" size={16} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="답변 삭제"
                      onClick={async () => {
                        try {
                          await api(
                            `/reflection-answers/${m.answerId}`,
                            "DELETE",
                          );
                          setOlder([]);
                          setCursor(undefined);
                          await refresh();
                        } catch (e) {
                          setActionError((e as Error).message);
                        }
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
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
            <div className="current-question">
              <div className="session-tools">
                <button
                  className="text-button"
                  aria-label="오늘은 여기까지 할래"
                  onClick={finish}
                  disabled={busy}
                >
                  여기까지 할래
                </button>
              </div>
              <div className="q-row">
                <img className="q-pose" src="/design/kkuro-pose-b.svg" alt="" />
                <div>
                  <span>
                    {active.questionSource === "ai"
                      ? "AI가 만든 회고 질문"
                      : "지금 돌아보는 질문"}{" "}
                    · {active.questionIndex + 1}/3
                  </span>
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
                  나눈 이야기는 '내 기록'에 저장돼. 다음에도 기억에 남는 순간이
                  생기면 기록을 남겨줘.
                </small>
              </div>
            )}
            {recordId && data?.aiAvailable && (
              <p className="helper">
                'AI 질문으로 돌아보기'를 고르면 이 기록의 글과 활동일이 AI에
                전송돼요. 보내고 싶지 않다면 '이 기록 돌아보기'를 고르세요.
              </p>
            )}
            <div className="chips">
              {data?.sessions
                .filter(
                  (s: any) => s.status === "completed" && s.questionIndex < 3,
                )
                .map((s: any) => (
                  <button
                    className="chip"
                    key={s.id}
                    onClick={async () => {
                      try {
                        await api(`/reflection-sessions/${s.id}`, "PATCH", {
                          action: "resume",
                        });
                        await refresh();
                      } catch (e) {
                        setActionError((e as Error).message);
                      }
                    }}
                  >
                    멈춘 회고 이어 하기 · {s.createdAt.slice(0, 10)}
                  </button>
                ))}
              {recordId && data?.aiAvailable && (
                <button
                  className="chip"
                  onClick={() => start("ai")}
                  disabled={busy}
                >
                  {busy ? "질문을 준비하고 있어요" : "AI 질문으로 돌아보기"}
                </button>
              )}
              <button className="chip" onClick={() => start()} disabled={busy}>
                {recordId ? "이 기록 돌아보기" : "새로운 회고 시작하기"}
              </button>
            </div>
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
                  await api(
                    `/conversations/kkuro-${user.id}/messages`,
                    "POST",
                    { text: sent, clientMessageId: key },
                  );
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
          <button onClick={() => go("/preferences")}>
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
function App() {
  const path = usePath();
  const [user, setUser] = useState<User | null>();
  const [authError, setAuthError] = useState("");
  useEffect(() => {
    api("/me")
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setUser(null);
        else setAuthError(e.message);
      });
  }, []);
  const [pathname, query = ""] = path.split("?");
  if (pathname.startsWith("/p/"))
    return <PublicProject token={pathname.split("/")[2]} />;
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
  const record = pathname.match(/^\/(records|artifacts)\/([^/]+)(\/edit)?$/);
  let screen: ReactNode;
  if (pathname === "/records/new" || pathname === "/artifacts/new")
    screen = (
      <SourceForm
        key={pathname}
        kind={pathname.startsWith("/records") ? "record" : "artifact"}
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
      />
    );
  else if (pathname === "/library") screen = <Archive />;
  else if (pathname.startsWith("/projects/"))
    screen = (
      <ProjectPage
        key={pathname}
        tagId={pathname.split("/")[2]}
        nickname={user.nickname}
      />
    );
  else if (pathname === "/messages")
    screen = (
      <Messages
        user={user}
        recordId={new URLSearchParams(query).get("record") ?? undefined}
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
        (href === "/inbox" && pathname.startsWith("/conversations"));
  const nav = [
    ["/", "home", "피드"],
    ["/library", "folder", "내 기록"],
    ["/inbox", "send", "메시지"],
    ["/profile", "user", "마이페이지"],
  ];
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
      <div className="screen">{screen}</div>
      <nav aria-label="주요 메뉴" className="main-nav">
        {nav.map(([href, icon, label]) => (
          <button
            key={href}
            className={isActive(href) ? "active" : ""}
            aria-current={isActive(href) ? "page" : undefined}
            onClick={() => go(href)}
          >
            <Icon name={icon} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <AiConsentHost />
  </React.StrictMode>,
);
