import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type User, type Source } from "./api";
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

export function UserSearch({
  onSelect,
  label = "함께한 사람 찾기",
}: {
  onSelect: (u: any) => Promise<void>;
  label?: string;
}) {
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="people-search">
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(query.trim());
        }}
      >
        <label>
          {label}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={100}
            placeholder="닉네임으로 찾기"
          />
        </label>
        <Button type="submit" secondary disabled={!query.trim()}>
          검색
        </Button>
      </form>
      <ErrorBox message={error} />
      {search && (
        <UserResults
          key={search}
          query={search}
          busy={busy}
          select={async (u) => {
            setBusy(true);
            setError("");
            try {
              await onSelect(u);
              setSearch("");
              setQuery("");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}
function UserResults({
  query,
  select,
  busy,
}: {
  query: string;
  select: (u: any) => void;
  busy: boolean;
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
        <p className="helper">이 닉네임을 가진 사용자를 찾지 못했어요.</p>
      ) : (
        data.items.map((u) => (
          <button
            className="person-row"
            key={u.id}
            disabled={busy}
            onClick={() => select(u)}
          >
            {u.profileImageUrl ? (
              <img className="avatar" src={u.profileImageUrl} alt="" />
            ) : (
              <span className="avatar">{u.nickname.slice(0, 1)}</span>
            )}
            <span>{u.nickname}</span>
            <span>선택</span>
          </button>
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
          신고를 접수했어요. 마이페이지에서 확인할 수 있어요.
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
}: {
  source: Source;
  user: User;
  details: any;
  reload: () => void;
}) {
  const owner = source.ownerId === user.id,
    plural = source.kind === "record" ? "records" : "artifacts";
  const [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const [role, setRole] = useState(""),
    [reason, setReason] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const evidence = usePaged<Source>(
    "/me/materials?kinds=record,artifact,reflection",
  );
  const [external, setExternal] = useState<any>();
  const [allowed, setAllowed] = useState<string[]>([]);
  useEffect(() => {
    setEvidenceIds(details.contribution?.evidenceIds ?? []);
    setRole(details.contribution?.role ?? "");
    setReason(details.contribution?.reason ?? "");
  }, [details.contribution]);
  useEffect(() => {
    api(`/${plural}/${source.id}/visibility`)
      .then((r) => {
        setExternal(r.externalUse);
        setAllowed(r.externalUse.allowedUserIds ?? []);
      })
      .catch((e) => setError(e.message));
  }, [plural, source.id]);
  async function act(run: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await run();
      setNote(message);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="source-extras">
      <ErrorBox message={error} />
      {note && (
        <p role="status" className="helper">
          {note}
        </p>
      )}
      <h2>함께한 사람과 나의 역할</h2>
      <div className="tag-row">
        {details.participants?.map((p: any) => (
          <span className="tag" key={p.id}>
            {p.nickname}
          </span>
        ))}
      </div>
      {owner && source.kind === "record" && (
        <UserSearch
          onSelect={async (u) => {
            await api(`/records/${source.id}/collaborations`, "POST", {
              userIds: [u.id],
            });
            setNote(`${u.nickname}님에게 참여 요청을 보냈어요.`);
          }}
        />
      )}
      {details.capabilities?.canLeave && (
        <Button
          secondary
          disabled={busy}
          onClick={() =>
            act(async () => {
              await api(`/records/${source.id}/collaborations/me`, "PATCH", {
                action: "leave",
              });
              go("/library");
            }, "공동 기록 연결을 해제했어요.")
          }
        >
          참여 연결 해제
        </Button>
      )}
      {details.capabilities?.canContribute && (
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              () =>
                api(`/${plural}/${source.id}/contributions/me`, "PUT", {
                  role,
                  reason,
                  evidenceIds,
                }),
              "나의 역할을 저장했어요.",
            );
          }}
        >
          <label>
            내가 맡은 역할
            <textarea
              value={role}
              onChange={(e) => setRole(e.target.value)}
              maxLength={1000}
              required
              placeholder="이 활동에서 내가 직접 한 일"
            />
          </label>
          <label>
            이렇게 선택한 이유
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
            />
          </label>
          <details>
            <summary>내 역할을 설명할 자료 선택</summary>
            {evidence.data?.items.map((s) => (
              <label className="check-label" key={s.evidenceId}>
                <input
                  type="checkbox"
                  checked={evidenceIds.includes(s.evidenceId)}
                  onChange={(e) =>
                    setEvidenceIds(
                      e.target.checked
                        ? [...evidenceIds, s.evidenceId]
                        : evidenceIds.filter((key) => key !== s.evidenceId),
                    )
                  }
                />
                {s.title || s.caption || s.text || "사진 기록"}
              </label>
            ))}
            {evidence.data?.nextCursor && (
              <Button secondary onClick={evidence.more}>
                자료 더 보기
              </Button>
            )}
            <ErrorBox message={evidence.error} />
          </details>
          <Button secondary type="submit" disabled={busy}>
            내 역할 저장
          </Button>
        </form>
      )}
      {owner && (
        <div className="stack-form">
          <h2>누구에게 보여줄까?</h2>
          <label>
            기록 공개 범위
            <select
              value={source.visibility}
              disabled={busy}
              onChange={(e) =>
                act(
                  () =>
                    api(`/${plural}/${source.id}/visibility`, "PATCH", {
                      visibility: e.target.value,
                    }),
                  "공개 범위를 바꿨어요.",
                )
              }
            >
              <option value="private">나만 보기</option>
              <option value="participants">수락한 참여자</option>
            </select>
          </label>
          <p className="helper">
            참여자가 이 자료를 본인 웹사이트에서 외부에 공유할 수 있는지도 직접
            정해요.
          </p>
          <label>
            참여자의 외부 공유
            <select
              value={external?.mode ?? "owner_only"}
              onChange={(e) =>
                setExternal({ ...external, mode: e.target.value })
              }
            >
              <option value="owner_only">나만 사용</option>
              <option value="accepted_participants">
                수락한 참여자 모두 허용
              </option>
              <option value="selected_participants">
                선택한 참여자만 허용
              </option>
            </select>
          </label>
          {external?.mode === "selected_participants" && (
            <div className="check-list">
              {details.participants?.map((p: any) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={allowed.includes(p.id)}
                    onChange={(e) =>
                      setAllowed(
                        e.target.checked
                          ? [...allowed, p.id]
                          : allowed.filter((x) => x !== p.id),
                      )
                    }
                  />
                  {p.nickname}
                </label>
              ))}
            </div>
          )}
          <Button
            secondary
            disabled={busy}
            onClick={() =>
              act(
                () =>
                  api(
                    `/${plural}/${source.id}/external-use-permissions`,
                    "PUT",
                    {
                      mode: external?.mode ?? "owner_only",
                      allowedUserIds: allowed,
                    },
                  ),
                "외부 공유 권한을 저장했어요.",
              )
            }
          >
            외부 공유 권한 저장
          </Button>
        </div>
      )}
      {!owner && (
        <div className="button-row">
          <Button
            secondary
            onClick={() =>
              act(async () => {
                const r = await api("/site-drafts", "POST", {
                  evidenceIds: [source.evidenceId],
                });
                go(`/site/edit/${r.draft.id}`);
              }, "")
            }
          >
            내 웹사이트에 담기
          </Button>
          {source.kind === "record" && (
            <Button
              secondary
              onClick={() => go(`/messages?record=${source.id}`)}
            >
              함께한 활동 돌아보기
            </Button>
          )}
        </div>
      )}
      {source.kind === "record" && (
        <>
          <Reactions source={source} details={details} reload={reload} />
          <Comments source={source} user={user} />
          {!owner && <RecordReply recordId={source.id} />}
        </>
      )}
      {!owner && (
        <>
          <Button
            secondary
            disabled={busy}
            onClick={() =>
              act(async () => {
                await api(`/blocks/${source.ownerId}`, "PUT", {});
                go("/library");
              }, "사용자를 차단했어요.")
            }
          >
            작성자 차단
          </Button>
          {source.kind === "record" && (
            <ReportForm type="record" targetId={source.id} />
          )}
        </>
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
      <h2>이 순간에 반응하기</h2>
      <div className="reaction-row">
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
            {emoji} <span>{details.reactions?.[emoji] ?? 0}</span>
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
      <h2>함께 나누는 이야기</h2>
      <ErrorBox message={error || failure} />
      {data?.items.map((c) => (
        <article key={c.id} className="comment">
          <strong>{c.author?.nickname}</strong>
          <p>{c.text}</p>
          {c.ownerId === user.id ? (
            <div className="button-row">
              <button
                className="text-button"
                onClick={() => {
                  setEdit(c.id);
                  setText(c.text);
                }}
              >
                댓글 수정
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
                댓글 삭제
              </button>
            </div>
          ) : (
            <ReportForm type="comment" targetId={c.id} />
          )}
        </article>
      ))}
      {data?.nextCursor && (
        <Button secondary onClick={more}>
          댓글 더 보기
        </Button>
      )}
      <form onSubmit={submit} className="stack-form">
        <label>
          {edit ? "댓글 고치기" : "댓글 남기기"}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            required
          />
        </label>
        <Button type="submit" disabled={busy || !text.trim()}>
          {edit ? "댓글 수정 저장" : "댓글 보내기"}
        </Button>
        {edit && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setEdit(undefined);
              setText("");
            }}
          >
            수정 취소
          </button>
        )}
      </form>
    </section>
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
      <Header title="함께한 기록" back="/library" />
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
      <Header title="우리의 대화" back="/" />
      <main className="page-content">
        <UserSearch
          label="새 DM 상대 찾기"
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
                onClick={() =>
                  go(
                    item.conversation.kind === "kkuro"
                      ? "/messages"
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
                  <span className="unread-count">{item.unreadCount}</span>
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
        <div className="message-list">
          {all.map((m) => (
            <article
              className={`message ${m.senderId === user.id ? "mine" : "theirs"}`}
              key={m.id}
            >
              <span>
                {m.senderId === user.id ? "나" : data?.conversation.title}
              </span>
              <p>{m.text}</p>
              {m.senderId === user.id && !m.cancelled && (
                <small>
                  {m.sequence <= (data?.conversation.recipientReadSequence ?? 0)
                    ? "읽음"
                    : "전송됨"}
                </small>
              )}
              {m.record && (
                <button
                  className="text-button"
                  onClick={() => go(`/records/${m.record.id}`)}
                >
                  연결된 기록 보기
                </button>
              )}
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
          <form onSubmit={send} className="chat-composer">
            <label>
              메시지
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  clientId.current = crypto.randomUUID();
                }}
                maxLength={5000}
                required
              />
            </label>
            <Button type="submit" disabled={busy || !text.trim()}>
              메시지 보내기
            </Button>
          </form>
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
