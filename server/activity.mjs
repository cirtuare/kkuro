import { id, now } from "./store.mjs";
import {
  fail,
  string,
  choice,
  integer,
  ids,
  date,
  uuid,
  page,
} from "./validation.mjs";
import { withAiBudget, requireAiConsent } from "./ai-budget.mjs";

const defaults = {
  weeklyEnabled: false,
  weekday: 6,
  localTime: "18:00",
  timezone: "Asia/Seoul",
  recordPromptEnabled: true,
  quietStart: "22:00",
  quietEnd: "08:00",
  pausedUntil: null,
  dmNotificationEnabled: true,
  aiConsent: false,
};
const clock = (value) => {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    fail(422, "INVALID_TIME", "시간을 확인해주세요.");
  return value;
};
const timestamp = (value) => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    fail(422, "INVALID_TIME", "날짜와 시간을 확인해주세요.");
  return new Date(value).toISOString();
};
export function activity({
  store,
  d,
  social,
  ai,
  defer,
  files,
  deleteIdentity,
}) {
  const { db } = store;
  let running;
  function preferences(user) {
    return { ...defaults, ...store.get(`preferences:${user.id}`) };
  }
  function localParts(p, at) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: p.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(new Date(at))
        .map((x) => [x.type, x.value]),
    );
    return {
      day: `${parts.year}-${parts.month}-${parts.day}`,
      time: `${parts.hour}:${parts.minute}`,
      weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(
        parts.weekday,
      ),
    };
  }
  function resting(p, at) {
    if (p.pausedUntil && Date.parse(p.pausedUntil) > at) return true;
    const time = localParts(p, at).time;
    return (
      !!p.quietStart &&
      !!p.quietEnd &&
      p.quietStart !== p.quietEnd &&
      (p.quietStart < p.quietEnd
        ? time >= p.quietStart && time < p.quietEnd
        : time >= p.quietStart || time < p.quietEnd)
    );
  }
  const schedule = () => defer?.(Promise.resolve().then(() => run()));
  function notify(body) {
    const user = { id: body.recipientUserId };
    if (!d.activeUser(user.id)) return null;
    const key = `notification:${body.eventId}:${user.id}`;
    return (
      store.get(key) ??
      store.insert(
        "notification",
        user,
        { ...body, status: "queued", read: false },
        key,
      )
    );
  }
  function recordPrompt(body) {
    const type = choice(
      body.eventType,
      ["record_created", "collaboration_accepted"],
      "질문 계기",
    );
    const user = { id: string(body.recipientUserId, "수신자", 100, 1) };
    const source = d.find(string(body.recordId, "기록", 100, 1), "record");
    if (
      !d.member(source, user) ||
      (type === "record_created" && source.ownerId !== user.id)
    )
      fail(403, "INVALID_EVENT", "기록 참여 상태를 확인해주세요.");
    const key = `prompt:${string(body.eventId, "이벤트", 200, 1)}:${user.id}`;
    const old = store.get(key);
    if (old) return { jobId: old.id, status: "deduplicated" };
    const prompt = store.insert(
      "prompt",
      user,
      {
        recordId: source.id,
        trigger: type,
        scheduledAt: now(),
        status: "scheduled",
      },
      key,
    );
    schedule();
    return { jobId: prompt.id, status: "queued" };
  }
  function weekly(at = Date.now()) {
    let count = 0;
    for (const u of db.prepare("SELECT id FROM users").all()) {
      if (!d.activeUser(u.id)) continue;
      const p = preferences(u),
        local = localParts(p, at);
      if (
        !p.weeklyEnabled ||
        (p.pausedUntil && Date.parse(p.pausedUntil) > at) ||
        local.weekday !== p.weekday ||
        local.time < p.localTime
      )
        continue;
      const key = `weekly:${u.id}:${local.day}`;
      if (!store.get(key)) {
        store.insert(
          "prompt",
          u,
          {
            trigger: "weekly",
            scheduledAt: new Date(at).toISOString(),
            status: "scheduled",
          },
          key,
        );
        count++;
      }
    }
    return {
      jobId: `weekly:${new Date(at).toISOString().slice(0, 16)}`,
      status: count ? "queued" : "deduplicated",
    };
  }
  function tick(at = Date.now()) {
    weekly(at);
    for (const prompt of store.list("prompt")) {
      if (
        !["scheduled", "snoozed"].includes(prompt.status) ||
        Date.parse(prompt.scheduledAt) > at ||
        !d.activeUser(prompt.ownerId)
      )
        continue;
      const user = { id: prompt.ownerId },
        p = preferences(user);
      if (
        prompt.trigger === "weekly" ? !p.weeklyEnabled : !p.recordPromptEnabled
      ) {
        store.save(prompt, { status: "skipped" }, { bump: false });
        continue;
      }
      if (resting(p, at)) continue;
      if (prompt.recordId && !d.readable(store.get(prompt.recordId), user)) {
        store.save(prompt, { status: "unavailable" }, { bump: false });
        continue;
      }
      store.transaction(() => {
        const text =
          prompt.trigger === "weekly"
            ? "이번 주, 기억에 남는 순간 하나만 들려줄래? 네가 맡은 일부터 같이 돌아보자."
            : "이 순간에 네가 한 일이 궁금해. 사진 뒤의 이야기를 같이 남겨볼까?";
        let m = prompt.deliveredMessageId
          ? store.get(prompt.deliveredMessageId)
          : null;
        if (m) m = store.save(m, { text, cancelled: false }, { bump: false });
        else
          m = d.message(user, {
            conversationId: `kkuro-${user.id}`,
            sender: "kkuro",
            kindOfMessage: "prompt",
            promptId: prompt.id,
            recordId: prompt.recordId ?? null,
            text,
          });
        store.save(
          prompt,
          { status: "delivered", deliveredMessageId: m.id },
          { bump: false },
        );
        notify({
          eventId: `${prompt.id}:${prompt.scheduledAt}`,
          recipientUserId: user.id,
          kind: "prompt",
          targetType: "conversation",
          targetId: `kkuro-${user.id}`,
        });
      });
    }
    for (const n of store.list("notification")) {
      if (n.status !== "queued") continue;
      const user = { id: n.ownerId },
        p = preferences(user);
      let allowed =
        d.activeUser(user.id) && (!n.actorId || !d.blocked(user.id, n.actorId));
      if (n.kind === "message" && !p.dmNotificationEnabled) allowed = false;
      if (
        n.kind === "prompt" &&
        p.pausedUntil &&
        Date.parse(p.pausedUntil) > at
      )
        continue;
      try {
        if (n.targetType === "conversation")
          social.conversation(n.targetId, user);
        else if (n.kind === "collaboration")
          allowed &&=
            store.get(`collab:${n.targetId}:${user.id}`)?.status ===
              "pending" && !store.get(n.targetId)?.deletedAt;
        else allowed &&= d.readable(store.get(n.targetId), user);
      } catch {
        allowed = false;
      }
      if (!allowed) store.save(n, { status: "cancelled" }, { bump: false });
      else if (!resting(p, at))
        store.save(
          n,
          {
            status: "delivered",
            deliveredAt: new Date(at).toISOString(),
            href:
              n.kind === "collaboration"
                ? "/collaborations"
                : n.targetType === "record"
                  ? `/records/${n.targetId}`
                  : n.targetId.startsWith("kkuro-")
                    ? "/messages"
                    : `/conversations/${n.targetId}`,
          },
          { bump: false },
        );
    }
  }
  function cleanupUploads(keys, user) {
    const used = new Set(
      [...store.list("record"), ...store.list("artifact")]
        .flatMap((s) => s.uploadIds ?? [])
        .concat(store.list("profile").map((p) => p.profileUploadId)),
    );
    const uploadIds = keys.filter(
      (key) => !used.has(key) && store.get(key) && !store.get(key).deletedAt,
    );
    if (!uploadIds.length) return;
    for (const key of uploadIds)
      store.save(
        store.get(key),
        { deletedAt: now(), status: "deleting" },
        { bump: false },
      );
    store.insert("job", user, {
      task: "cleanup",
      status: "queued",
      uploadIds,
      attemptCount: 0,
      nextAttemptAt: Date.now(),
    });
    schedule();
  }
  function sourcesFor(user, from, to, sessionId) {
    const session = sessionId
      ? d.own(sessionId, user, "reflection_session")
      : null;
    return [
      ...store.list("record"),
      ...store.list("artifact"),
      ...store.list("reflection_answer"),
      ...store.list("contribution"),
    ]
      .filter(
        (s) =>
          d.readable(s, user) &&
          (!session ||
            s.sessionId === session.id ||
            s.id === session.recordId) &&
          (s.activityDate ?? s.createdAt.slice(0, 10)) >= from &&
          (s.activityDate ?? s.createdAt.slice(0, 10)) <= to,
      )
      .slice(0, 30)
      .map((s) => d.viewerEvidence(s, user))
      .filter(Boolean);
  }
  function sourcePayload(keys, user) {
    return d.checkedEvidence(keys, user).map((key) => {
      const e = d.evidence(key, user);
      if (e.sourceStatus !== "current")
        fail(
          409,
          "EVIDENCE_CHANGED",
          "바뀐 자료를 확인한 뒤 다시 요청해주세요.",
        );
      const s = d.sourceView(e.source, user);
      return {
        evidenceId: key,
        version: e.currentVersion,
        kind: s.kind,
        activityDate: s.activityDate ?? s.createdAt.slice(0, 10),
        text: (
          s.text ??
          s.caption ??
          s.role ??
          s.title ??
          (s.blocks ?? [])
            .filter((b) => s.selectedBlockIds?.includes(b.id))
            .map((b) => b.text)
            .join("\n")
        ).slice(0, 5000),
        ...(s.title ? { title: s.title } : {}),
      };
    });
  }
  function letter(user, body, automatic = false) {
    const from = date(body.from),
      to = date(body.to);
    if (from > to)
      fail(422, "INVALID_RANGE", "기간의 시작과 끝을 확인해주세요.");
    const sessionId = body.sessionId
      ? d.own(body.sessionId, user, "reflection_session").id
      : null;
    const old = store
      .list("letter")
      .find(
        (l) =>
          l.ownerId === user.id &&
          (sessionId
            ? l.sessionId === sessionId
            : !l.sessionId &&
              l.from === from &&
              l.to === to &&
              ["queued", "running", "failed"].includes(l.status)),
      );
    if (old && old.status !== "failed") return old;
    const evidenceIds = sourcesFor(user, from, to, sessionId);
    if (!evidenceIds.length) {
      if (automatic) return null;
      fail(422, "NO_EVIDENCE", "이 기간에 남긴 기록이나 회고가 필요해요.");
    }
    const mode = choice(
      body.mode ?? (automatic ? "summary" : "ai"),
      ["ai", "summary"],
      "편지 방식",
    );
    if (mode === "ai") requireAiConsent(store, user);
    if (mode === "ai" && !ai.enabled)
      fail(
        503,
        "AI_NOT_CONFIGURED",
        "AI 연결을 준비하고 있어요. 기록 모아보기로 만들 수 있어요.",
      );
    const l = old
      ? store.save(
          old,
          { status: "queued", mode, evidenceIds, errorCode: null },
          { bump: false },
        )
      : store.insert("letter", user, {
          from,
          to,
          sessionId,
          evidenceIds,
          mode,
          status: "queued",
          hidden: false,
          blocks: [],
          selectedBlockIds: [],
          conversationId: `kkuro-${user.id}`,
        });
    const previous = store.get(`letter-job:${l.id}`);
    social.put("job", `letter-job:${l.id}`, user, {
      task: "letter",
      letterId: l.id,
      status: "queued",
      attemptCount: previous?.attemptCount ?? 0,
      nextAttemptAt: Date.now(),
    });
    schedule();
    return l;
  }
  function completed(user, session) {
    if (session.status !== "completed") return;
    letter(
      user,
      {
        sessionId: session.id,
        from: "1970-01-01",
        to: now().slice(0, 10),
        mode: "summary",
      },
      true,
    );
  }
  function compose(user, draftId, body, edit = false) {
    const clientId = edit ? uuid(body.clientMessageId) : null;
    const request = string(
      edit ? body.text : (body.request ?? ""),
      "작성 요청",
      3000,
      edit ? 1 : 0,
    );
    const sectionIds = ids(body.sectionIds ?? [], "수정 섹션");
    return store.transaction(() => {
      const draft = d.own(draftId, user, "draft");
      const payload = JSON.stringify({
        request,
        sectionIds,
        expectedVersion: body.expectedVersion,
      });
      if (edit) {
        const previous = store.get(`assistant:${draftId}:${clientId}`);
        if (previous) {
          if (previous.payload !== payload)
            fail(409, "MESSAGE_KEY_REUSED", "같은 요청 번호의 내용이 달라요.");
          return {
            messageId: previous.id,
            jobId: previous.jobId,
            draftId,
            status: store.get(previous.jobId)?.status,
          };
        }
      }
      if (draft.status === "applied" || draft.version !== body.expectedVersion)
        fail(
          409,
          "DRAFT_CONFLICT",
          "초안이 바뀌었어요. 새 내용을 확인해주세요.",
        );
      requireAiConsent(store, user);
      if (!ai.enabled)
        fail(
          503,
          "AI_NOT_CONFIGURED",
          "AI 연결을 준비하고 있어요. 직접 편집은 계속할 수 있어요.",
        );
      for (const key of sectionIds)
        if (!draft.sections.some((s) => s.id === key))
          fail(422, "INVALID_SECTION", "수정할 섹션을 확인해주세요.");
      const evidenceIds = [
        ...new Set([
          ...draft.evidenceIds,
          ...draft.sections.flatMap((s) => s.evidenceIds),
        ]),
      ];
      if (!evidenceIds.length)
        fail(422, "NO_EVIDENCE", "도우미가 참고할 자료를 선택해주세요.");
      sourcePayload(evidenceIds, user);
      const key = `compose:${draftId}:${draft.version}`;
      let job = store.get(key);
      if (job && ["queued", "running"].includes(job.status))
        return { jobId: job.id, draftId, status: "composing" };
      job = social.put("job", key, user, {
        task: "compose",
        draftId,
        inputVersion: draft.version,
        evidenceIds,
        request,
        sectionIds,
        status: "queued",
        attemptCount: job?.attemptCount ?? 0,
        nextAttemptAt: Date.now(),
      });
      const message = store.insert(
        "assistant_message",
        user,
        {
          draftId,
          role: "user",
          text: request || "선택한 자료로 웹사이트를 구성해줘.",
          sectionIds,
          jobId: job.id,
          payload,
        },
        edit ? `assistant:${draftId}:${clientId}` : id(),
      );
      schedule();
      return {
        messageId: message.id,
        jobId: job.id,
        draftId,
        status: "composing",
      };
    });
  }
  function validateFresh(sources, user) {
    if (!d.activeUser(user.id))
      fail(409, "ACCOUNT_CLOSED", "계정 이용이 종료됐어요.");
    for (const s of sources) {
      const current = d.evidence(s.evidenceId, user);
      if (
        current.sourceStatus !== "current" ||
        current.currentVersion !== s.version
      )
        fail(
          409,
          "EVIDENCE_CHANGED",
          "작업 중 자료가 바뀌었어요. 다시 확인해주세요.",
        );
    }
  }
  async function execute(job) {
    const user = { id: job.ownerId };
    if (job.task === "cleanup") {
      for (const key of job.uploadIds) await files.remove(key);
      if (job.subject && deleteIdentity) await deleteIdentity(job.subject);
      return;
    }
    if (!d.activeUser(user.id))
      fail(409, "ACCOUNT_CLOSED", "계정 이용이 종료됐어요.");
    if (job.task === "letter") {
      const l = d.own(job.letterId, user, "letter");
      const sources = sourcePayload(l.evidenceIds, user);
      const blocks =
        l.mode === "ai"
          ? await withAiBudget(store, user, () =>
              ai.letter({ from: l.from, to: l.to, sources }),
            )
          : sources.slice(0, 6).map((s) => ({
              text: `“${s.text || s.title || "사진으로 남긴 순간"}”\n이 순간에서 네가 선택한 일은 무엇이었는지 다시 읽어봐.`,
              evidenceIds: [s.evidenceId],
              layout: "stack",
            }));
      store.transaction(() => {
        validateFresh(sources, user);
        const current = d.own(l.id, user, "letter");
        const savedBlocks = blocks.map((b) => ({ ...b, id: id() }));
        const next = d.withEvidence(
          store.save(current, {
            blocks: savedBlocks,
            status: "ready",
            selectedBlockIds: [],
            generation: l.mode,
            errorCode: null,
          }),
          user,
        );
        const message = l.messageId
          ? store.get(l.messageId)
          : d.message(user, {
              conversationId: `kkuro-${user.id}`,
              sender: "kkuro",
              kindOfMessage: "letter",
              letterId: l.id,
              text:
                l.mode === "ai"
                  ? "네 기록을 읽고 편지를 썼어. 어떤 경험에서 나온 이야기인지 함께 확인해봐."
                  : "네가 남긴 말을 한곳에 모아봤어. 천천히 다시 읽어볼래?",
            });
        store.save(next, { messageId: message.id }, { bump: false });
        store.save(
          store.get(job.id),
          { status: "ready", errorCode: null },
          { bump: false },
        );
      });
    } else if (job.task === "compose") {
      const draft = d.own(job.draftId, user, "draft");
      if (draft.version !== job.inputVersion || draft.status === "applied")
        fail(
          409,
          "DRAFT_CONFLICT",
          "새 편집을 보호하기 위해 도우미 결과를 적용하지 않았어요.",
        );
      const sources = sourcePayload(job.evidenceIds, user);
      const blocks = await withAiBudget(store, user, () =>
        ai.compose({
          sources,
          request: job.request,
          description: draft.description,
          emphasis: draft.emphasis,
          layoutRequest: draft.layoutRequest,
          sections: draft.sections
            .filter(
              (s) => !job.sectionIds.length || job.sectionIds.includes(s.id),
            )
            .map(({ text, evidenceIds, layout }) => ({
              text,
              evidenceIds,
              layout,
            })),
        }),
      );
      store.transaction(() => {
        const current = d.own(draft.id, user, "draft");
        if (
          current.version !== job.inputVersion ||
          current.status === "applied"
        )
          fail(
            409,
            "DRAFT_CONFLICT",
            "새 편집을 보호하기 위해 도우미 결과를 적용하지 않았어요.",
          );
        validateFresh(sources, user);
        const generated = blocks.map((b) => ({ ...b, id: id(), type: "text" }));
        let sections = generated;
        if (job.sectionIds.length) {
          const at = current.sections.findIndex((s) =>
            job.sectionIds.includes(s.id),
          );
          sections = current.sections.filter(
            (s) => !job.sectionIds.includes(s.id),
          );
          sections.splice(at, 0, ...generated);
        }
        if (sections.length > 30)
          fail(422, "SECTION_LIMIT", "섹션은 30개까지 저장할 수 있어요.");
        const saved = store.save(current, { sections });
        store.save(
          store.get(job.id),
          { resultVersion: saved.version, status: "ready", errorCode: null },
          { bump: false },
        );
        store.insert("assistant_message", user, {
          draftId: draft.id,
          role: "assistant",
          text: "선택한 자료로 초안을 다듬었어요. 문장과 연결 자료를 확인한 뒤 저장해주세요.",
          jobId: job.id,
        });
      });
    }
  }
  async function run(at = Date.now()) {
    if (running) return running;
    running = (async () => {
      tick(at);
      for (const initial of store
        .list("job")
        .filter(
          (j) =>
            (j.status === "queued" && j.nextAttemptAt <= at) ||
            (j.status === "running" && j.leaseUntil <= at),
        )
        .slice(0, 5)) {
        const job = store.save(
          initial,
          {
            status: "running",
            leaseUntil: at + 120000,
            attemptCount: initial.attemptCount + 1,
          },
          { bump: false },
        );
        try {
          await execute(job);
          store.save(
            store.get(job.id),
            { status: "ready", errorCode: null },
            { bump: false },
          );
        } catch (error) {
          const code = error.code ?? "JOB_FAILED";
          const status =
            job.task === "cleanup"
              ? "queued"
              : code === "DRAFT_CONFLICT" || code === "EVIDENCE_CHANGED"
                ? "conflict"
                : "failed";
          if (store.get(job.id))
            store.save(
              store.get(job.id),
              {
                status,
                errorCode: code,
                nextAttemptAt:
                  Date.now() + Math.min(3600000, 60000 * job.attemptCount),
              },
              { bump: false },
            );
          if (job.letterId && store.get(job.letterId))
            store.save(
              store.get(job.letterId),
              { status: "failed", errorCode: code },
              { bump: false },
            );
        }
      }
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  }
  function install(api, internal) {
    api("GET", "/me/preferences", (req) => ({
      preferences: preferences(req.user),
    }));
    api("PATCH", "/me/preferences", (req) => {
      const patch = {};
      for (const key of [
        "weeklyEnabled",
        "recordPromptEnabled",
        "dmNotificationEnabled",
        "aiConsent",
      ])
        if (req.body[key] !== undefined)
          patch[key] = choice(req.body[key], [true, false], key);
      if (req.body.weekday !== undefined)
        patch.weekday = integer(req.body.weekday, "요일", 0, 6);
      if (req.body.localTime !== undefined)
        patch.localTime = clock(req.body.localTime);
      for (const key of ["quietStart", "quietEnd"])
        if (req.body[key] !== undefined)
          patch[key] = req.body[key] === null ? null : clock(req.body[key]);
      if (req.body.timezone !== undefined) {
        try {
          new Intl.DateTimeFormat("en", {
            timeZone: req.body.timezone,
          }).format();
        } catch {
          fail(422, "INVALID_TIMEZONE", "시간대를 확인해주세요.");
        }
        patch.timezone = string(req.body.timezone, "시간대", 100, 1);
      }
      if (req.body.pausedUntil !== undefined)
        patch.pausedUntil =
          req.body.pausedUntil === null
            ? null
            : timestamp(req.body.pausedUntil);
      social.put("preferences", `preferences:${req.user.id}`, req.user, {
        ...preferences(req.user),
        ...patch,
      });
      return { preferences: preferences(req.user) };
    });
    api("GET", "/me/notifications", (req) =>
      page(
        store
          .list("notification")
          .filter(
            (n) =>
              n.ownerId === req.user.id &&
              n.status === "delivered" &&
              (!n.actorId || !d.blocked(n.actorId, req.user.id)),
          ),
        req.query,
      ),
    );
    api("PATCH", "/notifications/:id", (req) => ({
      notification: store.save(
        d.own(req.params.id, req.user, "notification"),
        { read: true },
        { bump: false },
      ),
    }));
    api(
      "POST",
      "/internal/record-prompt-jobs",
      internal((req) => recordPrompt(req.body)),
      true,
    );
    api(
      "POST",
      "/internal/prompt-jobs",
      internal((req) => {
        const result = weekly(Date.parse(timestamp(req.body.scheduledAt)));
        schedule();
        return result;
      }),
      true,
    );
    api(
      "POST",
      "/internal/notification-jobs",
      internal((req) => {
        const kind = choice(
          req.body.kind,
          ["message", "prompt", "collaboration"],
          "알림 종류",
        );
        const targetType = choice(
          req.body.targetType,
          ["conversation", "record"],
          "알림 대상",
        );
        const n = notify({
          eventId: string(req.body.eventId, "이벤트", 200, 1),
          recipientUserId: string(req.body.recipientUserId, "수신자", 100, 1),
          targetId: string(req.body.targetId, "대상", 100, 1),
          kind,
          targetType,
        });
        schedule();
        return {
          jobId: n?.id ?? null,
          status: n?.status === "delivered" ? "deduplicated" : "queued",
        };
      }),
      true,
    );
    api("PATCH", "/prompts/:id", (req) => {
      const p = d.own(req.params.id, req.user, "prompt");
      if (p.status === "answered")
        fail(409, "PROMPT_ANSWERED", "이미 회고를 시작한 질문이에요.");
      const action = choice(req.body.action, ["snooze", "skip"], "질문 처리");
      const scheduledAt =
        action === "snooze" ? timestamp(req.body.resumeAt) : p.scheduledAt;
      if (action === "snooze" && Date.parse(scheduledAt) <= Date.now())
        fail(422, "INVALID_TIME", "미래 시간을 선택해주세요.");
      return {
        prompt: store.save(
          p,
          { status: action === "snooze" ? "snoozed" : "skipped", scheduledAt },
          { bump: false },
        ),
      };
    });
    api("POST", "/letters", (req, reply) => {
      const l = letter(req.user, req.body);
      reply.code(202);
      return { letterId: l.id, status: l.status };
    });
    api("GET", "/letters", (req) =>
      page(
        store
          .list("letter")
          .filter(
            (l) =>
              l.ownerId === req.user.id &&
              l.hidden === (req.query.hidden === "true"),
          )
          .map(({ blocks, evidenceIds, ...l }) => l),
        req.query,
      ),
    );
    // 편지 문단의 근거가 회고 답변이면 그때의 질문을 함께 돌려준다
    const questionOf = (key) => {
      const s = store.get(store.get(key)?.sourceId);
      return s?.kind === "reflection_answer" && s.questionId
        ? store.get(s.questionId)?.text
        : undefined;
    };
    function letterView(l, user) {
      const rendered = d.preview(l.blocks ?? [], user);
      return {
        letter: {
          ...l,
          // 이 기간에 고른 감정 횟수 (교수 면담 U31 1단계)
          moods: store
            .list("record")
            .filter(
              (r) =>
                r.ownerId === user.id &&
                !r.deletedAt &&
                r.mood &&
                r.activityDate >= l.from &&
                r.activityDate <= l.to,
            )
            .reduce((m, r) => ({ ...m, [r.mood]: (m[r.mood] ?? 0) + 1 }), {}),
          blocks: (l.blocks ?? []).map((b) => {
            const sourceStatus = b.evidenceIds.some(
              (key) => rendered.evidenceStatus[key] === "unavailable",
            )
              ? "unavailable"
              : b.evidenceIds.some(
                    (key) => rendered.evidenceStatus[key] === "review_required",
                  )
                ? "review_required"
                : "current";
            return {
              ...b,
              text: sourceStatus === "unavailable" ? "" : b.text,
              sourceStatus,
              questions:
                sourceStatus === "unavailable"
                  ? []
                  : [...new Set(b.evidenceIds.map(questionOf).filter(Boolean))],
            };
          }),
        },
        ...rendered,
      };
    }
    api("GET", "/letters/:id", (req) => {
      const l = d.own(req.params.id, req.user, "letter");
      // 처음 열어 본 시각: 홈의 새 편지 표시 기준 (U4)
      return letterView(
        l.status === "ready" && !l.seenAt
          ? store.save(l, { seenAt: new Date().toISOString() }, { bump: false })
          : l,
        req.user,
      );
    });
    api("PATCH", "/letters/:id", (req) => {
      const l = d.own(req.params.id, req.user, "letter"),
        patch = {};
      if (req.body.hidden !== undefined)
        patch.hidden = choice(req.body.hidden, [true, false], "숨김");
      if (req.body.blocks !== undefined) {
        if (l.status !== "ready")
          fail(409, "LETTER_NOT_READY", "완성된 편지만 수정할 수 있어요.");
        if (
          !Array.isArray(req.body.blocks) ||
          req.body.blocks.length !== l.blocks.length
        )
          fail(422, "INVALID_BLOCK", "편지의 문단을 확인해주세요.");
        ids(
          req.body.blocks.map((b) => b.id),
          "편지 문단",
        );
        patch.blocks = req.body.blocks.map((b) => {
          const old = l.blocks.find((x) => x.id === b.id);
          if (!old) fail(422, "INVALID_BLOCK", "기존 문단만 수정할 수 있어요.");
          return old.evidenceIds.some(
            (key) => d.evidence(key, req.user).sourceStatus === "unavailable",
          )
            ? old
            : { ...old, text: string(b.text, "편지", 5000, 1) };
        });
      }
      if (req.body.selectedBlockIds !== undefined) {
        patch.selectedBlockIds = ids(req.body.selectedBlockIds, "선택 문단");
        for (const key of patch.selectedBlockIds)
          if (!l.blocks.some((b) => b.id === key))
            fail(422, "INVALID_BLOCK", "편지의 문단을 선택해주세요.");
      }
      return letterView(d.sourceSave(l, patch, req.user), req.user);
    });
    api("POST", "/site-drafts/:id/compose", (req, reply) => {
      reply.code(202);
      return compose(req.user, req.params.id, req.body);
    });
    api("POST", "/site-drafts/:id/assistant-messages", (req, reply) => {
      reply.code(202);
      return compose(req.user, req.params.id, req.body, true);
    });
  }
  return {
    install,
    cleanupUploads,
    preferences,
    resting,
    recordPrompt,
    notify,
    letter,
    completed,
    compose,
    sourcePayload,
    tick,
    run,
    schedule,
    nextWake() {
      const work =
        store
          .list("job")
          .some((j) => ["queued", "running"].includes(j.status)) ||
        store
          .list("prompt")
          .some((p) => ["scheduled", "snoozed"].includes(p.status)) ||
        store.list("notification").some((n) => n.status === "queued") ||
        store.list("preferences").some((p) => p.weeklyEnabled);
      return work ? Date.now() + 60000 : null;
    },
  };
}
