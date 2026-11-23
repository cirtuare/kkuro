import { useState } from "react";
import { api } from "./api";
import { UserSearch } from "./community";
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
  const list = MOODS.filter((m) => moods[m]);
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
// 내 기록 > 프로젝트: 표지 카드 2열
export function Projects() {
  const { data, error } = useLoad<any>("/me/projects");
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <div className="project-grid">
      {data.projects.map((p: any) => (
        <button
          key={p.tag.id}
          className="project-cover"
          onClick={() => go(`/projects/${p.tag.id}`)}
          style={cover(p) ? { backgroundImage: `url(${cover(p)})` } : {}}
        >
          {p.share?.on && <em>공개 중</em>}
          <span>
            <strong>#{p.tag.name}</strong>
            <small>
              {p.count}개 · {period(p.from, p.to)}
            </small>
          </span>
        </button>
      ))}
      <button className="project-cover new" onClick={() => go("/records/new")}>
        <Icon name="plus" />
        <small>
          같은 프로젝트 기록끼리
          <br />
          모아서 확인해요
        </small>
      </button>
    </div>
  );
}
// 프로젝트 한 장: 내 화면과 공개 페이지가 같은 모양을 쓴다
function ProjectView({
  p,
  by,
  onAdd,
}: {
  p: any;
  by?: string;
  onAdd?: () => void;
}) {
  const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 864e5) + 1;
  const photos = p.items.filter((i: any) => i.photo).length;
  return (
    <>
      <section
        className="project-hero"
        style={cover(p) ? { backgroundImage: `url(${cover(p)})` } : {}}
      >
        <span>PROJECT{by ? ` · by ${by}` : ""}</span>
        <h1>#{p.tag.name}</h1>
        <p>{period(p.from, p.to)}</p>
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
        {p.items.map((i: any, n: number) => {
          const inner = (
            <>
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
            </>
          );
          return i.id ? (
            <button
              key={i.id}
              aria-label={`${i.title} 열기`}
              onClick={() =>
                go(
                  `/${i.kind === "artifact" ? "artifacts" : "records"}/${i.id}`,
                )
              }
            >
              {inner}
            </button>
          ) : (
            <div key={n}>{inner}</div>
          );
        })}
      </div>
      {by && (
        <ol className="project-timeline">
          {p.items.map((i: any, n: number) => (
            <li key={n}>
              <small>{dateLabel(i.date)}</small>
              <span>{i.title}</span>
              {i.mood && (
                <em>
                  <i style={{ background: colorOf(i.mood) }} />
                  {i.mood}
                </em>
              )}
            </li>
          ))}
        </ol>
      )}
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
// 서버의 publicVersion과 같은 규칙: 숨긴 기록 빼기, 기분 공개를 끄면 기분 지우기
function publicVersion(p: any, share: any) {
  const items = p.items
    .filter((i: any) => !share.hiddenIds.includes(i.id))
    .map((i: any) => ({
      ...i,
      id: undefined,
      mood: share.showMoods ? i.mood : "",
    }));
  const dates = items.map((i: any) => i.date).sort();
  const moods: Record<string, number> = {};
  for (const i of items) if (i.mood) moods[i.mood] = (moods[i.mood] ?? 0) + 1;
  return {
    ...p,
    items,
    count: items.length,
    from: dates[0],
    to: dates.at(-1),
    moods,
  };
}
// 함께하는 친구: 이 태그로 남긴 기록에 자동으로 초대할 친구 (빼도 이미 보낸 초대는 남는다)
function ProjectFriends({ tagId }: { tagId: string }) {
  const { data, error, reload } = useLoad<{ friends: any[] }>(
    `/me/projects/${tagId}/friends`,
  );
  const [failure, setFailure] = useState("");
  const friends = data?.friends ?? [];
  async function save(userIds: string[]) {
    setFailure("");
    await api(`/me/projects/${tagId}/friends`, "PUT", { userIds });
    reload();
  }
  return (
    <section className="project-card static project-friends">
      <h2>함께하는 친구</h2>
      <p className="helper">
        이 프로젝트 태그로 남긴 기록은 여기 친구들에게 자동으로 공개돼요. 친구가
        수락하면 볼 수 있어요.
      </p>
      <ErrorBox message={error || failure} />
      {!!friends.length && (
        <div className="chips wrap">
          {friends.map((f) => (
            <span key={f.id} className="chip">
              {f.nickname}
              <button
                aria-label={`${f.nickname} 빼기`}
                onClick={() =>
                  save(
                    friends.filter((x) => x.id !== f.id).map((x) => x.id),
                  ).catch((e) => setFailure(e.message))
                }
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      <UserSearch
        label="친구 찾기"
        action="추가"
        exclude={friends.map((f) => f.id)}
        onSelect={(u) => save([...friends.map((f) => f.id), u.id])}
      />
    </section>
  );
}
const OFF = {
  token: "",
  on: false,
  showMoods: false,
  hiddenIds: [] as string[],
};
export function ProjectPage({
  tagId,
  nickname,
}: {
  tagId: string;
  nickname: string;
}) {
  const { data, error } = useLoad<any>("/me/projects");
  const p = data?.projects.find((x: any) => x.tag.id === tagId);
  // 토글은 바로 바뀌어 보이고, 서버 응답으로 맞춘다
  const [local, setLocal] = useState<any>(null);
  const share = local ?? p?.share ?? OFF;
  const [view, setView] = useState<"mine" | "public">("mine"),
    [adding, setAdding] = useState(false),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false),
    [failure, setFailure] = useState("");
  const link = share.token ? `${location.origin}/p/${share.token}` : "";
  async function save(patch: object) {
    const before = share;
    setLocal({ ...share, ...patch });
    setBusy(true);
    setFailure("");
    try {
      setLocal((await api(`/me/projects/${tagId}/share`, "PUT", patch)).share);
    } catch (e) {
      setLocal(before);
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pub = p && publicVersion(p, share);
  return (
    <>
      <Header title={p ? `#${p.tag.name}` : "프로젝트"} back="/library" />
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
      <main className="page-content project-page">
        <ErrorBox message={error} />
        {!data && !error ? (
          <Loading />
        ) : !p ? (
          <Empty title="프로젝트를 찾지 못했어요">
            삭제됐거나 기록이 모두 지워졌을 수 있어요.
          </Empty>
        ) : (
          <>
            <div className="segmented" role="tablist" aria-label="보기">
              {(
                [
                  ["mine", "내 화면"],
                  ["public", share.on ? "공개 화면 · 공개 중" : "공개 화면"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  className={view === v ? "active" : ""}
                  onClick={() => setView(v)}
                >
                  {label}
                </button>
              ))}
            </div>
            {view === "mine" ? (
              <>
                <ProjectView p={p} onAdd={() => setAdding(true)} />
                <ProjectFriends tagId={tagId} />
                <Button secondary onClick={() => go("/letters")}>
                  성장 편지 받기
                </Button>
              </>
            ) : (
              <>
                <section className="project-card static share-settings">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={share.on}
                      disabled={busy}
                      onChange={(e) => save({ on: e.target.checked })}
                    />
                    링크로 공개하기
                  </label>
                  {share.on && link && (
                    <div className="share-url">
                      <input
                        aria-label="공개 링크 주소"
                        readOnly
                        value={link}
                      />
                      <Button
                        onClick={async () => {
                          await navigator.clipboard?.writeText(link);
                          setCopied(true);
                        }}
                      >
                        {copied ? "복사했어요" : "복사"}
                      </Button>
                    </div>
                  )}
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={share.showMoods}
                      disabled={busy}
                      onChange={(e) => save({ showMoods: e.target.checked })}
                    />
                    마음 그래프도 보이기
                  </label>
                  <details className="manage">
                    <summary>
                      공개할 기록 고르기 · {pub.count}/{p.count}개
                    </summary>
                    <div className="project-gallery pick">
                      {p.items.map((i: any) => {
                        const hidden = share.hiddenIds.includes(i.id);
                        return (
                          <button
                            key={i.id}
                            aria-pressed={!hidden}
                            aria-label={`${i.title} ${hidden ? "숨김" : "공개"}`}
                            className={hidden ? "hidden" : ""}
                            disabled={busy}
                            onClick={() =>
                              save({
                                hiddenIds: hidden
                                  ? share.hiddenIds.filter(
                                      (x: string) => x !== i.id,
                                    )
                                  : [...share.hiddenIds, i.id],
                              })
                            }
                          >
                            {i.photo ? (
                              <img src={i.photo} alt="" />
                            ) : (
                              <span className="file">
                                <Icon name="link" />
                                {i.title}
                              </span>
                            )}
                            <small>{hidden ? "숨김" : "공개"}</small>
                          </button>
                        );
                      })}
                    </div>
                  </details>
                  <p className="helper">
                    본문, 회고 답변, 댓글, 함께한 친구, 결과물 파일은 공개되지
                    않아요. 새로 추가한 기록은 공개 쪽에 들어가요.
                  </p>
                  <ErrorBox message={failure} />
                </section>
                <p className="preview-label">
                  {share.on
                    ? "방문자에게 이렇게 보여요"
                    : "공개하면 이렇게 보여요"}
                </p>
                {pub.count ? (
                  <div className="public-preview">
                    <ProjectView p={pub} by={nickname} />
                  </div>
                ) : (
                  <Empty title="공개할 기록이 없어요">
                    위에서 공개할 기록을 하나 이상 골라주세요.
                  </Empty>
                )}
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
// 로그인 없이 보는 공개 프로젝트 페이지
export function PublicProject({ token }: { token: string }) {
  const { data, error } = useLoad<any>(`/p/${encodeURIComponent(token)}`);
  return (
    <main className="public-project">
      <header>
        <a className="wordmark" href="/">
          꾸로<span>KKURO</span>
        </a>
      </header>
      <ErrorBox message={error} />
      {!data && !error ? (
        <Loading />
      ) : (
        data && <ProjectView p={data.project} by={data.owner.nickname} />
      )}
      <footer>
        <p>작은 기록이 모여, 나를 보여주는 이야기가 되도록.</p>
        <Button secondary onClick={() => go("/")}>
          나도 꾸로로 기록하기
        </Button>
      </footer>
    </main>
  );
}
