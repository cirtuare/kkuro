import { useEffect, useState } from "react";
import { api } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Empty,
  Icon,
  Loading,
  MOODS,
  Sheet,
  dateLabel,
  go,
  useLoad,
} from "./ui";

const MOOD_COLOR: Record<string, string> = {
  뿌듯해요: "#2b52a3",
  재밌어요: "#f2b632",
  힘들어요: "#e0644f",
  막막해요: "#8f82c9",
  아쉬워요: "#6fb5a6",
};
const colorOf = (m: string) => MOOD_COLOR[m] ?? "#c9d3e6";
// 마음 분포 도넛 (색에만 기대지 않게 범례에 글자와 횟수를 같이 적는다)
function MoodDonut({ moods }: { moods: Record<string, number> }) {
  const list = [
    ...MOODS.filter((m) => moods[m]),
    ...Object.keys(moods).filter((m) => !MOODS.includes(m)),
  ];
  const total = list.reduce((n, m) => n + moods[m], 0);
  let at = 0;
  const stops = list.map((m) => {
    const from = (at / total) * 100;
    at += moods[m];
    return `${colorOf(m)} ${from}% ${(at / total) * 100}%`;
  });
  return (
    <div className="donut-row">
      <i
        className="donut"
        aria-hidden="true"
        style={{ background: `conic-gradient(${stops.join(",")})` }}
      />
      <ul className="legend">
        {list.map((m) => (
          <li key={m}>
            <i style={{ background: colorOf(m) }} />
            {m} <b>{moods[m]}번</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
// 주별 기록 막대 (최근 12주, 막대 한 칸 = 기록 하나, 색 = 그때의 마음)
function WeekChart({ items }: { items: any[] }) {
  const day = Date.parse;
  const end = Math.max(...items.map((r) => day(r.date)));
  const first = Math.min(...items.map((r) => day(r.date)));
  const n = Math.min(12, Math.floor((end - first) / 6048e5) + 1);
  const weeks: any[][] = Array.from({ length: n }, () => []);
  for (const r of items) {
    const i = n - 1 - Math.floor((end - day(r.date)) / 6048e5);
    if (i >= 0) weeks[i].push(r);
  }
  const max = Math.max(...weeks.map((w) => w.length));
  return (
    <div
      className="week-chart"
      role="img"
      aria-label={`주별 기록 수: ${weeks.map((w) => w.length).join(", ")}`}
    >
      {weeks.map((w, i) => (
        <div className="wk-col" key={i}>
          {w.map((r, j) => (
            <i
              key={j}
              style={{ height: `${100 / max}%`, background: colorOf(r.mood) }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
const period = (from: string, to: string) =>
  `${dateLabel(from)}${to !== from ? ` ~ ${dateLabel(to)}` : ""}`;
const cover = (p: any) => p.items.find((i: any) => i.photo)?.photo;
// 내 기록 > 프로젝트: 표지 카드 2열. 프로젝트(태그)는 여기서만 만든다
export function Projects() {
  const { data, error, reload } = useLoad<any>("/me/projects");
  const [adding, setAdding] = useState(false),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  async function create() {
    setBusy(true);
    setFailure("");
    try {
      await api("/tags", "POST", { name });
      setAdding(false);
      setName("");
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <div
      className="project-grid"
      tabIndex={-1}
      data-guide-id="projects"
      data-guide-message="프로젝트별 기록을 모아보고, 프로젝트 꾸로 채팅에서 그 과정을 돌아볼 수 있어."
    >
      {adding && (
        <Sheet onClose={() => setAdding(false)}>
          <form
            className="project-name-form"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <h2>새 프로젝트</h2>
            <input
              aria-label="프로젝트 이름"
              value={name}
              maxLength={40}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              placeholder="프로젝트 이름"
            />
            <ErrorBox message={failure} />
            <Button type="submit" disabled={busy || !name.trim()}>
              만들기
            </Button>
          </form>
        </Sheet>
      )}
      {data.projects.map((p: any) => (
        <button
          key={p.tag.id}
          className="project-cover"
          onClick={() => go(`/projects/${p.tag.id}`)}
          style={cover(p) ? { backgroundImage: `url(${cover(p)})` } : {}}
        >
          {p.ended && <em>종료됨</em>}
          <span>
            <strong>{p.tag.name}</strong>
            <small>
              {p.count
                ? `${p.count}개 · ${period(p.from, p.to)}`
                : "아직 기록이 없어요"}
            </small>
          </span>
        </button>
      ))}
      <button className="project-cover new" onClick={() => setAdding(true)}>
        <Icon name="plus" />
        <small>새 프로젝트</small>
      </button>
    </div>
  );
}
// 프로젝트 한 장
function ProjectView({ p, onAdd }: { p: any; onAdd?: () => void }) {
  const days = p.count
    ? Math.round((Date.parse(p.to) - Date.parse(p.from)) / 864e5) + 1
    : 0;
  const photos = p.items.filter((i: any) => i.photo).length;
  return (
    <>
      <section
        className="project-hero"
        style={cover(p) ? { backgroundImage: `url(${cover(p)})` } : {}}
      >
        <span>PROJECT{p.ended ? " · 종료됨" : ""}</span>
        <h1>{p.tag.name}</h1>
        <p>{p.count ? period(p.from, p.to) : "아직 기록이 없어요"}</p>
      </section>
      <div className="project-stats">
        <div>
          <b>{p.count}</b>
          <span>기록</span>
        </div>
        <div>
          <b>{photos}</b>
          <span>사진</span>
        </div>
        <div>
          <b>{days}</b>
          <span>일 동안</span>
        </div>
      </div>
      <h2 className="project-h">모아 보기</h2>
      <div className="project-gallery">
        {onAdd && (
          <button
            className="add"
            onClick={onAdd}
            aria-label="이 프로젝트에 추가"
          >
            <Icon name="plus" />
            <small>추가</small>
          </button>
        )}
        {p.items.map((i: any) => (
          <button
            key={i.id}
            aria-label={`${i.title} 열기`}
            onClick={() =>
              go(`/${i.kind === "artifact" ? "artifacts" : "records"}/${i.id}`)
            }
          >
            {i.photo ? (
              <img src={i.photo} alt={i.title} />
            ) : (
              <span className="file">
                <Icon name="link" />
                {i.title}
              </span>
            )}
            {i.mood && (
              <i
                className="dot"
                style={{ background: colorOf(i.mood) }}
                title={i.mood}
              />
            )}
            <small>{dateLabel(i.date)}</small>
          </button>
        ))}
      </div>
      {p.count > 1 && (
        <section className="project-card static">
          <h2>주별 기록</h2>
          <WeekChart items={p.items} />
          <div className="axis">
            <span>{dateLabel(p.from)}</span>
            <span>{dateLabel(p.to)}</span>
          </div>
        </section>
      )}
      {!!Object.keys(p.moods).length && (
        <section className="project-card static">
          <h2>마음 그래프</h2>
          <MoodDonut moods={p.moods} />
        </section>
      )}
    </>
  );
}
// 종료 직후: 편지가 다 쓰일 때까지 기다렸다가 편지로 간다 (실패해도 편지 화면에서 다시 시도할 수 있다)
function LetterWait({ letterId }: { letterId: string }) {
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const { letter } = await api(`/letters/${letterId}`);
        if (!["queued", "running"].includes(letter.status))
          go(`/letters/${letterId}`);
      } catch {
        // 잠깐 끊겨도 다음 확인에서 이어간다
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [letterId]);
  return (
    <main className="page-content letter-wait" role="status">
      <img src="/design/kkuro-pose-d.svg" alt="" />
      <h2>성장 편지를 쓰고 있어</h2>
      <p>프로젝트에서 남긴 기록을 읽고 있어. 잠깐만 기다려줘.</p>
    </main>
  );
}
export function ProjectPage({ tagId }: { tagId: string }) {
  const { data, error, reload } = useLoad<any>("/me/projects");
  const p = data?.projects.find((x: any) => x.tag.id === tagId);
  const [adding, setAdding] = useState(false),
    [renaming, setRenaming] = useState(false),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [letterId, setLetterId] = useState(""),
    [failure, setFailure] = useState("");
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setFailure("");
    try {
      await job();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (letterId) return <LetterWait letterId={letterId} />;
  return (
    <>
      <Header title={p ? p.tag.name : "프로젝트"} back="/library">
        {p && (
          <button
            className="icon-button"
            aria-label="이 프로젝트 꾸로 채팅"
            data-guide-id="project-chat"
            data-guide-message="여기서 이 프로젝트 기록을 꾸로와 함께 돌아볼 수 있어."
            onClick={() => go(`/messages?project=${tagId}`)}
          >
            <Icon name="chat" />
          </button>
        )}
      </Header>
      {adding && (
        <Sheet onClose={() => setAdding(false)}>
          <button
            className="sheet-action"
            onClick={() => go(`/records/new?tag=${tagId}`)}
          >
            사진 기록 남기기
          </button>
          <button
            className="sheet-action"
            onClick={() => go(`/artifacts/new?tag=${tagId}`)}
          >
            활동 결과물(파일·링크) 추가하기
          </button>
        </Sheet>
      )}
      {renaming && (
        <Sheet onClose={() => setRenaming(false)}>
          <form
            className="project-name-form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api(`/tags/${tagId}`, "PATCH", { name });
                setRenaming(false);
                reload();
              });
            }}
          >
            <h2>프로젝트 이름 바꾸기</h2>
            <input
              aria-label="프로젝트 이름"
              value={name}
              maxLength={40}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
            <ErrorBox message={failure} />
            <Button type="submit" disabled={busy || !name.trim()}>
              저장
            </Button>
          </form>
        </Sheet>
      )}
      <main className="page-content project-page">
        <ErrorBox message={error || (renaming ? "" : failure)} />
        {!data && !error ? (
          <Loading />
        ) : !p ? (
          <Empty title="프로젝트를 찾지 못했어요">삭제됐을 수 있어요.</Empty>
        ) : (
          <>
            <ProjectView
              p={p}
              onAdd={p.ended ? undefined : () => setAdding(true)}
            />
            <div className="project-foot">
              <span>
                <button
                  className="text-button"
                  onClick={() => {
                    setName(p.tag.name);
                    setRenaming(true);
                  }}
                >
                  이름 바꾸기
                </button>
                <button
                  className="text-button danger"
                  disabled={busy}
                  onClick={() =>
                    confirm(
                      "프로젝트를 삭제할까요? 기록은 그대로 남고 프로젝트 묶음만 사라져요.",
                    ) &&
                    run(async () => {
                      await api(`/tags/${tagId}`, "DELETE");
                      go("/library");
                    })
                  }
                >
                  삭제
                </button>
              </span>
              {p.ended ? (
                <b className="project-ended">종료됨</b>
              ) : (
                <section className="account-close">
                  <button
                    className="text-button danger"
                    disabled={busy}
                    onClick={() =>
                      confirm(
                        "정말 종료하시겠습니까? 종료 후에는 되돌릴 수 없어요.",
                      ) &&
                      run(async () =>
                        setLetterId(
                          (await api(`/me/projects/${tagId}/end`, "POST", {}))
                            .letterId,
                        ),
                      )
                    }
                  >
                    프로젝트 종료
                  </button>
                </section>
              )}
            </div>
          </>
        )}
      </main>
    </>
  );
}
