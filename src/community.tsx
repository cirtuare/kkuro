import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { api, type User, type Source } from "./api";
import {
  Button,
  ErrorBox,
  Header,
  Icon,
  Empty,
  Loading,
  go,
  dateLabel,
  useLoad,
  usePaged,
} from "./ui";

import { sourceTitle } from "./ui";

export function UserSearch({
  onSelect,
  label = "함께한 사람 찾기",
  action = "선택",
  exclude = [],
}: {
  onSelect: (u: any) => Promise<void>;
  label?: string;
  action?: string;
  exclude?: string[];
}) {
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const recent = useLoad<{ items: any[] }>("/me/collaborators");
  const recentPeople = (recent.data?.items ?? []).filter(
    (u) => !exclude.includes(u.id),
  );
  async function choose(u: any) {
    setBusy(true);
    setError("");
    try {
      await onSelect(u);
      setSearch("");
      setQuery("");
      recent.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="people-search">
      <div className="inline-form" role="search">
        <label className="search-field">
          <span className="sr-only">{label} (이름이나 @아이디)</span>
          <Icon name="search" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                setSearch(query.trim());
              }
            }}
            maxLength={100}
            placeholder="이름이나 @아이디로 찾기"
          />
        </label>
        <Button
          secondary
          disabled={!query.trim()}
          onClick={() => setSearch(query.trim())}
        >
          검색
        </Button>
      </div>
      <ErrorBox message={error} />
      {!search && !!recentPeople.length && (
        <div className="person-results">
          <p className="helper">전에 함께한 친구</p>
          {recentPeople.map((u) => (
            <PersonRow
              key={u.id}
              u={u}
              busy={busy}
              action={action}
              pick={choose}
            />
          ))}
        </div>
      )}
      {search && (
        <UserResults
          key={search}
          query={search}
          busy={busy}
          action={action}
          select={choose}
        />
      )}
    </div>
  );
}
function PersonRow({
  u,
  busy,
  action,
  pick,
}: {
  u: any;
  busy: boolean;
  action: string;
  pick: (u: any) => void;
}) {
  return (
    <button className="person-row" disabled={busy} onClick={() => pick(u)}>
      {u.profileImageUrl ? (
        <img className="avatar" src={u.profileImageUrl} alt="" />
      ) : (
        <span className="avatar">{u.nickname.slice(0, 1)}</span>
      )}
      <span>
        {u.nickname}
        <small> @{u.handle}</small>
      </span>
      <span>{action}</span>
    </button>
  );
}
function UserResults({
  query,
  select,
  busy,
  action,
}: {
  query: string;
  select: (u: any) => void;
  busy: boolean;
  action: string;
}) {
  const { data, error, more } = usePaged(
    `/users?q=${encodeURIComponent(query)}`,
  );
  return (
    <div className="person-results">
      <ErrorBox message={error} />
      {!data && !error ? (
        <Loading />
      ) : !data?.items.length ? (
        <p className="helper">
          찾는 친구가 없어요. 이름은 두 글자 이상, 아이디는 정확히 입력해주세요.
        </p>
      ) : (
        data.items.map((u) => (
          <PersonRow
            key={u.id}
            u={u}
            busy={busy}
            action={action}
            pick={select}
          />
        ))
      )}
      {data?.nextCursor && (
        <Button secondary onClick={more}>
          사람 더 보기
        </Button>
      )}
    </div>
  );
}
export function ReportForm({
  type,
  targetId,
}: {
  type: string;
  targetId: string;
}) {
  const [open, setOpen] = useState(false),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [done, setDone] = useState(false),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/reports", "POST", { targetType: type, targetId, reason });
      setDone(true);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="report-control">
      {done ? (
        <p role="status" className="helper">
          신고를 접수했어요. 설정에서 확인할 수 있어요.
        </p>
      ) : (
        <button className="text-button muted" onClick={() => setOpen(!open)}>
          {open ? "신고 취소" : "신고하기"}
        </button>
      )}
      {open && (
        <form onSubmit={submit} className="stack-form">
          <label>
            신고 이유
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
              required
            />
          </label>
          <ErrorBox message={error} />
          <Button type="submit" disabled={busy || !reason.trim()}>
            신고 접수
          </Button>
        </form>
      )}
    </div>
  );
}
export function SourceExtras({
  source,
  user,
  details,
  reload,
  children,
}: {
  source: Source;
  user: User;
  details: any;
  reload: () => void;
  children?: ReactNode;
}) {
  const owner = source.ownerId === user.id;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function act(run: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="source-extras">
      <ErrorBox message={error} />
      {children}
      {source.kind === "record" && (
        <>
          <Reactions source={source} details={details} reload={reload} />
          <Comments source={source} user={user} />
          {!owner && <RecordReply recordId={source.id} />}
        </>
      )}
      {!owner && (
        <div className="detail-foot">
          {details.capabilities?.canLeave && (
            <button
              className="text-button muted"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await api(
                    `/records/${source.id}/collaborations/me`,
                    "PATCH",
                    { action: "leave" },
                  );
                  go("/library");
                })
              }
            >
              참여 연결 해제
            </button>
          )}
          <button
            className="text-button muted"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await api(`/blocks/${source.ownerId}`, "PUT", {});
                go("/library");
              })
            }
          >
            작성자 차단
          </button>
          {source.kind === "record" && (
            <ReportForm type="record" targetId={source.id} />
          )}
        </div>
      )}
    </section>
  );
}
function Reactions({
  source,
  details,
  reload,
}: {
  source: Source;
  details: any;
  reload: () => void;
}) {
  const [error, setError] = useState("");
  return (
    <div>
      <div
        className="reaction-row"
        tabIndex={-1}
        data-guide-id="comments-reactions"
        data-guide-message="기록 상세에서 공감 반응을 남기거나 댓글로 이야기를 나눌 수 있어."
      >
        {["👍", "❤️", "👏", "😊", "✨", "💪"].map((emoji) => (
          <button
            key={emoji}
            aria-label={`${emoji} 반응`}
            aria-pressed={details.myReaction === emoji}
            onClick={async () => {
              try {
                await api(
                  `/records/${source.id}/reactions/me`,
                  details.myReaction === emoji ? "DELETE" : "PUT",
                  details.myReaction === emoji ? undefined : { emoji },
                );
                reload();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {emoji}
            {!!details.reactions?.[emoji] && (
              <span>{details.reactions[emoji]}</span>
            )}
          </button>
        ))}
      </div>
      <ErrorBox message={error} />
    </div>
  );
}
function Comments({ source, user }: { source: Source; user: User }) {
  const { data, error, reload, more } = usePaged(
    `/records/${source.id}/comments`,
  );
  const [text, setText] = useState(""),
    [edit, setEdit] = useState<string>(),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(
        edit ? `/comments/${edit}` : `/records/${source.id}/comments`,
        edit ? "PATCH" : "POST",
        { text },
      );
      setText("");
      setEdit(undefined);
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="comments">
      <h2>댓글</h2>
      <ErrorBox message={error || failure} />
      {data?.items.map((c) => {
        const nick: string = c.author?.nickname ?? "";
        const kkuro = nick === "꾸로";
        return (
          <article key={c.id} className="comment">
            <Face
              nickname={nick}
              src={
                kkuro ? "/design/kkuro-pose-a.svg" : c.author?.profileImageUrl
              }
            />
            <div className="comment-main">
              <p>
                <strong>{nick}</strong> {c.text}
              </p>
              <div className="comment-meta">
                {c.createdAt && <time>{dateLabel(c.createdAt)}</time>}
                {c.ownerId === user.id ? (
                  <>
                    <button
                      className="text-button"
                      onClick={() => {
                        setEdit(c.id);
                        setText(c.text);
                      }}
                    >
                      수정
                    </button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          await api(`/comments/${c.id}`, "DELETE");
                          reload();
                        } catch (e) {
                          setFailure((e as Error).message);
                        }
                      }}
                    >
                      삭제
                    </button>
                  </>
                ) : (
                  !kkuro && <ReportForm type="comment" targetId={c.id} />
                )}
              </div>
            </div>
          </article>
        );
      })}
      {data?.nextCursor && (
        <Button secondary onClick={more}>
          댓글 더 보기
        </Button>
      )}
      <form onSubmit={submit} className="comment-composer">
        <Face nickname={user.nickname} src={user.profileImageUrl} />
        <label className="sr-only" htmlFor="comment-text">
          {edit ? "댓글 고치기" : "댓글 남기기"}
        </label>
        <input
          id="comment-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          placeholder={edit ? "댓글 고치기" : "댓글 달기..."}
          required
        />
        {edit && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setEdit(undefined);
              setText("");
            }}
          >
            취소
          </button>
        )}
        <button
          type="submit"
          className="text-button post"
          disabled={busy || !text.trim()}
        >
          {edit ? "저장" : "게시"}
        </button>
      </form>
    </section>
  );
}
// 댓글용 작은 아바타: 사진이 없으면 이니셜
function Face({ nickname, src }: { nickname: string; src?: string | null }) {
  return (
    <span className="avatar">
      {src ? <img src={src} alt="" /> : nickname.slice(0, 1)}
    </span>
  );
}
function RecordReply({ recordId }: { recordId: string }) {
  const [text, setText] = useState(""),
    [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await api(`/records/${recordId}/replies`, "POST", {
            text,
            clientMessageId: key.current,
          });
          go(`/conversations/${r.conversationId}`);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        이 기록에 대해 DM 보내기
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            key.current = crypto.randomUUID();
          }}
          maxLength={5000}
          required
        />
      </label>
      <ErrorBox message={error} />
      <Button type="submit" disabled={busy || !text.trim()}>
        작성자에게 DM 보내기
      </Button>
    </form>
  );
}
export function Invitations() {
  const { data, error, reload, more } = usePaged("/me/collaborations");
  const [failure, setFailure] = useState("");
  return (
    <>
      <Header title="공유한 기록" back="/library" />
      <main className="page-content">
        <p className="page-intro">
          수락한 활동은 같은 원본을 함께 봐요.
          <br />내 역할과 회고는 따로 남길 수 있어요.
        </p>
        <ErrorBox message={error || failure} />
        {!data ? (
          <Loading />
        ) : !data.items.length ? (
          <Empty title="아직 참여 요청이 없어요">
            함께한 사람이 기록에서 나를 초대하면 여기에 보여요.
          </Empty>
        ) : (
          data.items.map((c) => (
            <article className="invitation" key={c.id}>
              <h2>{c.inviter?.nickname}님의 참여 요청</h2>
              <p>
                {
                  (
                    {
                      pending: "참여 확인을 기다리고 있어요.",
                      accepted: "함께 기록하고 있어요.",
                      declined: "거절한 요청이에요.",
                      left: "연결을 해제한 기록이에요.",
                    } as any
                  )[c.status]
                }
              </p>
              {c.record && (
                <button
                  className="text-button"
                  onClick={() => go(`/records/${c.recordId}`)}
                >
                  기록 열기
                </button>
              )}
              <div className="button-row">
                {(c.status === "pending"
                  ? [
                      ["accept", "참여 수락"],
                      ["decline", "거절"],
                    ]
                  : c.status === "accepted"
                    ? [["leave", "연결 해제"]]
                    : []
                ).map(([action, label]) => (
                  <Button
                    key={action}
                    secondary={action !== "accept"}
                    onClick={async () => {
                      try {
                        await api(
                          `/records/${c.recordId}/collaborations/me`,
                          "PATCH",
                          { action },
                        );
                        reload();
                      } catch (e) {
                        setFailure((e as Error).message);
                      }
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </article>
          ))
        )}
        {data?.nextCursor && (
          <Button secondary onClick={more}>
            요청 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
export function Inbox() {
  const { data, error, reload, more } = usePaged("/conversations");
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <Header title="돌아보기" back="/" />
      <main className="page-content">
        <p className="page-intro">
          기록을 남기면 꾸로가 가볍게 물어봐요. 친구가 태그해 준 기록 이야기도
          여기로 와요.
        </p>
        <UserSearch
          label="친구와 이야기 시작하기"
          onSelect={async (u) => {
            const r = await api("/conversations", "POST", {
              recipientUserId: u.id,
            });
            go(`/conversations/${r.conversation.id}`);
          }}
        />
        <ErrorBox message={error} />
        {!data ? (
          <Loading />
        ) : (
          <div className="conversation-list">
            {data.items.map((item) => (
              <button
                className="conversation-row"
                key={item.conversation.id}
                data-guide-id={
                  item.conversation.kind === "kkuro" &&
                  !item.conversation.projectId
                    ? "overall-chat"
                    : undefined
                }
                data-guide-message={
                  item.conversation.kind === "kkuro" &&
                  !item.conversation.projectId
                    ? "전체 꾸로 대화에서 기록과 관계없이 편하게 이야기를 나눌 수 있어."
                    : undefined
                }
                onClick={() =>
                  go(
                    item.conversation.kind === "kkuro"
                      ? item.conversation.projectId
                        ? `/messages?project=${item.conversation.projectId}`
                        : "/messages"
                      : `/conversations/${item.conversation.id}`,
                  )
                }
              >
                {item.conversation.kind === "kkuro" ? (
                  <img className="avatar" src="/kkuro.svg" alt="" />
                ) : (
                  <span className="avatar">
                    {item.conversation.title.slice(0, 1)}
                  </span>
                )}
                <span>
                  <strong>{item.conversation.title}</strong>
                  <small>
                    {item.lastMessage?.text ?? "새로운 이야기를 시작해요."}
                  </small>
                </span>
                {item.unreadCount > 0 && (
                  <span
                    className="unread-count"
                    aria-label={`안 읽은 이야기 ${item.unreadCount}개`}
                  />
                )}
              </button>
            ))}
          </div>
        )}
        {data?.nextCursor && (
          <Button secondary onClick={more}>
            대화 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
// 인스타 스토리 답장처럼 대화에 붙는 기록 카드 (사진·제목, 누르면 기록으로)
export function RecordCard({ recordId }: { recordId: string }) {
  const { data } = useLoad<{ record: Source }>(`/records/${recordId}`);
  const r = data?.record;
  if (!r) return null;
  return (
    <button className="story-reply" onClick={() => go(`/records/${r.id}`)}>
      {r.assets?.[0] && <img src={r.assets[0].url} alt="" />}
      <span>
        {r.tags?.[0] && <small>{r.tags[0].name}</small>}
        <strong>{sourceTitle(r)}</strong>
      </span>
    </button>
  );
}
export function HumanChat({
  conversationId,
  user,
}: {
  conversationId: string;
  user: User;
}) {
  const { data, error, reload } = useLoad<any>(
    `/conversations/${conversationId}/messages`,
  );
  const [older, setOlder] = useState<any[]>([]),
    [cursor, setCursor] = useState<string | null | undefined>();
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const clientId = useRef(crypto.randomUUID());
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, 15000);
    const focus = () => reload();
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, []);
  useEffect(() => {
    if (data?.items[0])
      void api(`/conversations/${conversationId}/read`, "PUT", {
        lastReadMessageId: data.items[0].id,
      }).catch((e) => setFailure(e.message));
  }, [data?.items[0]?.id]);
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      await api(`/conversations/${conversationId}/messages`, "POST", {
        text,
        clientMessageId: clientId.current,
      });
      setText("");
      clientId.current = crypto.randomUUID();
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    scrollTo(0, document.body.scrollHeight);
  }, [data?.items[0]?.id]);
  const all = [
    ...new Map(
      [...(data?.items ?? []), ...older].map((m) => [m.id, m]),
    ).values(),
  ].sort((a, b) => a.sequence - b.sequence);
  return (
    <>
      <Header title={data?.conversation.title ?? "대화"} back="/inbox" />
      <main className="page-content messages">
        <ErrorBox message={error || failure} />
        {(cursor === undefined ? data?.nextCursor : cursor) && (
          <Button
            secondary
            onClick={async () => {
              try {
                const r = await api(
                  `/conversations/${conversationId}/messages?cursor=${encodeURIComponent(cursor ?? data.nextCursor)}`,
                );
                setOlder([...older, ...r.items]);
                setCursor(r.nextCursor);
              } catch (e) {
                setFailure((e as Error).message);
              }
            }}
          >
            이전 메시지 보기
          </Button>
        )}
        <div className="message-list thread">
          {all.map((m) => (
            <article
              className={`message ${m.senderId === user.id ? "mine" : "theirs"}`}
              key={m.id}
            >
              <p>{m.text}</p>
              {m.senderId === user.id && !m.cancelled && (
                <small>
                  {m.sequence <= (data?.conversation.recipientReadSequence ?? 0)
                    ? "읽음"
                    : "전송됨"}
                </small>
              )}
              {m.record && <RecordCard recordId={m.record.id} />}
              {m.recordUnavailable && (
                <small>더 이상 볼 수 없는 기록이에요.</small>
              )}
              {!m.cancelled &&
                (m.senderId === user.id ? (
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await api(`/messages/${m.id}`, "DELETE");
                        setOlder([]);
                        setCursor(undefined);
                        reload();
                      } catch (e) {
                        setFailure((e as Error).message);
                      }
                    }}
                  >
                    전송 취소
                  </button>
                ) : (
                  <ReportForm type="message" targetId={m.id} />
                ))}
            </article>
          ))}
        </div>
        {data?.conversation.blocked ? (
          <p className="notice">
            차단되었거나 탈퇴한 사용자에게는 메시지를 보낼 수 없어요.
          </p>
        ) : (
          <div className="chat-next">
            <form onSubmit={send} className="dm-composer">
              <textarea
                aria-label="메시지"
                placeholder="메시지 보내기..."
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  clientId.current = crypto.randomUUID();
                }}
                rows={1}
                maxLength={5000}
                required
              />
              <button
                type="submit"
                className="text-button"
                aria-label="메시지 보내기"
                disabled={busy || !text.trim()}
              >
                보내기
              </button>
            </form>
          </div>
        )}
        {data?.conversation.recipient && !data.conversation.blocked && (
          <button
            className="text-button danger"
            onClick={async () => {
              try {
                await api(
                  `/blocks/${data.conversation.recipient.id}`,
                  "PUT",
                  {},
                );
                reload();
              } catch (e) {
                setFailure((e as Error).message);
              }
            }}
          >
            이 사용자 차단
          </button>
        )}
      </main>
    </>
  );
}
