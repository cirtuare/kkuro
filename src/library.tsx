import { useEffect, useState } from "react";
import { type Source } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Icon,
  Sheet,
  Empty,
  Loading,
  sourceTitle,
  go,
  useLoad,
  usePaged,
} from "./ui";

const kinds = [
  ["", "전체"],
  ["record", "과정 기록"],
  ["artifact", "결과물"],
  ["reflection", "회고"],
];
function Choice({
  title,
  value,
  onChange,
  options,
}: {
  title: string;
  value: string;
  onChange: (v: string) => void;
  options: string[][];
}) {
  return (
    <div className="filter-group">
      <h3>{title}</h3>
      <div className="chips wrap">
        {options.map(([v, label]) => (
          <button
            key={v}
            className={`chip ${value === v ? "active" : ""}`}
            aria-pressed={value === v}
            onClick={() => onChange(v)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
function Tile({ s }: { s: Source }) {
  const photo = s.assets?.find((a) => a.mimeType.startsWith("image/"));
  return (
    <button
      className="tile"
      aria-label={sourceTitle(s)}
      onClick={() =>
        go(`/${s.kind === "artifact" ? "artifacts" : "records"}/${s.id}`)
      }
    >
      {photo ? (
        <img src={photo.url} alt="" />
      ) : (
        <span className="tile-text">{sourceTitle(s)}</span>
      )}
      <span className="tile-badge">
        {s.visibility === "participants" ? "함께한 친구" : "나만 보기"}
      </span>
    </button>
  );
}
export function Archive() {
  const [kind, setKind] = useState("record"),
    [query, setQuery] = useState(""),
    [term, setTerm] = useState(""),
    [tag, setTag] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [origin, setOrigin] = useState(""),
    [visibility, setVisibility] = useState(""),
    [sort, setSort] = useState("activityDate"),
    [order, setOrder] = useState("desc"),
    [open, setOpen] = useState(false),
    [adding, setAdding] = useState(false);
  const { data: tags } = useLoad<any>("/tags?limit=100");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const active =
    [tag, origin, visibility, from, to].filter(Boolean).length +
    (sort !== "activityDate" || order !== "desc" ? 1 : 0);
  const params = new URLSearchParams({ q: term, sortBy: sort, order });
  for (const [key, value] of Object.entries({
    kinds: kind,
    tagIds: tag,
    from,
    to,
    origin,
    visibility,
  }))
    if (value) params.set(key, value);
  const { data, error, more, busy } = usePaged<Source>("/search?" + params);
  return (
    <>
      <Header title="내 기록">
        <div className="header-actions">
          <button
            className="icon-button"
            aria-label="새 기록 추가"
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" />
          </button>
        </div>
      </Header>
      {adding && (
        <Sheet onClose={() => setAdding(false)}>
          <button className="sheet-action" onClick={() => go("/records/new")}>
            사진 기록 남기기
          </button>
          <button className="sheet-action" onClick={() => go("/artifacts/new")}>
            결과물 추가하기
          </button>
        </Sheet>
      )}
      <main className="page-content">
        <div className="search-row">
          <label className="search-field">
            <Icon name="search" size={18} />
            <input
              aria-label="내 기록 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="기록·결과물·회고 검색"
            />
          </label>
          <button
            className="icon-button filter-button"
            aria-label="정렬과 필터"
            onClick={() => setOpen(true)}
          >
            <Icon name="sliders" />
            {active > 0 && <b className="filter-badge">{active}</b>}
          </button>
        </div>
        <p className="helper">
          과정 기록·결과물·회고를 모아 보는 곳이에요. 웹사이트는 '나의
          웹사이트'에서 이 기록들을 골라 만들어요.
        </p>
        {/* 기록이 어느 정도 쌓였을 때만 권한다 (교수 면담 U30) */}
        {(data?.items.length ?? 0) >= 5 && (
          <button className="text-button" onClick={() => go("/site")}>
            이 기록들로 웹사이트 만들기 →
          </button>
        )}
        <div className="chips">
          {kinds.map(([value, label]) => (
            <button
              className={`chip ${kind === value ? "active" : ""}`}
              key={value}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {open && (
          <Sheet onClose={() => setOpen(false)}>
            <div className="sheet-head">
              <strong>정렬과 필터</strong>
              <button
                className="text-button"
                onClick={() => {
                  setTag("");
                  setOrigin("");
                  setVisibility("");
                  setFrom("");
                  setTo("");
                  setSort("activityDate");
                  setOrder("desc");
                }}
              >
                초기화
              </button>
            </div>
            <Choice
              title="프로젝트 태그"
              value={tag}
              onChange={setTag}
              options={[
                ["", "전체"],
                ...(tags?.items ?? []).map((t: any) => [t.id, t.name]),
              ]}
            />
            <Choice
              title="기록 참여"
              value={origin}
              onChange={setOrigin}
              options={[
                ["", "전체"],
                ["authored", "내가 작성"],
                ["collaborated", "함께한 기록"],
              ]}
            />
            <Choice
              title="공개 범위"
              value={visibility}
              onChange={setVisibility}
              options={[
                ["", "전체"],
                ["private", "나만 보기"],
                ["participants", "함께한 친구"],
              ]}
            />
            <div className="filter-group">
              <h3>활동 기간</h3>
              <div className="date-range">
                <input
                  type="date"
                  aria-label="시작일"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <span>~</span>
                <input
                  type="date"
                  aria-label="종료일"
                  value={to}
                  min={from}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
            </div>
            <Choice
              title="정렬 기준"
              value={sort}
              onChange={setSort}
              options={[
                ["activityDate", "활동일"],
                ["createdAt", "등록일"],
              ]}
            />
            <Choice
              title="순서"
              value={order}
              onChange={setOrder}
              options={[
                ["desc", "최신순"],
                ["asc", "오래된순"],
              ]}
            />
            <Button onClick={() => setOpen(false)}>결과 보기</Button>
          </Sheet>
        )}
        <ErrorBox message={error} />
        {!data ? (
          <Loading />
        ) : !data.items.length ? (
          <Empty title="이 조건의 기록은 아직 없어">
            검색어나 기간을 바꾸거나 오늘의 첫 기록을 남겨봐.
          </Empty>
        ) : (
          <div className="library-grid">
            {data.items.map((s) =>
              s.kind === "reflection_answer" ? (
                <button
                  className="tile"
                  key={s.id}
                  aria-label="나의 회고"
                  onClick={() => go(`/evidence/${s.evidenceId}`)}
                >
                  <span className="tile-text">{s.text}</span>
                </button>
              ) : (
                <Tile key={s.id} s={s} />
              ),
            )}
          </div>
        )}
        {data?.nextCursor && (
          <Button secondary disabled={busy} onClick={more}>
            기록 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
