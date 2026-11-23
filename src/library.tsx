import { useEffect, useState } from "react";
import { type Source } from "./api";
import { Projects } from "./projects";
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
  usePaged,
} from "./ui";

const kinds = [
  ["project", "프로젝트"],
  ["", "전체"],
  ["record", "과정 기록"],
  ["artifact", "결과물"],
];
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
  // 프로젝트 화면에서 넘어오면(?tag=) 그 태그의 기록 목록, 아니면 프로젝트 모아보기가 먼저
  const tag = new URLSearchParams(location.search).get("tag") ?? "";
  const [kind, setKind] = useState(tag ? "" : "project"),
    [adding, setAdding] = useState(false);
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
          <div className="sheet-split">
            <button onClick={() => go("/records/new")}>
              <Icon name="image" size={32} />
              사진 기록 남기기
            </button>
            <button onClick={() => go("/artifacts/new")}>
              <svg
                width="32"
                height="32"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
                <path d="M14 3v5h5M9 13h6M9 17h6" />
              </svg>
              결과물 추가하기
            </button>
          </div>
        </Sheet>
      )}
      <main className="page-content">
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
        {kind === "project" ? <Projects /> : <Records kind={kind} tag={tag} />}
      </main>
    </>
  );
}
function Records({ kind, tag }: { kind: string; tag: string }) {
  const [query, setQuery] = useState(""),
    [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ q: term });
  for (const [key, value] of Object.entries({ kinds: kind, tagIds: tag }))
    if (value) params.set(key, value);
  const { data, error, more, busy } = usePaged<Source>("/search?" + params);
  return (
    <>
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
      </div>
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
    </>
  );
}
