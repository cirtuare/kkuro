import { now } from "./store.mjs";
import { withAiBudget } from "./ai-budget.mjs";
import { fail, string, ids, choice, page, uuid } from "./validation.mjs";

export function community(store, d, ai) {
  const { db } = store;
  const put = (kind, key, user, body) => {
    const old = store.get(key);
    return old
      ? store.save(old, { ...body, deletedAt: null }, { bump: false })
      : store.insert(kind, user, body, key);
  };
  const userExists = (key, user) => {
    if (key === user.id || !d.activeUser(key) || d.blocked(key, user.id))
      fail(404, "USER_UNAVAILABLE", "이 사용자와 연결할 수 없어요.");
    return d.publicProfile(key);
  };
  function conversation(key, user) {
    if (key === `kkuro-${user.id}`)
      return { id: key, kind: "kkuro", title: "꾸로", memberIds: [user.id] };
    // 프로젝트별 꾸로 채팅: kkuro-<userId>:<tagId>
    if (key.startsWith(`kkuro-${user.id}:`)) {
      const projectId = key.slice(`kkuro-${user.id}:`.length);
      const tag = db
        .prepare("SELECT name FROM tags WHERE id=? AND ownerId=?")
        .get(projectId, user.id);
      if (!tag) fail(404, "NOT_FOUND", "대화를 찾을 수 없어요.");
      return {
        id: key,
        kind: "kkuro",
        projectId,
        title: `꾸로 · ${tag.name}`,
        memberIds: [user.id],
      };
    }
    const c = d.find(key, "conversation");
    if (!c.memberIds.includes(user.id))
      fail(404, "NOT_FOUND", "대화를 찾을 수 없어요.");
    const other = c.memberIds.find((x) => x !== user.id);
    return {
      ...c,
      kind: "human",
      recipient: d.publicProfile(other),
      title: d.publicProfile(other)?.nickname ?? "탈퇴한 사용자",
      recipientReadSequence: store.get(`read:${key}:${other}`)?.sequence ?? 0,
      blocked: d.blocked(user.id, other) || !d.activeUser(other),
    };
  }
  function start(user, recipient) {
    userExists(recipient, user);
    const pair = [user.id, recipient].sort();
    const key = `dm-${pair.join("-")}`;
    return (
      store.get(key) ??
      store.insert(
        "conversation",
        user,
        { memberIds: pair, kindOfConversation: "human" },
        key,
      )
    );
  }
  function messageView(m, user) {
    if (m.cancelled)
      return {
        ...m,
        text: "취소한 메시지예요.",
        recordId: null,
        answerId: null,
        senderProfile: d.publicProfile(m.senderId),
      };
    const source = m.recordId ? store.get(m.recordId) : null;
    const prompt = m.promptId ? store.get(m.promptId) : null;
    return {
      ...m,
      senderProfile: m.senderId ? d.publicProfile(m.senderId) : null,
      record: d.readable(source, user)
        ? {
            id: source.id,
            caption: source.caption,
            activityDate: source.activityDate,
          }
        : null,
      recordUnavailable: !!m.recordId && !d.readable(source, user),
      ...(prompt
        ? { promptStatus: prompt.status, resumeAt: prompt.scheduledAt }
        : {}),
      ...(m.letterId
        ? {
            letterStatus: store.get(m.letterId)?.status,
            letterHidden: store.get(m.letterId)?.hidden,
          }
        : {}),
    };
  }
  function messages(key, user) {
    conversation(key, user);
    return store
      .list("message")
      .filter((m) => m.conversationId === key)
      .map((m) => messageView(m, user));
  }
  function send(user, key, body, jobs, recordId = null) {
    const c = conversation(key, user);
    const text = string(body.text, "메시지", 5000, 1);
    const clientId = uuid(body.clientMessageId);
    if (c.blocked)
      fail(
        403,
        "CONTACT_BLOCKED",
        "차단되었거나 탈퇴한 사용자에게 보낼 수 없어요.",
      );
    let fresh = false;
    const out = store.transaction(() => {
      const scope = `${key}:${user.id}`;
      const payload = JSON.stringify({ text, recordId });
      const old = db
        .prepare("SELECT * FROM message_keys WHERE scope=? AND key=?")
        .get(scope, clientId);
      if (old) {
        if (old.payload !== payload)
          fail(409, "MESSAGE_KEY_REUSED", "같은 전송 번호의 내용이 달라요.");
        return {
          message: messageView(
            d.find(JSON.parse(old.response).messageId, "message"),
            user,
          ),
        };
      }
      const m = d.message(user, {
        conversationId: key,
        sender: "user",
        kindOfMessage: recordId ? "record" : "text",
        text,
        recordId,
        clientMessageId: clientId,
      });
      fresh = true;
      if (c.kind === "human") {
        const recipient = c.memberIds.find((x) => x !== user.id);
        jobs.notify({
          eventId: m.id,
          recipientUserId: recipient,
          actorId: user.id,
          kind: "message",
          targetType: "conversation",
          targetId: key,
        });
      }
      db.prepare("INSERT INTO message_keys VALUES(?,?,?,?)").run(
        scope,
        clientId,
        payload,
        JSON.stringify({ messageId: m.id }),
      );
      return { message: messageView(m, user) };
    });
    return fresh && c.kind === "kkuro" ? { ...out, fresh } : out;
  }
  const FALLBACK =
    "들려줘서 고마워. 아래에서 기록을 골라 같이 돌아보자. 네가 한 일과 그때의 선택을 하나씩 남길 수 있어.";
  async function kkuroReply(user, key, cause) {
    let text = FALLBACK;
    if (ai?.enabled)
      try {
        const history = messages(key, user)
          .filter((m) => !m.cancelled && m.text)
          .slice(-10)
          .map((m) => ({
            role: m.sender === "kkuro" ? "kkuro" : "user",
            text: m.text.slice(0, 1000),
          }));
        text = await withAiBudget(store, user, () => ai.chat(history), {
          scope: "chat:",
          limit: 30,
        });
      } catch {
        // ponytail: any AI failure (budget, timeout, bad output) falls back to the fixed reply
      }
    store.transaction(() =>
      d.message(user, {
        conversationId: key,
        sender: "kkuro",
        kindOfMessage: "text",
        text,
        causeMessageId: cause.id,
      }),
    );
  }
  function reactions(recordId, user) {
    const rows = store
      .list("reaction")
      .filter((r) => r.recordId === recordId && !d.blocked(r.ownerId, user.id));
    const counts = {};
    for (const r of rows) counts[r.emoji] = (counts[r.emoji] ?? 0) + 1;
    return {
      recordId,
      myReaction: rows.find((r) => r.ownerId === user.id)?.emoji ?? null,
      reactions: counts,
    };
  }
  function detail(source, user) {
    const related =
      source.kind === "record" ? [source.id] : (source.sourceRecordIds ?? []);
    const candidates = [
      ...store
        .list("collaboration")
        .filter((c) => related.includes(c.recordId) && c.status === "accepted")
        .map((c) => c.ownerId),
      ...related.map((key) => store.get(key)?.ownerId),
    ];
    const accepted = [...new Set(candidates)]
      .filter(
        (key) =>
          key &&
          key !== source.ownerId &&
          d.activeUser(key) &&
          !d.blocked(key, user.id) &&
          d.member(source, { id: key }),
      )
      .map(d.publicProfile);
    const collaboration =
      source.kind === "record"
        ? store.get(`collab:${source.id}:${user.id}`)
        : null;
    return {
      contribution: store.get(`contribution:${source.id}:${user.id}`),
      participants: accepted,
      collaboration,
      capabilities: {
        canEdit: source.ownerId === user.id,
        canDelete: source.ownerId === user.id,
        canLeave: collaboration?.status === "accepted",
        canContribute: d.member(source, user),
      },
      ...(source.kind === "record" ? reactions(source.id, user) : {}),
    };
  }
  function cancel(m, user) {
    if (m.sender === "kkuro" || (m.senderId ?? m.ownerId) !== user.id)
      fail(403, "FORBIDDEN", "내가 보낸 메시지만 취소할 수 있어요.");
    conversation(m.conversationId, user);
    if (m.answerId) {
      const a = d.own(m.answerId, user, "reflection_answer");
      store.save(a, { deletedAt: now() });
    }
    store.save(
      m,
      { text: "", cancelled: true, answerId: null },
      { bump: false },
    );
  }
  function install(api, jobs, sourceList) {
    api("GET", "/users", (req) => {
      // Exact @id, or name (nickname) contains q. Privacy trade-off: anyone signed in can
      // find others by a 2+ char name fragment, so names are semi-public; capped at 20 hits,
      // no 1-char browsing, and a leading "@" means "@id only". Blocked/inactive users never show.
      const raw = string(req.query.q, "아이디", 100, 1);
      const q = raw.toLocaleLowerCase().replace(/^@/, "");
      const byName = !raw.startsWith("@") && [...q].length >= 2;
      const rows = db
        .prepare(
          `SELECT u.id,u.nickname,u.createdAt,h.handle=? AS exact FROM users u LEFT JOIN handles h ON h.userId=u.id
           WHERE h.handle=? ${byName ? "OR instr(lower(u.nickname),lower(?))>0" : ""} LIMIT 60`,
        )
        .all(q, q, ...(byName ? [q] : []));
      // ponytail: LIMIT 60 before the block/self filter; a name shared by >60 users may hide some. Add FTS/paging if that happens.
      const found = rows
        .filter(
          (u) =>
            u.id !== req.user.id &&
            d.activeUser(u.id) &&
            !d.blocked(u.id, req.user.id),
        )
        .map((u) => {
          const p = d.publicProfile(u.id);
          const name = u.nickname.toLowerCase();
          return {
            id: u.id,
            nickname: u.nickname,
            handle: p.handle,
            createdAt: u.createdAt,
            profileImageUrl: p.profileImageUrl,
            // sort key: @id match, then name prefix, then name contains
            rank: (u.exact ? "0" : name.startsWith(q) ? "1" : "2") + name,
          };
        })
        .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
        .slice(0, 20);
      const result = page(found, req.query, "rank", "asc");
      return {
        ...result,
        items: result.items.map(({ rank, ...u }) => u),
      };
    });
    // 초대 한 건: 이미 대기·수락 중이면 그대로 돌려준다
    function invite(source, key, user, notified) {
      const previous = store.get(`collab:${source.id}:${key}`);
      if (previous && ["pending", "accepted"].includes(previous.status))
        return previous;
      const c = put(
        "collaboration",
        `collab:${source.id}:${key}`,
        { id: key },
        {
          recordId: source.id,
          userId: key,
          inviterId: user.id,
          status: "pending",
          requestedAt: now(),
          acceptedAt: null,
          leftAt: null,
        },
      );
      if (!notified?.has(key)) {
        notified?.add(key);
        jobs.notify({
          eventId: `${c.id}:${c.updatedAt}`,
          actorId: user.id,
          recipientUserId: key,
          kind: "collaboration",
          targetType: "record",
          targetId: source.id,
        });
      }
      return c;
    }
    api("POST", "/records/:id/collaborations", (req, reply) =>
      store.transaction(() => {
        const source = d.own(req.params.id, req.user, "record");
        const targets = ids(req.body.userIds, "함께한 사람", 20);
        if (!targets.length)
          fail(422, "INVALID_INPUT", "함께한 사람을 선택해주세요.");
        for (const key of targets) userExists(key, req.user);
        const collaborations = targets.map((key) =>
          invite(source, key, req.user),
        );
        reply.code(201);
        return { collaborations };
      }),
    );
    // 같은 프로젝트 태그가 달린 내 기록 모두에 한 번에 초대 (알림은 사람당 한 번)
    api("POST", "/tags/:id/collaborations", (req, reply) =>
      store.transaction(() => {
        const targets = ids(req.body.userIds, "함께한 사람", 20);
        if (!targets.length)
          fail(422, "INVALID_INPUT", "함께한 사람을 선택해주세요.");
        for (const key of targets) userExists(key, req.user);
        // 태그는 다른 사람 것이어도 괜찮다: 내 기록에 달린 경우만 대상이 된다
        const tag = db
          .prepare("SELECT id,name FROM tags WHERE id=?")
          .get(req.params.id);
        const records = store
          .list("record")
          .filter(
            (r) =>
              r.ownerId === req.user.id &&
              !r.deletedAt &&
              (r.tagIds ?? []).includes(req.params.id),
          );
        if (!tag || !records.length)
          fail(404, "NOT_FOUND", "이 프로젝트 태그가 달린 내 기록이 없어요.");
        inviteAll(records, targets, req.user);
        reply.code(201);
        return { tag, records: records.length };
      }),
    );
    // 여러 기록에 여러 명 초대 (알림은 사람당 한 번)
    function inviteAll(records, keys, user) {
      const notified = new Set();
      for (const r of records)
        for (const key of keys) invite(r, key, user, notified);
    }
    // 프로젝트 친구: 태그별로 미리 정해 두면 그 태그로 남긴 내 기록에 자동으로 초대한다.
    // ponytail: 목록에서 빼도 이미 보낸 초대는 그대로 둔다 (취소가 필요하면 그때 collab를 정리)
    const friendKey = (ownerId, tagId) => `tagfriends:${ownerId}:${tagId}`;
    const reachable = (key, user) =>
      d.activeUser(key) && !d.blocked(key, user.id);
    // 기록에 달린 태그들의 친구 (중복 없이, 지금 연결할 수 없는 사람은 뺀다)
    const tagFriendIds = (user, tagIds) => [
      ...new Set(
        (Array.isArray(tagIds) ? tagIds : [])
          .flatMap((t) => store.get(friendKey(user.id, t))?.userIds ?? [])
          .filter((key) => reachable(key, user)),
      ),
    ];
    function ownTag(req) {
      const tag = db
        .prepare("SELECT id FROM tags WHERE id=? AND ownerId=?")
        .get(req.params.tagId, req.user.id);
      if (!tag) fail(404, "NOT_FOUND", "프로젝트를 찾을 수 없어요.");
      return tag;
    }
    const friendsView = (user, tagId) => ({
      friends: tagFriendIds(user, [tagId]).map((key) => {
        const p = d.publicProfile(key);
        return {
          id: p.id,
          nickname: p.nickname,
          handle: p.handle,
          profileImageUrl: p.profileImageUrl,
        };
      }),
    });
    api("GET", "/me/projects/:tagId/friends", (req) =>
      friendsView(req.user, ownTag(req).id),
    );
    // 저장하면 새로 들어온 친구만 이 태그가 달린 내 기록 모두에 초대한다
    api("PUT", "/me/projects/:tagId/friends", (req) =>
      store.transaction(() => {
        const tag = ownTag(req);
        const userIds = ids(req.body?.userIds, "함께하는 친구", 20);
        for (const key of userIds) userExists(key, req.user);
        const key = friendKey(req.user.id, tag.id);
        const before = store.get(key)?.userIds ?? [];
        put("tag_friends", key, req.user, { tagId: tag.id, userIds });
        inviteAll(
          store
            .list("record")
            .filter(
              (r) =>
                r.ownerId === req.user.id &&
                !r.deletedAt &&
                (r.tagIds ?? []).includes(tag.id),
            ),
          userIds.filter((u) => !before.includes(u)),
          req.user,
        );
        return friendsView(req.user, tag.id);
      }),
    );
    // 내가 초대했거나 나를 초대한 적 있는 사람 (이름 검색 없이 다시 찾기)
    api("GET", "/me/collaborators", (req) => {
      const seen = new Map();
      for (const c of store
        .list("collaboration")
        .sort((a, b) =>
          (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""),
        )) {
        if (store.get(c.recordId)?.deletedAt) continue;
        // 내가 받은 초대는 수락한 적 있을 때만 (거절·대기 중인 초대자는 제외)
        const other =
          c.inviterId === req.user.id
            ? c.userId
            : c.userId === req.user.id &&
                ["accepted", "left"].includes(c.status)
              ? c.inviterId
              : null;
        if (
          !other ||
          other === req.user.id ||
          seen.has(other) ||
          !d.activeUser(other) ||
          d.blocked(other, req.user.id)
        )
          continue;
        const p = d.publicProfile(other);
        seen.set(other, {
          id: other,
          nickname: p.nickname,
          handle: p.handle,
          profileImageUrl: p.profileImageUrl,
        });
      }
      return { items: [...seen.values()].slice(0, 12) };
    });
    api("GET", "/me/collaborations", (req) => {
      if (req.query.status)
        choice(
          req.query.status,
          ["pending", "accepted", "declined", "left"],
          "참여 상태",
        );
      return page(
        store
          .list("collaboration")
          .filter(
            (c) =>
              c.ownerId === req.user.id &&
              (!req.query.status || c.status === req.query.status) &&
              d.activeUser(c.inviterId) &&
              !d.blocked(c.inviterId, req.user.id) &&
              !store.get(c.recordId)?.deletedAt,
          )
          .map((c) => ({
            ...c,
            inviter: d.publicProfile(c.inviterId),
            record: d.readable(store.get(c.recordId), req.user)
              ? d.sourceView(store.get(c.recordId), req.user)
              : null,
          })),
        req.query,
      );
    });
    api("PATCH", "/records/:id/collaborations/me", (req) =>
      store.transaction(() => {
        const c = d.own(
          `collab:${req.params.id}:${req.user.id}`,
          req.user,
          "collaboration",
        );
        const source = d.find(c.recordId, "record");
        const action = choice(
          req.body.action,
          ["accept", "decline", "leave"],
          "참여 처리",
        );
        const status = {
          accept: "accepted",
          decline: "declined",
          leave: "left",
        }[action];
        if (c.status === status) return { collaboration: c };
        if (action !== "leave" && d.blocked(source.ownerId, req.user.id))
          fail(403, "CONTACT_BLOCKED", "차단한 사용자와 연결할 수 없어요.");
        if (!(
          (c.status === "pending" && action !== "leave") ||
          (c.status === "accepted" && action === "leave")
        ))
          fail(409, "COLLABORATION_CHANGED", "참여 요청 상태가 바뀌었어요.");
        const next = store.save(
          c,
          {
            status,
            ...(action === "accept"
              ? { acceptedAt: now() }
              : action === "leave"
                ? { leftAt: now() }
                : {}),
          },
          { bump: false },
        );
        if (action === "accept")
          jobs.recordPrompt({
            eventId: `${c.id}:${next.acceptedAt}`,
            eventType: "collaboration_accepted",
            recordId: c.recordId,
            recipientUserId: req.user.id,
          });
        return { collaboration: next };
      }),
    );
    api("GET", "/tags/:id/items", (req) =>
      sourceList(
        [...store.list("record"), ...store.list("artifact")],
        req.user,
        { ...req.query, tagIds: req.params.id },
      ),
    );
    api("GET", "/records/:id/comments", (req) => {
      d.read(req.params.id, req.user, "record");
      return page(
        store
          .list("comment")
          .filter(
            (c) =>
              c.recordId === req.params.id &&
              !d.blocked(c.ownerId, req.user.id),
          )
          .map((c) =>
            c.system
              ? {
                  ...c,
                  ownerId: "kkuro",
                  author: { id: "kkuro", nickname: "꾸로" },
                }
              : { ...c, author: d.publicProfile(c.ownerId) },
          ),
        req.query,
        "createdAt",
        "asc",
      );
    });
    api("POST", "/records/:id/comments", (req, reply) => {
      d.read(req.params.id, req.user, "record");
      reply.code(201);
      return {
        comment: store.insert("comment", req.user, {
          recordId: req.params.id,
          text: string(req.body.text, "댓글", 2000, 1),
        }),
      };
    });
    api("PATCH", "/comments/:id", (req) => {
      const c = d.own(req.params.id, req.user, "comment");
      if (c.system) fail(403, "FORBIDDEN", "꾸로의 댓글은 고칠 수 없어요.");
      d.read(c.recordId, req.user, "record");
      return {
        comment: store.save(c, {
          text: string(req.body.text, "댓글", 2000, 1),
        }),
      };
    });
    api("DELETE", "/comments/:id", (req, reply) => {
      const c = store.get(req.params.id);
      if (!c || c.kind !== "comment" || c.ownerId !== req.user.id)
        fail(404, "NOT_FOUND", "댓글을 찾을 수 없어요.");
      if (c.system) fail(403, "FORBIDDEN", "꾸로의 댓글은 지울 수 없어요.");
      if (!c.deletedAt) store.save(c, { text: "", deletedAt: now() });
      reply.code(204);
    });
    api("PUT", "/records/:id/reactions/me", (req) => {
      d.read(req.params.id, req.user, "record");
      const emoji = choice(
        req.body.emoji,
        ["👍", "❤️", "👏", "😊", "✨", "💪"],
        "반응",
      );
      put("reaction", `reaction:${req.params.id}:${req.user.id}`, req.user, {
        recordId: req.params.id,
        emoji,
      });
      return reactions(req.params.id, req.user);
    });
    api("DELETE", "/records/:id/reactions/me", (req, reply) => {
      const r = store.get(`reaction:${req.params.id}:${req.user.id}`);
      if (r && !r.deletedAt)
        store.save(r, { deletedAt: now() }, { bump: false });
      reply.code(204);
    });
    api("GET", "/conversations", (req) => {
      // 꾸로 채팅: 전체 하나 + 대화가 있는 프로젝트별 (사라진 프로젝트는 뺀다)
      const prefix = `kkuro-${req.user.id}:`;
      const projects = [
        ...new Set(
          store
            .list("message")
            .map((m) => m.conversationId)
            .filter((c) => c.startsWith(prefix)),
        ),
      ].filter((c) =>
        db
          .prepare("SELECT 1 FROM tags WHERE id=? AND ownerId=?")
          .get(c.slice(prefix.length), req.user.id),
      );
      const list = [
        { id: `kkuro-${req.user.id}`, createdAt: req.user.createdAt },
        ...projects.map((id) => ({ id, createdAt: req.user.createdAt })),
        ...store
          .list("conversation")
          .filter((c) => c.memberIds.includes(req.user.id)),
      ];
      return page(
        list.map((c) => {
          const all = messages(c.id, req.user).sort(
            (a, b) => a.sequence - b.sequence,
          );
          const read = store.get(`read:${c.id}:${req.user.id}`)?.sequence ?? 0;
          return {
            id: c.id,
            createdAt: all.at(-1)?.createdAt ?? c.createdAt,
            conversation: conversation(c.id, req.user),
            lastMessage: all.at(-1) ?? null,
            unreadCount: all.filter(
              (m) =>
                m.sequence > read && m.senderId !== req.user.id && !m.cancelled,
            ).length,
          };
        }),
        req.query,
      );
    });
    api("POST", "/conversations", (req, reply) => {
      const c = store.transaction(() =>
        start(req.user, string(req.body.recipientUserId, "상대", 100, 1)),
      );
      reply.code(201);
      return { conversation: conversation(c.id, req.user) };
    });
    api("GET", "/conversations/:id/messages", (req) => ({
      ...page(messages(req.params.id, req.user), req.query, "sequence"),
      conversation: conversation(req.params.id, req.user),
    }));
    api("POST", "/conversations/:id/messages", async (req, reply) => {
      reply.code(201);
      const { fresh, ...out } = send(req.user, req.params.id, req.body, jobs);
      if (fresh) await kkuroReply(req.user, req.params.id, out.message);
      return out;
    });
    api("PUT", "/conversations/:id/read", (req) => {
      conversation(req.params.id, req.user);
      const m = d.find(
        string(req.body.lastReadMessageId, "메시지", 100, 1),
        "message",
      );
      if (m.conversationId !== req.params.id)
        fail(422, "INVALID_MESSAGE", "이 대화의 메시지를 선택해주세요.");
      const key = `read:${req.params.id}:${req.user.id}`;
      const sequence = Math.max(store.get(key)?.sequence ?? 0, m.sequence);
      put("read_position", key, req.user, {
        sequence,
        lastReadMessageId:
          sequence === m.sequence ? m.id : store.get(key).lastReadMessageId,
      });
      return {
        conversationId: req.params.id,
        lastReadMessageId: store.get(key).lastReadMessageId,
        unreadCount: messages(req.params.id, req.user).filter(
          (x) =>
            x.sequence > sequence && x.senderId !== req.user.id && !x.cancelled,
        ).length,
      };
    });
    api("DELETE", "/messages/:id", (req, reply) => {
      store.transaction(() =>
        cancel(d.find(req.params.id, "message"), req.user),
      );
      reply.code(204);
    });
    api("POST", "/records/:id/replies", (req, reply) =>
      store.transaction(() => {
        const source = d.read(req.params.id, req.user, "record");
        const c = start(req.user, source.ownerId);
        reply.code(201);
        return {
          conversationId: c.id,
          ...send(req.user, c.id, req.body, jobs, source.id),
        };
      }),
    );
    for (const kind of ["record", "artifact"]) {
      const plural = kind === "record" ? "records" : "artifacts";
      api("PUT", `/${plural}/:id/contributions/me`, (req) => {
        const source = d.read(req.params.id, req.user, kind);
        if (!d.member(source, req.user))
          fail(403, "NOT_PARTICIPANT", "참여한 자료에 역할을 남길 수 있어요.");
        const body = {
          sourceId: source.id,
          sourceType: kind,
          role: string(req.body.role, "역할", 1000, 1),
          reason: string(req.body.reason ?? "", "선택 이유", 2000),
          evidenceIds: d.checkedEvidence(req.body.evidenceIds ?? [], req.user),
        };
        const key = `contribution:${source.id}:${req.user.id}`;
        const old = store.get(key);
        if (
          body.evidenceIds.some(
            (e) => d.evidence(e, req.user).source?.kind === "contribution",
          )
        )
          fail(
            422,
            "INVALID_EVIDENCE",
            "역할의 근거로 기록이나 회고를 선택해주세요.",
          );
        body.sourceEvidenceId = d.viewerEvidence(source, req.user);
        const contribution = old
          ? d.sourceSave(old, body, req.user)
          : d.withEvidence(
              store.insert("contribution", req.user, body, key),
              req.user,
            );
        return { contribution };
      });
      api("GET", `/${plural}/:id/visibility`, (req) => {
        const source = d.read(req.params.id, req.user, kind);
        return {
          visibility: source.visibility,
          canEdit: source.ownerId === req.user.id,
        };
      });
      api("PATCH", `/${plural}/:id/visibility`, (req) => {
        const source = d.own(req.params.id, req.user, kind);
        const visibility = choice(
          req.body.visibility,
          ["private", "participants"],
          "공개 범위",
        );
        store.save(source, { visibility }, { bump: false });
        return { [`${kind}Id`]: source.id, visibility };
      });
    }
    api("GET", "/blocks", (req) =>
      page(
        store
          .list("block")
          .filter((b) => b.ownerId === req.user.id && b.active)
          .map((b) => ({ ...b, blockedUser: d.publicProfile(b.userId) })),
        req.query,
      ),
    );
    api("PUT", "/blocks/:userId", (req) => {
      if (req.params.userId === req.user.id || !d.activeUser(req.params.userId))
        fail(422, "INVALID_USER", "차단할 사용자를 확인해주세요.");
      put("block", `block:${req.user.id}:${req.params.userId}`, req.user, {
        userId: req.params.userId,
        active: true,
      });
      return { userId: req.params.userId, blocked: true };
    });
    api("DELETE", "/blocks/:userId", (req, reply) => {
      const block = store.get(`block:${req.user.id}:${req.params.userId}`);
      if (block) store.save(block, { active: false }, { bump: false });
      reply.code(204);
    });
    api("POST", "/reports", (req, reply) => {
      const type = choice(
        req.body.targetType,
        ["record", "comment", "message"],
        "신고 대상",
      );
      const target = d.find(
        string(req.body.targetId, "신고 대상", 100, 1),
        type,
      );
      if (type === "record") d.read(target.id, req.user, type);
      if (type === "comment") d.read(target.recordId, req.user, "record");
      if (target.system)
        fail(403, "FORBIDDEN", "꾸로의 댓글은 신고할 수 없어요.");
      if (type === "message") conversation(target.conversationId, req.user);
      const report = store.insert("report", req.user, {
        targetType: type,
        targetId: target.id,
        targetOwnerId: target.senderId ?? target.ownerId,
        reason: string(req.body.reason, "신고 이유", 2000, 1),
      });
      reply.code(201);
      return { reportId: report.id, createdAt: report.createdAt };
    });
    api("GET", "/me/reports", (req) =>
      page(
        store
          .list("report")
          .filter((r) => r.ownerId === req.user.id)
          .map((r) => ({ ...r, reportId: r.id })),
        req.query,
      ),
    );
    return { tagFriendIds, inviteAll };
  }
  return { install, conversation, messages, detail, put, send };
}
