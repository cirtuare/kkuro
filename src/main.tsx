import React, {
  useEffect,
  useRef,
  useState,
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
  type Section,
  type Draft,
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
  sourceTitle,
  dateLabel,
} from "./ui";
import { SourceExtras, Inbox, HumanChat, Invitations } from "./community";
import {
  Preferences,
  Safety,
  Notifications,
  ProfilePhoto,
  CloseAccount,
} from "./settings";
import { Letters, LetterPage, EvidencePage, AssistantPanel } from "./writing";
import { Archive } from "./library";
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
              "탈퇴 확인 시간이 지났어요. 마이페이지에서 다시 시작해주세요.",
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
          const name =
            data.user?.user_metadata?.full_name ??
            data.user?.user_metadata?.name;
          result = await api("/auth/signup", "POST", {
            accountProof,
            nickname:
              typeof name === "string"
                ? name.trim().slice(0, 40) || "꾸로 친구"
                : "꾸로 친구",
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
          <span className="eyebrow">우리의 순간, 나의 이야기</span>
          <h1>
            작은 기록이 모여,
            <br />
            나를 보여주는
            <br />
            이야기가 되도록.
          </h1>
          <p>
            사진 한 장에서 시작해도 좋아.
            <br />
            꾸로와 돌아보고, 나만의 웹사이트로 이어가자.
          </p>
        </div>
        <img
          src="/kkuro.svg"
          className="login-mascot"
          alt="기록을 함께 돌아보는 친구 꾸로"
        />
        <span className="login-footer">기록 · 회고 · 나의 웹사이트</span>
      </section>
      <section className="login-form">
        <img src="/kkuro.svg" className="small-mascot" alt="" />
        <h2>안녕, 기다리고 있었어.</h2>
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
          공유할 내용은 웹사이트에서 직접 골라요.
        </p>
      </section>
    </main>
  );
}

function SourceCard({ source }: { source: Source }) {
  return (
    <article className="record-card">
      <div className="record-meta">
        <span className="avatar">
          {source.author?.profileImageUrl ? (
            <img src={source.author.profileImageUrl} alt="" />
          ) : (
            (source.author?.nickname.slice(0, 1) ?? "나")
          )}
        </span>
        <div>
          <strong>{source.author?.nickname ?? "나의 기록"}</strong>
          <span>
            {dateLabel(source.activityDate)} ·{" "}
            {source.visibility === "participants" ? "참여자 공개" : "나만 보기"}
          </span>
        </div>
        <button
          className="icon-button"
          onClick={() =>
            go(
              `/${source.kind === "artifact" ? "artifacts" : "records"}/${source.id}`,
            )
          }
          aria-label={`${sourceTitle(source)} 자세히 보기`}
        >
          <Icon name="arrow" size={18} />
        </button>
      </div>
      <button
        className="record-open"
        onClick={() =>
          go(
            `/${source.kind === "artifact" ? "artifacts" : "records"}/${source.id}`,
          )
        }
      >
        {source.assets?.find((a) => a.mimeType.startsWith("image/")) ? (
          <img
            className="record-photo"
            src={
              source.assets.find((a) => a.mimeType.startsWith("image/"))!.url
            }
            alt={sourceTitle(source)}
          />
        ) : (
          <div className="artifact-cover">
            <span>PROJECT / ARCHIVE</span>
            <h2>{sourceTitle(source)}</h2>
            <Icon name="link" size={32} />
          </div>
        )}
        <h2>{sourceTitle(source)}</h2>
      </button>
      {source.caption?.includes("\n") && (
        <p className="record-copy">
          {source.caption.split("\n").slice(1).join("\n")}
        </p>
      )}
      <div className="tag-row">
        {source.tags?.map((t) => (
          <span className="tag" key={t.id}>
            #{t.name}
          </span>
        ))}
      </div>
    </article>
  );
}
function Feed() {
  const [tagId, setTagId] = useState("");
  const { data: projectTags } = useLoad<any>("/tags?limit=100");
  const { data, error, reload } = useLoad<{
    items: Source[];
    nextCursor: string | null;
  }>(`/feed${tagId ? "?tagIds=" + encodeURIComponent(tagId) : ""}`);
  const [scope, setScope] = useState("mine");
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
  const all = [...(data?.items ?? []), ...extra];
  const shown = all;
  return (
    <>
      <Header title="꾸로">
        <button className="text-button" onClick={() => go("/notifications")}>
          알림
        </button>
        <button
          className="icon-button"
          aria-label="DM 목록 열기"
          onClick={() => go("/inbox")}
        >
          <Icon name="chat" />
        </button>
      </Header>
      <main className="page-content feed">
        <div className="segmented">
          <button
            className={scope === "mine" ? "active" : ""}
            onClick={() => {
              setScope("mine");
              setTagId("");
              setExtra([]);
              setCursor(undefined);
            }}
          >
            나의 기록
          </button>
          <button
            className={scope === "tag" ? "active" : ""}
            onClick={() => setScope("tag")}
          >
            프로젝트 태그
          </button>
        </div>
        {scope === "tag" && (
          <label className="tag-filter">
            프로젝트 태그
            <select
              value={tagId}
              onChange={(e) => {
                setTagId(e.target.value);
                setExtra([]);
                setCursor(undefined);
              }}
            >
              <option value="">전체 프로젝트</option>
              {projectTags?.items.map((t: Tag) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="write-prompt" onClick={() => go("/records/new")}>
          <Icon name="plus" />
          <span>오늘의 순간을 남겨볼까?</span>
          <Icon name="arrow" size={18} />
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
          <Empty title="오늘의 첫 순간을 남겨볼까?">
            완벽한 문장보다 사진 한 장이면 충분해.
          </Empty>
        )}
        {(cursor === undefined ? data?.nextCursor : cursor) && (
          <Button secondary onClick={more}>
            기록 더 보기
          </Button>
        )}
        <button className="reflection-banner" onClick={() => go("/messages")}>
          <img src="/kkuro.svg" alt="" />
          <span>
            <strong>그 순간의 이야기가 궁금해</strong>
            <small>꾸로와 이야기하며 나의 역할을 찾아봐.</small>
          </span>
          <Icon name="arrow" size={18} />
        </button>
        <p className="quiet-footer">
          지나온 순간이, 나를 설명하는 힘이 되도록.
        </p>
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
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [tagName, setTagName] = useState("");
  const [visibility, setVisibility] = useState("private");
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
                ? "사진으로 순간을 담아줘"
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
                결과물 링크 <span className="optional">선택</span>
                <input
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://"
                />
              </label>
            </>
          )}
          <label>
            {kind === "record" ? "한 줄 이야기" : "결과물 이야기"}{" "}
            <span className="optional">선택</span>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="어떤 순간이었어? 짧게 적어도 괜찮아."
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
          <p className="helper">
            기록은 나에게만 보여요. 웹사이트에서 골라 링크로 공유할 수 있어요.
          </p>
          <label>
            공개 범위
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="private">나만 보기</option>
              <option value="participants">수락한 참여자</option>
            </select>
          </label>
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
                연결한 기록의 수락 참여자가 참여자 공개 결과물을 함께 볼 수
                있어요.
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
              <SourceExtras
                source={s}
                user={user}
                details={data}
                reload={reload}
              />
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
                  {kind === "record" && (
                    <button
                      className="reflection-banner"
                      onClick={() => go(`/messages?record=${s.id}`)}
                    >
                      <img src="/kkuro.svg" alt="" />
                      <span>
                        <strong>이 순간, 같이 돌아볼까?</strong>
                        <small>그때 내가 맡은 일을 이야기로 남겨봐.</small>
                      </span>
                      <Icon name="arrow" size={18} />
                    </button>
                  )}
                  <Button
                    secondary
                    onClick={async () => {
                      try {
                        const r = await api("/site-drafts", "POST", {
                          evidenceIds: [s.evidenceId],
                        });
                        go(`/site/edit/${r.draft.id}`);
                      } catch (e) {
                        setActionError((e as Error).message);
                      }
                    }}
                  >
                    웹사이트에 담기 <Icon name="globe" size={18} />
                  </Button>
                  {remove ? (
                    <div className="confirm-box">
                      <p>
                        기록을 삭제하면 연결된 웹사이트와 공유 화면에서도 사용할
                        수 없어요.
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
  const [actionError, setActionError] = useState("");
  const [key, setKey] = useState(crypto.randomUUID());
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
      <Header title="꾸로와 회고" back="/inbox">
        <button className="text-button" onClick={() => go("/letters")}>
          성장 편지
        </button>
        <img className="header-mascot" src="/kkuro.svg" alt="" />
      </Header>
      <main className="page-content messages">
        <div className="chat-intro">
          <img src="/kkuro.svg" alt="" />
          <h2>
            네가 지나온 순간을
            <br />
            조금 더 알고 싶어.
          </h2>
          <p>정답은 없어. 떠오르는 이야기부터 시작하자.</p>
        </div>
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
        <div className="message-list">
          {[
            ...new Map(
              [...(messages?.items ?? []), ...older].map((m) => [m.id, m]),
            ).values(),
          ]
            .sort((a, b) => a.sequence - b.sequence)
            .map((m: any) => (
              <div
                key={m.id}
                className={`message ${m.sender === "user" ? "mine" : "theirs"}`}
              >
                <span>{m.sender === "user" ? "나" : "꾸로"}</span>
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
                  <div className="button-row">
                    <Button
                      secondary
                      disabled={busy}
                      onClick={() => start("manual", m.promptId)}
                    >
                      질문에 답하기
                    </Button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          await api(`/prompts/${m.promptId}`, "PATCH", {
                            action: "snooze",
                            resumeAt: new Date(
                              Date.now() + 86400000,
                            ).toISOString(),
                          });
                          await refresh();
                        } catch (e) {
                          setActionError((e as Error).message);
                        }
                      }}
                    >
                      내일 답할래
                    </button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          await api(`/prompts/${m.promptId}`, "PATCH", {
                            action: "skip",
                          });
                          await refresh();
                        } catch (e) {
                          setActionError((e as Error).message);
                        }
                      }}
                    >
                      이번 질문 건너뛰기
                    </button>
                  </div>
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
                  <div className="button-row">
                    <button
                      className="text-button"
                      onClick={() => {
                        setEditingAnswer(m);
                        setEditedText(m.text);
                      }}
                    >
                      답변 수정
                    </button>
                    <button
                      className="text-button"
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
                      답변 삭제
                    </button>
                  </div>
                )}
                {m.sender === "user" && !m.answerId && !m.cancelled && (
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await api(`/messages/${m.id}`, "DELETE");
                        setOlder([]);
                        setCursor(undefined);
                        await refresh();
                      } catch (e) {
                        setActionError((e as Error).message);
                      }
                    }}
                  >
                    전송 취소
                  </button>
                )}
                {m.skipped && <small>건너뛴 질문</small>}
              </div>
            ))}
        </div>
        {active ? (
          <>
            <div className="current-question">
              <span>
                {active.questionSource === "ai"
                  ? "AI가 만든 회고 질문"
                  : "지금 돌아보는 질문"}{" "}
                · {active.questionIndex + 1}/3
              </span>
              <p>{active.question?.text}</p>
            </div>
            <form onSubmit={send} className="chat-composer">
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
                rows={3}
                required
                maxLength={5000}
              />
              <Button type="submit" disabled={busy || !text.trim()}>
                {busy ? "보내는 중" : "답변 보내기"}{" "}
                <Icon name="arrow" size={18} />
              </Button>
            </form>
            <button
              className="text-button"
              disabled={busy}
              onClick={async () => {
                try {
                  await api(`/reflection-sessions/${active.id}`, "PATCH", {
                    action: "skip_question",
                    questionId: active.question.id,
                  });
                  await refresh();
                } catch (e) {
                  setActionError((e as Error).message);
                }
              }}
            >
              이 질문 건너뛰기
            </button>
            <button className="text-button" onClick={finish} disabled={busy}>
              오늘은 여기까지 할래
            </button>
          </>
        ) : (
          <div className="chat-next">
            <form
              className="stack-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setActionError("");
                try {
                  await api(
                    `/conversations/kkuro-${user.id}/messages`,
                    "POST",
                    { text, clientMessageId: key },
                  );
                  setText("");
                  setKey(crypto.randomUUID());
                  await refresh();
                } catch (e) {
                  setActionError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                꾸로에게 이야기하기
                <textarea
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setKey(crypto.randomUUID());
                  }}
                  maxLength={5000}
                  required
                />
              </label>
              <Button type="submit" disabled={busy || !text.trim()}>
                꾸로에게 보내기
              </Button>
            </form>
            {data?.sessions
              .filter(
                (s: any) => s.status === "completed" && s.questionIndex < 3,
              )
              .map((s: any) => (
                <Button
                  secondary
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
                </Button>
              ))}
            {recordId && data?.aiAvailable && (
              <>
                <p className="helper">
                  이 기록의 글과 활동일을 AI에 보내 나에게 맞는 질문 3개를
                  만들어요.
                </p>
                <Button onClick={() => start("ai")} disabled={busy}>
                  {busy ? "질문을 준비하고 있어요" : "AI 질문으로 돌아보기"}
                </Button>
              </>
            )}
            <Button onClick={() => start()} disabled={busy}>
              {recordId ? "이 기록 돌아보기" : "새로운 회고 시작하기"}
            </Button>
            {data?.answers.length > 0 && (
              <Button secondary onClick={() => go("/site")}>
                내 이야기로 웹사이트 만들기
              </Button>
            )}
          </div>
        )}
      </main>
    </>
  );
}

function SiteSections({
  sections,
  shareToken,
}: {
  sections: Section[];
  shareToken?: string;
}) {
  return (
    <div className="site-sections">
      {sections.map((s, index) => (
        <section
          className={`site-section ${s.layout === "split" ? "split" : ""}`}
          key={s.id}
        >
          <div>
            <span className="section-index">
              {String(index + 1).padStart(2, "0")} / MY STORY
            </span>
            <p className="section-prose">{s.text}</p>
          </div>
          {!!s.sources?.length && (
            <div className="evidence-grid">
              {s.sources.map((source) => (
                <div className="evidence-card" key={source.id}>
                  {source.assets
                    ?.filter((a) => a.mimeType.startsWith("image/"))
                    .map((a) => (
                      <img
                        key={a.id}
                        src={a.url + (shareToken ? "?share=" + shareToken : "")}
                        alt={sourceTitle(source)}
                      />
                    ))}
                  <h3>{sourceTitle(source)}</h3>
                  {!shareToken && (
                    <button
                      className="text-button"
                      onClick={() => go(`/evidence/${source.evidenceId}`)}
                    >
                      원본 자료 열기
                    </button>
                  )}
                  {source.kind === "reflection_answer" && <p>{source.text}</p>}
                  {source.url && (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      결과물 원본 <Icon name="arrow" size={16} />
                    </a>
                  )}
                  {source.assets
                    ?.filter((a) => a.mimeType === "application/pdf")
                    .map((a) => (
                      <a
                        key={a.id}
                        href={
                          a.url + (shareToken ? "?share=" + shareToken : "")
                        }
                      >
                        {a.filename}
                      </a>
                    ))}
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
function Site({ user }: { user: User }) {
  const drafts = usePaged<Draft>("/me/site-drafts");
  const chapters = useLoad<any>("/me/site/chapters");
  const { data, error } = useLoad<any>("/me/site");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  async function edit() {
    setBusy(true);
    try {
      const r = await api("/site-drafts", "POST", {
        baseSiteVersion: data.site.version,
      });
      go(`/site/edit/${r.draft.id}`);
    } catch (e) {
      setActionError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="나의 웹사이트" />
      <main className="page-content site-home">
        <div className="site-intro">
          <span className="eyebrow">MY LITTLE WEBSITE</span>
          <h2>
            나의 순간이,
            <br />
            하나의 이야기가 되는 곳.
          </h2>
          <p>기록과 회고를 골라 나다운 페이지를 만들어봐.</p>
          <img src="/kkuro.svg" alt="" />
        </div>
        <ErrorBox message={error || actionError} />
        {!data && !error ? (
          <Loading />
        ) : (
          data && (
            <>
              <div className="button-row">
                <Button onClick={edit} disabled={busy}>
                  <Icon name="edit" size={18} />
                  {data.site.version
                    ? "웹사이트 이어서 쓰기"
                    : "첫 웹사이트 만들기"}
                </Button>
                {data.site.sections.length > 0 && (
                  <Button secondary onClick={() => go("/site/share")}>
                    공유 미리보기
                  </Button>
                )}
              </div>
              {!!drafts.data?.items.length && (
                <section className="draft-recovery">
                  <h2>작성 중인 초안</h2>
                  {drafts.data.items.map((d) => (
                    <button
                      className="person-row"
                      key={d.id}
                      onClick={() => go(`/site/edit/${d.id}`)}
                    >
                      <span>
                        {d.sections[0]?.text.slice(0, 50) || "새로운 이야기"}
                      </span>
                      <span>이어서 작성 ↗</span>
                    </button>
                  ))}
                  {drafts.data.nextCursor && (
                    <Button secondary onClick={drafts.more}>
                      초안 더 보기
                    </Button>
                  )}
                </section>
              )}
              {!!chapters.data?.items.length && (
                <section className="chapter-list">
                  <h2>프로젝트와 시간으로 모아보기</h2>
                  {chapters.data.items.map((c: any) => (
                    <details key={c.id}>
                      <summary>
                        {c.title}
                        <span>{c.items.length}개의 순간</span>
                      </summary>
                      <div>
                        {c.items.map((s: Source) => (
                          <button
                            className="person-row"
                            key={s.id}
                            onClick={() =>
                              go(
                                `/${s.kind === "record" ? "records" : "artifacts"}/${s.id}`,
                              )
                            }
                          >
                            <span>{sourceTitle(s)}</span>
                            <small>{s.activityDate}</small>
                          </button>
                        ))}
                      </div>
                    </details>
                  ))}
                </section>
              )}
              {data.site.sections.length > 0 ? (
                <>
                  <div className="saved-site-header">
                    <span>{user.nickname}의 웹사이트</span>
                    <small>저장된 버전 {data.site.version}</small>
                  </div>
                  {Object.values(data.evidenceStatus).some(
                    (s) => s !== "current",
                  ) && (
                    <p className="notice">
                      연결한 원본이 바뀌었어요. 편집 화면에서 자료를 다시
                      확인해주세요.
                    </p>
                  )}
                  <SiteSections sections={data.renderedSections} />
                </>
              ) : (
                <Empty title="너만의 이야기를 엮어볼까?">
                  사진 기록과 회고를 고르고,
                  <br />
                  직접 쓴 문장으로 페이지를 채워줘.
                </Empty>
              )}
            </>
          )
        )}
      </main>
    </>
  );
}

function Editor({ draftId }: { draftId: string }) {
  const { data, error, setData } = useLoad<{ draft: Draft }>(
    `/site-drafts/${draftId}`,
  );
  const [sourceQuery, setSourceQuery] = useState("");
  const [sourceKind, setSourceKind] = useState("");
  const [sourceOrder, setSourceOrder] = useState("desc");
  const materials = usePaged<Source>(
    `/me/materials?q=${encodeURIComponent(sourceQuery)}&kinds=${sourceKind}&order=${sourceOrder}&sortBy=activityDate`,
  );
  const [selected, setSelected] = useState<string>();
  const [text, setText] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [layout, setLayout] = useState("stack");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [preview, setPreview] = useState<any>();
  const [ack, setAck] = useState(false);
  const draft = data?.draft;
  const sources: Source[] = materials.data?.items ?? [];
  useEffect(() => {
    if (draft && !selected) {
      const section = draft.sections[0];
      setSelected(section?.id ?? crypto.randomUUID());
      setText(section?.text ?? "");
      setEvidenceIds(section?.evidenceIds ?? draft.evidenceIds);
      setLayout(section?.layout ?? "stack");
    }
  }, [draft, selected]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    const navigate = (e: Event) => {
      if (
        dirty &&
        !window.confirm("아직 초안에 반영하지 않은 내용이 있어요. 나갈까요?")
      )
        e.preventDefault();
    };
    window.addEventListener("before-navigate", navigate);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("before-navigate", navigate);
    };
  }, [dirty]);
  function select(s?: Section) {
    if (
      dirty &&
      !window.confirm(
        "아직 초안에 반영하지 않은 내용이 있어요. 바꾸지 않고 다른 섹션을 열까요?",
      )
    )
      return;
    setSelected(s?.id ?? crypto.randomUUID());
    setText(s?.text ?? "");
    setEvidenceIds(s?.evidenceIds ?? []);
    setLayout(s?.layout ?? "stack");
    setDirty(false);
    setPreview(undefined);
    setMessage("");
  }
  async function saveSection() {
    if (!draft || !selected) throw Error("초안을 불러오는 중이에요.");
    const r = await api(
      `/site-drafts/${draftId}/sections/${selected}`,
      "PATCH",
      {
        expectedVersion: draft.version,
        action: "upsert",
        type: "text",
        text,
        evidenceIds,
        layout,
      },
    );
    const next = { ...draft, version: r.draftVersion, sections: r.sections };
    setData({ draft: next });
    setDirty(false);
    return next;
  }
  async function update() {
    setBusy(true);
    setActionError("");
    try {
      await saveSection();
      setMessage("초안에 반영했어요.");
      setPreview(undefined);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function showPreview() {
    setBusy(true);
    setActionError("");
    try {
      if (dirty || !draft?.sections.some((s) => s.id === selected))
        await saveSection();
      const p = await api(`/site-drafts/${draftId}/preview`);
      setPreview(p);
      setAck(false);
      setMessage("아래 미리보기에서 글과 연결 자료를 확인해주세요.");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!draft || !preview) return;
    setBusy(true);
    setActionError("");
    try {
      await api(`/site-drafts/${draftId}/apply`, "POST", {
        expectedVersion: preview.draftVersion,
        expectedSiteVersion: draft.baseSiteVersion,
        ...(ack
          ? { acknowledgedEvidenceVersions: preview.evidenceVersions }
          : {}),
      });
      go("/site");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!draft || !selected) return;
    setBusy(true);
    try {
      const r = await api(
        `/site-drafts/${draftId}/sections/${selected}`,
        "PATCH",
        { expectedVersion: draft.version, action: "remove" },
      );
      setData({
        draft: { ...draft, version: r.draftVersion, sections: r.sections },
      });
      setSelected(undefined);
      setDirty(false);
      setPreview(undefined);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function change() {
    setDirty(true);
    setPreview(undefined);
    setMessage("");
  }
  const previewSection: Section = {
    id: selected ?? "",
    type: "text",
    text,
    evidenceIds,
    layout,
    sources: sources.filter((s) => evidenceIds.includes(s.evidenceId)),
  };
  return (
    <div className="editor-page">
      <Header title="웹사이트 작성" back="/site">
        <Button onClick={showPreview} disabled={busy || !draft}>
          저장 전 미리보기
        </Button>
      </Header>
      <ErrorBox message={error || actionError} />
      {!draft && !error ? (
        <Loading />
      ) : (
        draft && (
          <div className="editor-grid">
            <aside className="source-picker">
              <h2>내 기록에서 가져오기</h2>
              <p>이 문단에 연결할 자료를 골라줘.</p>
              <label>
                자료 검색
                <input
                  value={sourceQuery}
                  onChange={(e) => setSourceQuery(e.target.value)}
                  placeholder="기록과 회고에서 찾기"
                />
              </label>
              <label>
                자료 종류
                <select
                  value={sourceKind}
                  onChange={(e) => setSourceKind(e.target.value)}
                >
                  <option value="">모든 자료</option>
                  <option value="record">과정 기록</option>
                  <option value="artifact">결과물</option>
                  <option value="reflection">회고</option>
                  <option value="letter">선택한 편지 문단</option>
                  <option value="contribution">내 역할</option>
                </select>
              </label>
              <label>
                자료 순서
                <select
                  value={sourceOrder}
                  onChange={(e) => setSourceOrder(e.target.value)}
                >
                  <option value="desc">최신순</option>
                  <option value="asc">오래된순</option>
                </select>
              </label>
              <ErrorBox message={materials.error} />
              {evidenceIds
                .filter(
                  (key) => !sources.some((source) => source.evidenceId === key),
                )
                .map((key) => (
                  <div className="notice" key={key}>
                    <p>이전에 연결한 자료가 바뀌었거나 목록에 없어요.</p>
                    <button
                      className="text-button"
                      onClick={() => {
                        setEvidenceIds((x) => x.filter((id) => id !== key));
                        change();
                      }}
                    >
                      이 연결 빼기
                    </button>
                  </div>
                ))}
              {sources.length ? (
                sources.map((s) => (
                  <label
                    className={`source-choice ${evidenceIds.includes(s.evidenceId) ? "checked" : ""}`}
                    key={s.id}
                  >
                    <input
                      type="checkbox"
                      checked={evidenceIds.includes(s.evidenceId)}
                      onChange={(e) => {
                        setEvidenceIds((x) =>
                          e.target.checked
                            ? [...x, s.evidenceId]
                            : x.filter((i) => i !== s.evidenceId),
                        );
                        change();
                      }}
                    />
                    <span>
                      <strong>{sourceTitle(s)}</strong>
                      {s.assets?.[0]?.mimeType.startsWith("image/") && (
                        <img src={s.assets[0].url} alt="" />
                      )}
                      <small>
                        {s.kind === "reflection_answer"
                          ? "나의 회고"
                          : s.kind === "artifact"
                            ? "결과물"
                            : "과정 기록"}
                      </small>
                    </span>
                  </label>
                ))
              ) : (
                <p className="helper">먼저 기록이나 회고를 남겨봐.</p>
              )}
              {materials.data?.nextCursor && (
                <Button secondary onClick={materials.more}>
                  자료 더 보기
                </Button>
              )}
            </aside>
            <main className="editor-main">
              <div className="section-tabs">
                {draft.sections.map((s, i) => (
                  <button
                    key={s.id}
                    className={selected === s.id ? "active" : ""}
                    onClick={() => select(s)}
                    disabled={busy}
                  >
                    {i + 1}번째 이야기
                  </button>
                ))}
                <button onClick={() => select()} disabled={busy}>
                  <Icon name="plus" size={16} />
                  섹션 추가
                </button>
              </div>
              <div className="editor-paper">
                <div className="paper-label">
                  {draft.sections.findIndex((s) => s.id === selected) + 1 ||
                    draft.sections.length + 1}{" "}
                  / 나의 이야기
                </div>
                <label>
                  직접 써보기
                  <textarea
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      change();
                    }}
                    rows={7}
                    maxLength={10000}
                    placeholder="그때 나는 어떤 일을 했고, 무엇을 배웠을까?"
                  />
                </label>
                <label>
                  글과 자료 배치
                  <select
                    value={layout}
                    onChange={(e) => {
                      setLayout(e.target.value);
                      change();
                    }}
                  >
                    <option value="stack">위아래로 차곡차곡</option>
                    <option value="split">글과 자료를 나란히</option>
                  </select>
                </label>
                <div className="button-row">
                  {draft.sections.some((s) => s.id === selected) &&
                    ["앞으로", "뒤로"].map((label, direction) => (
                      <button
                        key={label}
                        className="text-button"
                        disabled={busy || dirty}
                        onClick={async () => {
                          try {
                            const index = draft.sections.findIndex(
                              (s) => s.id === selected,
                            );
                            const position = Math.max(
                              0,
                              Math.min(
                                draft.sections.length - 1,
                                index + (direction ? 1 : -1),
                              ),
                            );
                            const r = await api(
                              `/site-drafts/${draftId}/sections/${selected}`,
                              "PATCH",
                              {
                                expectedVersion: draft.version,
                                action: "upsert",
                                position,
                              },
                            );
                            setData({
                              draft: {
                                ...draft,
                                version: r.draftVersion,
                                sections: r.sections,
                              },
                            });
                          } catch (e) {
                            setActionError((e as Error).message);
                          }
                        }}
                      >
                        섹션 {label}
                      </button>
                    ))}
                  <Button onClick={update} disabled={busy}>
                    초안에 반영
                  </Button>
                  {draft.sections.some((s) => s.id === selected) && (
                    <Button secondary onClick={remove} disabled={busy}>
                      섹션 빼기
                    </Button>
                  )}
                </div>
              </div>
              <p className="helper">
                {dirty
                  ? "아직 초안에 반영하지 않은 내용이 있어요."
                  : message || "글을 쓰고 자료를 골라 초안에 반영해주세요."}
              </p>
              <AssistantPanel
                draftId={draftId}
                sectionId={selected}
                prepare={async () =>
                  dirty || !draft.sections.some((s) => s.id === selected)
                    ? saveSection()
                    : draft
                }
                onReady={(next) => {
                  setData({ draft: next });
                  setPreview(undefined);
                  if (dirty)
                    setActionError(
                      "도우미 결과가 초안에 저장됐어요. 입력 중인 글은 화면에 남겨뒀으니 확인 후 반영해주세요.",
                    );
                  else {
                    setSelected(undefined);
                    setMessage("도우미의 제안을 확인해주세요.");
                  }
                }}
              />
              <div className="live-preview">
                <span className="eyebrow">현재 섹션 미리보기</span>
                <SiteSections sections={[previewSection]} />
              </div>
              {preview && (
                <div className="save-preview" tabIndex={-1}>
                  <h2>이 모습으로 저장할까?</h2>
                  <SiteSections sections={preview.renderedSections} />
                  {Object.values(preview.evidenceStatus).includes(
                    "review_required",
                  ) && (
                    <label className="acknowledge">
                      <input
                        type="checkbox"
                        checked={ack}
                        onChange={(e) => setAck(e.target.checked)}
                      />
                      바뀐 원본과 문장을 확인했어요.
                    </label>
                  )}
                  {Object.values(preview.evidenceStatus).includes(
                    "unavailable",
                  ) && (
                    <p className="error">
                      사용할 수 없는 자료를 섹션에서 빼주세요.
                    </p>
                  )}
                  <Button
                    onClick={apply}
                    disabled={
                      busy ||
                      Object.values(preview.evidenceStatus).includes(
                        "unavailable",
                      ) ||
                      (Object.values(preview.evidenceStatus).includes(
                        "review_required",
                      ) &&
                        !ack)
                    }
                  >
                    이대로 웹사이트 저장
                  </Button>
                </div>
              )}
            </main>
            <aside className="editor-guide">
              <img src="/kkuro.svg" alt="" />
              <h2>조금씩, 나답게.</h2>
              <p>
                어떤 일을 했는지보다
                <br />그 안에서 네가 무엇을 했는지
                <br />
                들려주면 더 좋은 이야기가 돼.
              </p>
              <ol>
                <li>내가 맡은 일</li>
                <li>어려움을 바꿔본 과정</li>
                <li>다음에 해보고 싶은 것</li>
              </ol>
              <p className="helper">
                연결한 원본이 바뀌면 저장하기 전에 다시 확인할 수 있어.
              </p>
            </aside>
          </div>
        )
      )}
    </div>
  );
}

function Share() {
  const { data, error } = useLoad<any>("/me/site");
  const { data: shares, reload } = useLoad<any>("/me/site/shares");
  const [selected, setSelected] = useState<string[]>([]);
  const [hiddenMaterials, setHiddenMaterials] = useState<string[]>([]);
  const [preview, setPreview] = useState<any>();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState(false);
  async function check() {
    setBusy(true);
    try {
      setPreview(
        await api(
          `/me/site/preview?siteVersion=${data.site.version}&sectionIds=${selected.join(",")}&evidenceIds=${[...new Set<string>(data.site.sections.filter((s: Section) => selected.includes(s.id)).flatMap((s: Section) => s.evidenceIds))].filter((key) => !hiddenMaterials.includes(key)).join(",")}`,
        ),
      );
      setLink("");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function issue() {
    setBusy(true);
    try {
      const r = await api("/me/site/shares", "POST", {
        previewToken: preview.previewToken,
        expectedSiteVersion: data.site.version,
      });
      setLink(r.shareUrl);
      setPreview(undefined);
      reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="공유 미리보기" back="/site" />
      <main className="page-content">
        <p className="page-intro">
          보여주고 싶은 이야기만 골라줘.
          <br />
          <strong>확인한 모습으로 링크를 만들어요.</strong>
        </p>
        <ErrorBox message={error || actionError} />
        <div className="share-choices">
          {data?.site.sections.map((s: Section, i: number) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={(e) => {
                  setSelected((x) =>
                    e.target.checked
                      ? [...x, s.id]
                      : x.filter((id) => id !== s.id),
                  );
                  setPreview(undefined);
                }}
              />
              <span>
                {i + 1}번째 이야기
                <strong>{s.text.slice(0, 80) || "자료 모음"}</strong>
              </span>
            </label>
          ))}
        </div>
        {!!selected.length && (
          <div className="share-materials">
            <h2>함께 보여줄 원본 자료</h2>
            <p className="helper">
              자료를 빼면 사진과 원본 카드가 숨겨져요. 글은 원본의 사용 권한이
              유지될 때만 공개돼요.
            </p>
            {[
              ...new Map<string, Source>(
                data.renderedSections
                  .filter((s: Section) => selected.includes(s.id))
                  .flatMap((s: Section) =>
                    (s.sources ?? []).map(
                      (source) =>
                        [source.evidenceId, source] as [string, Source],
                    ),
                  ),
              ).values(),
            ].map((source) => (
              <label className="check-label" key={source.evidenceId}>
                <input
                  type="checkbox"
                  checked={!hiddenMaterials.includes(source.evidenceId)}
                  onChange={(e) => {
                    setHiddenMaterials(
                      e.target.checked
                        ? hiddenMaterials.filter(
                            (key) => key !== source.evidenceId,
                          )
                        : [...hiddenMaterials, source.evidenceId],
                    );
                    setPreview(undefined);
                  }}
                />
                {sourceTitle(source)}
              </label>
            ))}
          </div>
        )}
        <Button onClick={check} disabled={busy || !selected.length}>
          공개될 화면 확인하기
        </Button>
        {preview && (
          <div className="share-preview">
            <SiteSections sections={preview.publicSections} />
            {preview.excludedItems.length > 0 && (
              <p className="notice">
                바뀌었거나 사용할 수 없는 원본이 연결된 문단은 공유에서
                제외돼요.
              </p>
            )}
            <Button
              onClick={issue}
              disabled={busy || !preview.publicSections.length}
            >
              확인했어요, 공유 링크 만들기
            </Button>
          </div>
        )}
        {link && (
          <div className="share-link">
            <label>
              나의 공유 링크
              <input readOnly value={link} />
            </label>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                } catch {
                  setActionError("위 링크를 선택해 직접 복사해주세요.");
                }
              }}
            >
              {copied ? "복사했어요" : "링크 복사"}
            </Button>
            <a href={link} target="_blank" rel="noopener noreferrer">
              공개 화면 열기 ↗
            </a>
          </div>
        )}
        <h2 className="subheading">만들었던 공유 링크</h2>
        {shares?.items.map((s: any) => (
          <div className="share-item" key={s.id}>
            <span>
              {new Date(s.createdAt).toLocaleDateString("ko-KR")} · 버전{" "}
              {s.snapshotVersion}
            </span>
            {s.revoked ? (
              <small>공유 종료</small>
            ) : (
              <button
                className="text-button"
                onClick={async () => {
                  try {
                    await api(`/me/site/shares/${s.id}`, "DELETE");
                    reload();
                  } catch (e) {
                    setActionError((e as Error).message);
                  }
                }}
              >
                공유 종료하기
              </button>
            )}
          </div>
        ))}
      </main>
    </>
  );
}
function PublicSite({ token }: { token: string }) {
  const { data, error } = useLoad<any>(`/sites/${token}`);
  return (
    <main className="public-site">
      <header>
        <a className="wordmark" href="/">
          꾸로
        </a>
        <span>MY STORY</span>
      </header>
      <ErrorBox message={error} />
      {!data && !error ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="public-hero">
              <span className="eyebrow">작은 순간들이 모여</span>
              <h1>
                {data.profile.nickname}의<br />
                이야기.
              </h1>
              <p>
                {data.profile.bio || "기록하고, 돌아보고, 나만의 이야기로."}
              </p>
            </div>
            {data.sections.length ? (
              <SiteSections sections={data.sections} shareToken={token} />
            ) : (
              <Empty title="지금은 공개된 이야기가 없어요.">
                작성자가 자료를 다시 확인하고 있어요.
              </Empty>
            )}
            <footer>꾸로 · 함께한 순간을 나만의 이야기로</footer>
          </>
        )
      )}
    </main>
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
      <Header title="마이페이지" />
      <main className="page-content">
        <div className="profile-heading">
          <span className="avatar large">{nickname.slice(0, 1)}</span>
          <h2>{user.nickname}</h2>
          <p>조금씩 알아가는 나의 이야기.</p>
        </div>
        <ProfilePhoto user={user} setUser={setUser} />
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
          <Button type="submit" disabled={busy}>
            {saved ? "저장했어요" : "프로필 저장"}
          </Button>
        </form>
        <div className="profile-links">
          <button onClick={() => go("/preferences")}>
            질문과 알림 설정 <Icon name="arrow" size={18} />
          </button>
          <button onClick={() => go("/safety")}>
            차단과 신고 내역 <Icon name="arrow" size={18} />
          </button>
          <button onClick={() => go("/notifications")}>
            알림함 <Icon name="arrow" size={18} />
          </button>
          <button onClick={() => go("/library")}>
            내가 남긴 기록 <Icon name="arrow" size={18} />
          </button>
          <button onClick={() => go("/site")}>
            나의 웹사이트 <Icon name="arrow" size={18} />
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
  if (pathname.startsWith("/s/"))
    return <PublicSite token={pathname.split("/")[2]} />;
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
  const editor = pathname.match(/^\/site\/edit\/([^/]+)$/);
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
  else if (editor) screen = <Editor key={editor[1]} draftId={editor[1]} />;
  else if (pathname === "/site/share") screen = <Share />;
  else if (pathname === "/site") screen = <Site user={user} />;
  else if (pathname === "/library")
    screen = (
      <Archive renderSource={(s) => <SourceCard key={s.id} source={s} />} />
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
  else if (pathname === "/preferences") screen = <Preferences />;
  else if (pathname === "/safety") screen = <Safety />;
  else if (pathname === "/notifications") screen = <Notifications />;
  else if (pathname === "/letters") screen = <Letters />;
  else if (pathname.startsWith("/letters/"))
    screen = <LetterPage key={pathname} letterId={pathname.split("/")[2]} />;
  else if (pathname.startsWith("/evidence/"))
    screen = (
      <EvidencePage key={pathname} evidenceId={pathname.split("/")[2]} />
    );
  else if (pathname === "/profile")
    screen = <Profile user={user} setUser={setUser} />;
  else screen = <Feed />;
  const nav = [
    ["/", "home", "피드"],
    ["/site", "globe", "나의 웹사이트"],
    ["/library", "folder", "내 기록"],
    ["/profile", "user", "마이페이지"],
  ];
  return (
    <div className={`app-shell ${editor ? "wide" : ""}`}>
      <aside className="desktop-brand">
        <button className="wordmark" onClick={() => go("/")}>
          꾸로<span>KKURO</span>
        </button>
        <p>
          우리의 순간,
          <br />
          나의 이야기.
        </p>
        <img src="/kkuro.svg" alt="" />
      </aside>
      <div className="screen">{screen}</div>
      <nav aria-label="주요 메뉴" className="main-nav">
        {nav.map(([href, icon, label]) => (
          <button
            key={href}
            className={
              (href === "/" ? pathname === "/" : pathname.startsWith(href))
                ? "active"
                : ""
            }
            aria-current={
              (href === "/" ? pathname === "/" : pathname.startsWith(href))
                ? "page"
                : undefined
            }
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
  </React.StrictMode>,
);
