import { Fragment, useEffect, useState } from "react";
// 편지 문단 주제 순서 (AI 편지만 topic이 있다)
const TOPICS = ["한 일", "깨달은 점", "배운 점", "앞으로"];
import { api } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Loading,
  Empty,
  go,
  useLoad,
  usePaged,
} from "./ui";

export function Letters() {
  const { data, error, more } = usePaged("/letters?hidden=false");
  const prefs = useLoad<any>("/me/preferences").data?.preferences;
  const sc = (data as any)?.schedule;
  const left = sc?.daysLeft ? `${sc.daysLeft}일` : "오늘 도착해요";
  return (
    <>
      <Header title="성장 편지" />
      <main className="page-content">
        <section className="letter-scope" aria-label="편지 안내">
          <p>
            <strong>월간 편지:</strong> 매월{" "}
            {sc ? (sc.letterDay ? `${sc.letterDay}일` : "말일") : "정한 날"}에
            그동안의 기록을 모아 꾸로가 보내줘요
            {sc &&
              ` · ${sc.daysLeft ? `다음 편지까지 ${left} (${Number(sc.nextAt.slice(5, 7))}월 ${Number(sc.nextAt.slice(8))}일)` : left}`}
          </p>
          <p>
            <strong>프로젝트 편지:</strong> 프로젝트를 종료하면 그 프로젝트의
            편지가 도착해요
          </p>
          {prefs && !prefs.aiConsent && (
            <p className="helper">
              AI로 쓰려면 설정에서 동의해줘요(없으면 요약 편지가 와요).
            </p>
          )}
          <button className="text-button" onClick={() => go("/preferences")}>
            받는 날 바꾸기
          </button>
        </section>
        <ErrorBox message={error} />
        {!data ? (
          <Loading />
        ) : !data.items.length ? (
          <Empty title="아직 도착한 편지가 없어요">
            {sc &&
              (sc.daysLeft ? `다음 편지까지 ${left}` : "편지가 오늘 도착해요")}
          </Empty>
        ) : (
          data.items.map((l) => (
            <button
              className={`letter-card ${l.status === "ready" && !l.seenAt ? "unread" : ""}`}
              key={l.id}
              onClick={() => go(`/letters/${l.id}`)}
            >
              <span>{l.tagId ? "프로젝트 편지" : "월간 편지"}</span>
              <strong>
                {l.title ?? `${Number(l.to.slice(5, 7))}월의 편지`}
              </strong>
              <small>
                {(l.createdAt ?? l.to).slice(0, 10)} ·{" "}
                {
                  (
                    {
                      queued: "편지를 준비하고 있어요",
                      running: "편지를 쓰고 있어요",
                      ready:
                        l.generation === "ai"
                          ? "꾸로의 성장 편지"
                          : "나의 기록 모아보기",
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
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false);
  const l = data?.letter;
  // 주제가 있으면 주제 순서로 묶어 보여준다 (정렬은 안정적이라 같은 주제 안의 순서는 그대로)
  const shown = blocks.some((b) => b.topic)
    ? [...blocks].sort(
        (a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic),
      )
    : blocks;
  useEffect(() => {
    if (l) setBlocks(l.blocks);
  }, [l]);
  useEffect(() => {
    if (l && ["queued", "running"].includes(l.status)) {
      const timer = setInterval(reload, 2000);
      return () => clearInterval(timer);
    }
  }, [l?.status]);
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
                    tagId: l.tagId,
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
                        <p>{b.text}</p>
                        {b.sourceStatus === "review_required" && (
                          <p className="notice">
                            원본이 바뀌었어요. 아래 자료를 다시 확인해주세요.
                          </p>
                        )}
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
      <Header title="이야기의 원본" back="/library" />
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
