import { useEffect, useState, type ReactNode } from "react";
import { type Source } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Empty,
  Loading,
  go,
  useLoad,
  usePaged,
} from "./ui";

export function Archive({
  renderSource,
}: {
  renderSource: (s: Source) => ReactNode;
}) {
  const [kind, setKind] = useState("record"),
    [query, setQuery] = useState(""),
    [term, setTerm] = useState(""),
    [tag, setTag] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [origin, setOrigin] = useState(""),
    [sort, setSort] = useState("activityDate"),
    [order, setOrder] = useState("desc");
  const { data: tags } = useLoad<any>("/tags?limit=100");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ q: term, sortBy: sort, order });
  for (const [key, value] of Object.entries({
    kinds: kind,
    tagIds: tag,
    from,
    to,
    origin,
  }))
    if (value) params.set(key, value);
  const { data, error, more, busy } = usePaged<Source>("/search?" + params);
  return (
    <>
      <Header title="내 기록">
        <Button secondary onClick={() => go("/collaborations")}>
          참여 요청
        </Button>
      </Header>
      <main className="page-content">
        <p className="page-intro">
          내가 해온 일들이 모이는 곳.
          <br />
          <strong>나의 기록과 함께한 기록을 찾아봐.</strong>
        </p>
        <div className="button-row">
          <Button onClick={() => go("/records/new")}>사진 기록 남기기</Button>
          <Button secondary onClick={() => go("/artifacts/new")}>
            결과물 추가하기
          </Button>
        </div>
        <label className="search-field">
          <input
            aria-label="내 기록 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="과정 기록·결과물·회고 통합 검색"
          />
        </label>
        <div className="segmented">
          {[
            ["", "전체"],
            ["record", "과정 기록"],
            ["artifact", "결과물"],
            ["reflection", "회고"],
          ].map(([value, label]) => (
            <button
              className={kind === value ? "active" : ""}
              key={value}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <details className="filters">
          <summary>정렬과 필터</summary>
          <div className="two-fields">
            <label>
              프로젝트 태그
              <select value={tag} onChange={(e) => setTag(e.target.value)}>
                <option value="">모든 태그</option>
                {tags?.items.map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              기록 참여
              <select
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
              >
                <option value="">내가 쓰거나 참여한 기록</option>
                <option value="authored">내가 작성한 기록</option>
                <option value="collaborated">함께한 기록</option>
              </select>
            </label>
            <label>
              시작일
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              종료일
              <input
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <label>
              정렬 기준
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="activityDate">활동일</option>
                <option value="createdAt">등록일</option>
              </select>
            </label>
            <label>
              순서
              <select value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="desc">최신순</option>
                <option value="asc">오래된순</option>
              </select>
            </label>
          </div>
        </details>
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
                  className="reflection-result"
                  key={s.id}
                  onClick={() => go(`/evidence/${s.evidenceId}`)}
                >
                  <span>나의 회고</span>
                  <p>{s.text}</p>
                  <small>{s.activityDate}</small>
                </button>
              ) : (
                renderSource(s)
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
