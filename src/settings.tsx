import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { api, upload, type User } from "./api";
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

export function Preferences() {
  const { data, error } = useLoad<any>("/me/preferences");
  const [form, setForm] = useState<any>(),
    [failure, setFailure] = useState(""),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setForm(data.preferences);
  }, [data]);
  const field = (key: string, value: unknown) => {
    setForm({ ...form, [key]: value });
    setSaved(false);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      const r = await api("/me/preferences", "PATCH", form);
      setForm(r.preferences);
      setSaved(true);
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="질문과 알림" back="/profile" />
      <main className="page-content">
        <p className="page-intro">
          질문도 내 리듬에 맞게.
          <br />
          쉬고 싶을 땐 잠시 멈춰도 괜찮아.
        </p>
        <ErrorBox message={error || failure} />
        {!form ? (
          <Loading />
        ) : (
          <form className="stack-form" onSubmit={submit}>
            <label className="check-label">
              <input
                type="checkbox"
                checked={form.recordPromptEnabled}
                onChange={(e) => field("recordPromptEnabled", e.target.checked)}
              />
              기록을 남기거나 공동 참여를 수락하면 꾸로 질문 받기
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={form.weeklyEnabled}
                onChange={(e) => field("weeklyEnabled", e.target.checked)}
              />
              주간 질문 받기
            </label>
            <div className="two-fields">
              <label>
                질문 요일
                <select
                  value={form.weekday}
                  onChange={(e) => field("weekday", Number(e.target.value))}
                >
                  {["월", "화", "수", "목", "금", "토", "일"].map((day, i) => (
                    <option value={i} key={day}>
                      {day}요일
                    </option>
                  ))}
                </select>
              </label>
              <label>
                질문 시간
                <input
                  type="time"
                  value={form.localTime}
                  onChange={(e) => field("localTime", e.target.value)}
                  required
                />
              </label>
            </div>
            <label>
              시간대
              <input
                value={form.timezone}
                onChange={(e) => field("timezone", e.target.value)}
                placeholder="Asia/Seoul"
                required
              />
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={form.dmNotificationEnabled}
                onChange={(e) =>
                  field("dmNotificationEnabled", e.target.checked)
                }
              />
              새 DM을 앱 알림함에서 알려주기
            </label>
            <div className="two-fields">
              <label>
                휴식 시작
                <input
                  type="time"
                  value={form.quietStart ?? ""}
                  onChange={(e) => field("quietStart", e.target.value || null)}
                />
              </label>
              <label>
                휴식 끝
                <input
                  type="time"
                  value={form.quietEnd ?? ""}
                  onChange={(e) => field("quietEnd", e.target.value || null)}
                />
              </label>
            </div>
            <p className="helper">
              휴식 시간에는 질문과 알림을 모아두었다가 이후에 보여줘요. 시간을
              비우면 휴식 시간을 사용하지 않아요.
            </p>
            <label>
              질문과 알림을 잠시 멈추기
              <select
                value={form.pausedUntil ? "paused" : "active"}
                onChange={(e) =>
                  field(
                    "pausedUntil",
                    e.target.value === "active"
                      ? null
                      : new Date(Date.now() + 7 * 86400000).toISOString(),
                  )
                }
              >
                <option value="active">지금 받기</option>
                <option value="paused">일주일 쉬기</option>
              </select>
            </label>
            {form.pausedUntil && (
              <p className="helper">
                {new Date(form.pausedUntil).toLocaleString("ko-KR")}까지 쉬어요.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {saved ? "저장했어요" : "알림 설정 저장"}
            </Button>
          </form>
        )}
      </main>
    </>
  );
}
export function Safety() {
  const blocks = usePaged("/blocks"),
    reports = usePaged("/me/reports");
  const [error, setError] = useState("");
  return (
    <>
      <Header title="차단과 신고" back="/profile" />
      <main className="page-content">
        <ErrorBox message={error || blocks.error || reports.error} />
        <h2>차단한 사용자</h2>
        {blocks.data?.items.length === 0 && (
          <p className="helper">차단한 사용자가 없어요.</p>
        )}
        {blocks.data?.items.map((b) => (
          <div className="person-row" key={b.id}>
            <strong>{b.blockedUser?.nickname ?? "탈퇴한 사용자"}</strong>
            <Button
              secondary
              onClick={async () => {
                try {
                  await api(`/blocks/${b.userId}`, "DELETE");
                  blocks.reload();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              차단 해제
            </Button>
          </div>
        ))}
        {blocks.data?.nextCursor && (
          <Button secondary onClick={blocks.more}>
            차단 목록 더 보기
          </Button>
        )}
        <h2 className="section-heading">내 신고 내역</h2>
        <p className="helper">
          접수한 신고를 확인할 수 있어요. 상대에게는 신고자를 공개하지 않아요.
        </p>
        {reports.data?.items.length === 0 && <p>접수한 신고가 없어요.</p>}
        {reports.data?.items.map((r) => (
          <article className="comment" key={r.id}>
            <strong>
              {
                ({ record: "기록", comment: "댓글", message: "메시지" } as any)[
                  r.targetType
                ]
              }{" "}
              신고 접수
            </strong>
            <p>{r.reason}</p>
            <small>{new Date(r.createdAt).toLocaleString("ko-KR")}</small>
          </article>
        ))}
        {reports.data?.nextCursor && (
          <Button secondary onClick={reports.more}>
            신고 내역 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
export function Notifications() {
  const { data, error, reload, more } = usePaged("/me/notifications");
  const [failure, setFailure] = useState("");
  return (
    <>
      <Header title="알림함" back="/" />
      <main className="page-content">
        <ErrorBox message={error || failure} />
        {!data ? (
          <Loading />
        ) : !data.items.length ? (
          <Empty title="새 소식이 아직 없어요">
            참여 요청, 질문, 새 DM이 도착하면 알려줄게요.
          </Empty>
        ) : (
          data.items.map((n) => (
            <button
              className={`notification ${n.read ? "read" : ""}`}
              key={n.id}
              onClick={async () => {
                try {
                  await api(`/notifications/${n.id}`, "PATCH", { read: true });
                  reload();
                  go(n.href);
                } catch (e) {
                  setFailure((e as Error).message);
                }
              }}
            >
              <strong>
                {
                  (
                    {
                      message: "새 메시지가 도착했어요",
                      prompt: "꾸로가 이야기를 기다려요",
                      collaboration: "함께한 기록의 참여 요청이 왔어요",
                    } as any
                  )[n.kind]
                }
              </strong>
              <small>{new Date(n.deliveredAt).toLocaleString("ko-KR")}</small>
            </button>
          ))
        )}
        {data?.nextCursor && (
          <Button secondary onClick={more}>
            알림 더 보기
          </Button>
        )}
      </main>
    </>
  );
}
export function ProfilePhoto({
  user,
  setUser,
}: {
  user: User;
  setUser: (u: User) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function change(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const profileUploadId = await upload(file, "profile");
      const r = await api("/me", "PATCH", { profileUploadId });
      setUser(r.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="profile-photo-control">
      {user.profileImageUrl && (
        <img
          className="avatar large"
          src={user.profileImageUrl}
          alt="내 프로필 사진"
        />
      )}
      <label className="file-button">
        {busy ? "사진 올리는 중" : "프로필 사진 바꾸기"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => change(e.target.files?.[0])}
        />
      </label>
      {user.profileImageUrl && (
        <button
          className="text-button"
          onClick={async () => {
            try {
              setUser(
                (await api("/me", "PATCH", { profileUploadId: null })).user,
              );
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          프로필 사진 지우기
        </button>
      )}
      <ErrorBox message={error} />
    </div>
  );
}
export function CloseAccount({ user }: { user: User }) {
  const [open, setOpen] = useState(false),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function close() {
    setBusy(true);
    setError("");
    try {
      const config = await api("/auth/config");
      if (!config.configured)
        throw Error("카카오 연결 상태를 확인한 뒤 다시 시도해주세요.");
      sessionStorage.setItem(
        "kkuro-close-account",
        JSON.stringify({ userId: user.id, at: Date.now() }),
      );
      const client = createClient(config.supabaseUrl, config.supabaseKey, {
        auth: {
          flowType: "pkce",
          persistSession: true,
          storage: sessionStorage,
          storageKey: "kkuro-oauth",
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const { error } = await client.auth.signInWithOAuth({
        provider: "kakao",
        options: {
          redirectTo: location.origin + "/auth/callback",
          queryParams: { scope: "", prompt: "login" },
        },
      });
      if (error) throw error;
    } catch (e) {
      sessionStorage.removeItem("kkuro-close-account");
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="account-close">
      <button className="text-button danger" onClick={() => setOpen(!open)}>
        계정 탈퇴
      </button>
      {open && (
        <div className="confirm-box">
          <h2>계정 이용을 끝낼까요?</h2>
          <p>
            내 기록·회고·웹사이트·파일이 삭제되고 공유 링크가 종료돼요. 공동
            기록 연결도 끊어지며 복구할 수 없어요.
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />
            삭제되는 내용을 확인했고 탈퇴에 동의해요.
          </label>
          <ErrorBox message={error} />
          <Button disabled={!confirm || busy} onClick={close}>
            카카오로 본인 확인 후 탈퇴
          </Button>
          <button className="text-button" onClick={() => setOpen(false)}>
            계속 이용할래요
          </button>
        </div>
      )}
    </section>
  );
}
