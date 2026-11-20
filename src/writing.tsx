import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
// 편지 문단 주제 순서 (AI 편지만 topic이 있다)
const TOPICS = ["한 일", "깨달은 점", "배운 점", "앞으로"];
import { api, type Draft } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Icon,
  Sheet,
  Segmented,
  Loading,
  Empty,
  go,
  useLoad,
  usePaged,
} from "./ui";

export function Letters() {
  const [hidden, setHidden] = useState(false);
  const { data, error, more } = usePaged(`/letters?hidden=${hidden}`);
  const [from, setFrom] = useState(
      new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
    ),
    [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [mode, setMode] = useState("summary"),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false),
    [adding, setAdding] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      const r = await api("/letters", "POST", { from, to, mode });
      go(`/letters/${r.letterId}`);
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="꾸로의 성장 편지" back="/messages">
        <button
          className="icon-button"
          aria-label="새 편지 만들기"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" />
        </button>
      </Header>
      {adding && (
        <Sheet onClose={() => setAdding(false)}>
          <form className="stack-form" onSubmit={submit}>
            <div className="two-fields">
              <label>
                시작일
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  max={to}
                  required
                />
              </label>
              <label>
                종료일
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  min={from}
                  required
                />
              </label>
            </div>
            <Segmented
              label="편지 만들기"
              value={mode}
              onChange={setMode}
              options={[
                { value: "summary", label: "내가 남긴 말 모아보기" },
                { value: "ai", label: "AI와 성장 돌아보기" },
              ]}
            />
            {mode === "ai" && (
              <p className="helper">
                선택 기간의 기록·회고 글을 AI에 보내 편지를 만들어요. 사실과
                다른 문장은 직접 고칠 수 있어요.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              이 기간의 편지 만들기
            </Button>
            <ErrorBox message={failure} />
          </form>
        </Sheet>
      )}
      <main className="page-content">
        <label className="check-label">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
          />
          숨긴 편지 보기
        </label>
        <ErrorBox message={error} />
        {!data ? (
          <Loading />
        ) : !data.items.length ? (
          <Empty title="편지가 도착할 자리를 비워뒀어">
            회고를 마치면 네가 남긴 말이 편지로 모여요.
          </Empty>
        ) : (
          data.items.map((l) => (
            <button
              className="letter-card"
              key={l.id}
              onClick={() => go(`/letters/${l.id}`)}
            >
              <span>FROM KKURO</span>
              <strong>
                {l.from === "1970-01-01"
                  ? "함께 돌아본 활동"
                  : `${l.from} — ${l.to}`}
              </strong>
              <small>
                {
                  (
                    {
                      queued: "편지를 준비하고 있어요",
                      running: "편지를 쓰고 있어요",
                      ready:
                        l.generation === "ai"
                          ? "꾸로의 성장 편지"
                          : "내가 남긴 말 모아보기",
                      failed: "편지를 다시 만들어주세요",
                    } as any
                  )[l.status]
                }
              </small>
            </button>
          ))
        )}
        {data?.nextCursor && (
          <Button secondary onClick={more}>
            편지 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
export function LetterPage({
  letterId,
  nickname,
}: {
  letterId: string;
  nickname: string;
}) {
  const { data, error, reload } = useLoad<any>(`/letters/${letterId}`);
  const [blocks, setBlocks] = useState<any[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [editing, setEditing] = useState(false),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  const l = data?.letter;
  // 주제가 있으면 주제 순서로 묶어 보여준다 (정렬은 안정적이라 같은 주제 안의 순서는 그대로)
  const shown = blocks.some((b) => b.topic)
    ? [...blocks].sort(
        (a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic),
      )
    : blocks;
  useEffect(() => {
    if (l && !editing) {
      setBlocks(l.blocks);
      setSelected(l.selectedBlockIds);
    }
  }, [l]);
  useEffect(() => {
    if (l && ["queued", "running"].includes(l.status)) {
      const timer = setInterval(reload, 2000);
      return () => clearInterval(timer);
    }
  }, [l?.status]);
  async function save(openSite = false) {
    setBusy(true);
    setFailure("");
    try {
      const r = await api(`/letters/${letterId}`, "PATCH", {
        ...(editing
          ? { blocks: blocks.map(({ id, text }) => ({ id, text })) }
          : {}),
        selectedBlockIds: selected,
      });
      setEditing(false);
      setSaved(true);
      if (openSite) {
        const d = await api("/site-drafts", "POST", {
          evidenceIds: [r.letter.evidenceId],
        });
        go(`/site/edit/${d.draft.id}`);
      } else reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="꾸로가 보낸 편지" back="/letters" />
      <main className="page-content">
        <ErrorBox message={error || failure} />
        {!l ? (
          <Loading />
        ) : l.status === "failed" ? (
          <div className="confirm-box">
            <h2>편지를 완성하지 못했어요</h2>
            <p>
              기록이나 AI 연결 상태를 확인한 뒤 다시 시도해주세요. 기존 기록은
              그대로 있어요.
            </p>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api("/letters", "POST", {
                    from: l.from,
                    to: l.to,
                    sessionId: l.sessionId,
                    mode: l.mode,
                  });
                  reload();
                } catch (e) {
                  setFailure((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              편지 다시 만들기
            </Button>
          </div>
        ) : l.status !== "ready" ? (
          <p role="status">
            꾸로가 기록을 읽고 있어요. 편지가 준비되면 여기에 보여줄게요.
          </p>
        ) : (
          <>
            <article className="growth-letter">
              <img
                className="letter-mascot"
                src="/design/kkuro-pose-d.svg"
                alt=""
              />
              <p className="letter-to">To. {nickname}</p>
              {Object.keys(l.moods ?? {}).length > 0 && (
                <p className="letter-moods">
                  이 기간 네 마음 ·{" "}
                  {Object.entries(l.moods)
                    .map(([m, n]) => `${m} ${n}번`)
                    .join(" · ")}
                </p>
              )}
              {shown.map((b, index) => (
                <Fragment key={b.id}>
                  {b.topic && b.topic !== shown[index - 1]?.topic && (
                    <h2 className="letter-topic">{b.topic}</h2>
                  )}
                  <section className="letter-block">
                    {b.sourceStatus === "unavailable" ? (
                      <p className="notice">
                        연결 자료를 더 이상 볼 수 없어 이 문단을 사용할 수
                        없어요.
                      </p>
                    ) : (
                      <>
                        {b.questions?.map((q: string) => (
                          <p className="letter-question" key={q}>
                            꾸로의 질문 · {q}
                          </p>
                        ))}
                        {editing ? (
                          <label>
                            편지 {index + 1}번째 문단
                            <textarea
                              value={b.text}
                              maxLength={5000}
                              onChange={(e) =>
                                setBlocks(
                                  blocks.map((x) =>
                                    x.id === b.id
                                      ? { ...x, text: e.target.value }
                                      : x,
                                  ),
                                )
                              }
                            />
                          </label>
                        ) : (
                          <p>{b.text}</p>
                        )}
                        {b.sourceStatus === "review_required" && (
                          <p className="notice">
                            원본이 바뀌었어요. 아래 자료를 다시 확인해주세요.
                          </p>
                        )}
                        <div className="tag-row">
                          {b.evidenceIds.map((key: string, i: number) => (
                            <button
                              className="text-button"
                              key={key}
                              onClick={() => go(`/evidence/${key}`)}
                            >
                              관련 자료 {i + 1}
                            </button>
                          ))}
                        </div>
                        <label className="check-label">
                          <input
                            type="checkbox"
                            checked={selected.includes(b.id)}
                            onChange={(e) => {
                              setSaved(false);
                              setSelected(
                                e.target.checked
                                  ? [...selected, b.id]
                                  : selected.filter((x) => x !== b.id),
                              );
                            }}
                          />
                          웹사이트에 담을 문단
                        </label>
                      </>
                    )}
                  </section>
                </Fragment>
              ))}
              <p className="letter-sign">
                {new Date(l.createdAt ?? Date.now()).toLocaleDateString(
                  "ko-KR",
                  { year: "numeric", month: "long", day: "numeric" },
                )}{" "}
                - 꾸로
              </p>
            </article>
            <div className="button-row">
              <Button secondary onClick={() => setEditing(!editing)}>
                {editing ? "편집 닫기" : "편지 내용 고치기"}
              </Button>
              <Button disabled={busy} onClick={() => save()}>
                {saved ? "저장했어요" : "편지와 선택 저장"}
              </Button>
            </div>
            <Button
              disabled={busy || !selected.length}
              onClick={() => save(true)}
            >
              선택한 문단으로 웹사이트 작성
            </Button>
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await api(`/letters/${letterId}`, "PATCH", {
                    hidden: !l.hidden,
                  });
                  go("/letters");
                } catch (e) {
                  setFailure((e as Error).message);
                }
              }}
            >
              {l.hidden ? "편지 다시 보이기" : "이 편지 숨기기"}
            </button>
          </>
        )}
      </main>
    </>
  );
}
export function EvidencePage({ evidenceId }: { evidenceId: string }) {
  const { data, error } = useLoad<any>(`/evidence/${evidenceId}`),
    s = data?.source;
  return (
    <>
      <Header title="이야기의 원본" back="/site" />
      <main className="page-content">
        <ErrorBox message={error} />
        {!data && !error ? (
          <Loading />
        ) : !s ? (
          <Empty title="지금은 볼 수 없는 자료예요">
            원본이 삭제됐거나 참여·사용 권한이 바뀌었어요.
          </Empty>
        ) : (
          <>
            <h2>{s.title ?? s.caption?.split("\n")[0] ?? "나의 회고"}</h2>
            <p className="helper">
              {s.author?.nickname} ·{" "}
              {s.activityDate ?? s.createdAt.slice(0, 10)}
            </p>
            {data.evidence.sourceStatus === "review_required" && (
              <p className="notice">
                이야기를 쓴 뒤 원본이 바뀌었어요. 아래 내용은 현재 원본이에요.
              </p>
            )}
            {data.question && (
              <p className="letter-question">꾸로의 질문 · {data.question}</p>
            )}
            <p className="preserve-lines">{s.text ?? s.caption ?? s.role}</p>
            {s.kind === "letter" &&
              s.blocks
                .filter((b: any) => s.selectedBlockIds.includes(b.id))
                .map((b: any) => <p key={b.id}>{b.text}</p>)}
            {s.assets?.map((a: any) =>
              a.mimeType.startsWith("image/") ? (
                <img
                  className="record-photo"
                  key={a.id}
                  src={a.url}
                  alt={a.filename}
                />
              ) : (
                <a key={a.id} href={a.url}>
                  {a.filename}
                </a>
              ),
            )}
            {["record", "artifact"].includes(s.kind) && (
              <Button
                onClick={() =>
                  go(
                    `/${s.kind === "record" ? "records" : "artifacts"}/${s.id}`,
                  )
                }
              >
                원본 상세 열기
              </Button>
            )}
            {s.kind === "reflection_answer" && (
              <Button onClick={() => go("/messages")}>내 회고 열기</Button>
            )}
            {s.kind === "letter" && (
              <Button onClick={() => go(`/letters/${s.id}`)}>편지 열기</Button>
            )}
          </>
        )}
      </main>
    </>
  );
}
export function AssistantPanel({
  draftId,
  prepare,
  onReady,
  sectionId,
}: {
  draftId: string;
  prepare: () => Promise<Draft>;
  onReady: (draft: Draft) => void;
  sectionId?: string;
}) {
  const [request, setRequest] = useState(""),
    [onlySection, setOnlySection] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [state, setState] = useState<any>();
  const key = useRef(crypto.randomUUID()),
    readyCallback = useRef(onReady),
    handled = useRef("");
  readyCallback.current = onReady;
  const load = () => api(`/site-drafts/${draftId}`).then(setState);
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [draftId]);
  useEffect(() => {
    const job = state?.job;
    if (!job) return;
    if (["queued", "running"].includes(job.status)) {
      setBusy(true);
      const timer = setInterval(() => {
        void load().catch((e) => setError(e.message));
      }, 2000);
      return () => clearInterval(timer);
    }
    const completed = `${job.id}:${job.attemptCount}:${job.status}`;
    if (handled.current === completed) return;
    handled.current = completed;
    setBusy(false);
    key.current = crypto.randomUUID();
    if (job.status === "ready") readyCallback.current(state.draft);
    else
      setError(
        job.status === "conflict"
          ? "작업 중 편집이나 원본이 바뀌어 제안을 적용하지 않았어요. 초안과 자료를 확인한 뒤 다시 요청해주세요."
          : "도우미가 작업을 마치지 못했어요. 기존 초안은 그대로 있어요. 잠시 후 다시 시도해주세요.",
      );
  }, [state, draftId]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const draft = await prepare();
      const edit = state?.assistantMessages?.length > 0;
      const body = edit
        ? {
            expectedVersion: draft.version,
            clientMessageId: key.current,
            text: request,
            sectionIds: onlySection && sectionId ? [sectionId] : [],
          }
        : { expectedVersion: draft.version, request };
      await api(
        `/site-drafts/${draftId}/${edit ? "assistant-messages" : "compose"}`,
        "POST",
        body,
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="assistant-panel">
      <h2>꾸로 작성 도우미</h2>
      <p className="helper">
        선택한 자료와 작성 요청을 AI에 보내 글과 배치를 제안받아요. 제안은
        초안에만 반영되며 공개되기 전에 직접 확인해요.
      </p>
      <div className="assistant-history">
        {state?.assistantMessages?.map((m: any) => (
          <div
            key={m.id}
            className={`message ${m.role === "user" ? "mine" : "theirs"}`}
          >
            <span>{m.role === "user" ? "나" : "꾸로"}</span>
            <p>{m.text}</p>
          </div>
        ))}
      </div>
      <form onSubmit={submit} className="stack-form">
        <label>
          도우미에게 부탁하기
          <textarea
            value={request}
            onChange={(e) => {
              setRequest(e.target.value);
              key.current = crypto.randomUUID();
            }}
            maxLength={3000}
            required
            placeholder="내가 맡은 역할을 중심으로 짧게 소개해줘."
          />
        </label>
        {state?.assistantMessages?.length > 0 && sectionId && (
          <label className="check-label">
            <input
              type="checkbox"
              checked={onlySection}
              onChange={(e) => setOnlySection(e.target.checked)}
            />
            지금 선택한 문단만 수정
          </label>
        )}
        <ErrorBox message={error} />
        <Button type="submit" disabled={busy || !request.trim()}>
          {busy ? "꾸로가 초안을 다듬고 있어요" : "AI에게 구성 요청"}
        </Button>
      </form>
    </section>
  );
}
