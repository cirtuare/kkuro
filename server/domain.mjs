import { randomBytes } from "node:crypto";
import { id, now } from "./store.mjs";
import {
  fail,
  string,
  ids,
  choice,
  date,
  integer,
  uuid,
  url,
} from "./validation.mjs";

export function domain(store) {
  const { db } = store;
  const find = (key, kind) => {
    const d = store.get(key);
    if (!d || d.deletedAt || (kind && d.kind !== kind))
      fail(404, "NOT_FOUND", "자료를 찾을 수 없어요.");
    return d;
  };
  const own = (key, user, kind) => {
    const d = find(key, kind);
    if (d.ownerId !== user.id) fail(404, "NOT_FOUND", "자료를 찾을 수 없어요.");
    return d;
  };
  const activeUser = (key) =>
    !!db.prepare("SELECT id FROM users WHERE id=?").get(key) &&
    !store.get(`closed:${key}`);
  const blocked = (a, b) =>
    !!(
      store.get(`block:${a}:${b}`)?.active ||
      store.get(`block:${b}:${a}`)?.active
    );
  const member = (source, user) => {
    if (
      !source ||
      !user ||
      source.deletedAt ||
      !activeUser(source.ownerId) ||
      blocked(source.ownerId, user.id)
    )
      return false;
    if (source.ownerId === user.id) return true;
    if (source.kind === "record")
      return store.get(`collab:${source.id}:${user.id}`)?.status === "accepted";
    if (source.kind === "artifact")
      return (source.sourceRecordIds ?? []).some((key) => {
        const record = store.get(key);
        return (
          record?.kind === "record" &&
          readable(record, user) &&
          member(record, user)
        );
      });
    return false;
  };
  const readable = (source, user) =>
    !!source &&
    !!user &&
    !source.deletedAt &&
    activeUser(source.ownerId) &&
    !blocked(source.ownerId, user.id) &&
    (source.ownerId === user.id ||
      (source.visibility === "participants" && member(source, user)));
  // Random public @id; created lazily so users from before this feature get one on first read.
  function handleOf(key) {
    const find = () =>
      db.prepare("SELECT handle FROM handles WHERE userId=?").get(key)?.handle;
    for (;;) {
      const existing = find();
      if (existing) return existing;
      const handle = Array.from(
        randomBytes(8),
        (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36],
      ).join("");
      try {
        db.prepare("INSERT INTO handles VALUES(?,?)").run(key, handle);
      } catch {
        // handle collision or concurrent insert: loop re-reads and retries
      }
    }
  }
  function publicProfile(key) {
    const u = db
      .prepare("SELECT id,nickname,bio,createdAt FROM users WHERE id=?")
      .get(key);
    if (!u) return null;
    const p = store.get(`profile:${key}`);
    return {
      ...u,
      handle: handleOf(key),
      profileUploadId: p?.profileUploadId ?? null,
      profileImageUrl: p?.profileUploadId
        ? `/api/assets/${p.profileUploadId}`
        : null,
    };
  }
  const read = (key, user, kind) => {
    const d = find(key, kind);
    if (!readable(d, user)) fail(404, "NOT_FOUND", "자료를 찾을 수 없어요.");
    return d;
  };
  function evidenceFor(source, user) {
    return store.insert("evidence", user, {
      sourceId: source.id,
      sourceType: source.kind,
      sourceVersion: source.version,
    });
  }
  function withEvidence(source, user) {
    const e = evidenceFor(source, user);
    return store.save(source, { evidenceId: e.id }, { bump: false });
  }
  function viewerEvidence(source, user) {
    if (!user || source.ownerId === user.id) return source.evidenceId;
    const key = `e:${source.id}:${user.id}:${source.version}`;
    return (
      store.get(key) ??
      store.insert(
        "evidence",
        user,
        {
          sourceId: source.id,
          sourceType: source.kind,
          sourceVersion: source.version,
        },
        key,
      )
    ).id;
  }
  function sourceSave(source, patch, user) {
    return withEvidence(store.save(source, patch), user);
  }
  function evidence(key, user, seen = new Set()) {
    const e = own(key, user, "evidence");
    const source = store.get(e.sourceId);
    if (seen.has(key)) fail(422, "INVALID_EVIDENCE", "연결 자료가 순환해요.");
    seen.add(key);
    let sourceStatus = !readable(source, user)
      ? "unavailable"
      : source.version !== e.sourceVersion
        ? "review_required"
        : "current";
    if (sourceStatus !== "unavailable") {
      for (const nestedKey of [
        ...(source.sourceEvidenceId ? [source.sourceEvidenceId] : []),
        ...dependencies(source),
      ]) {
        const nested = evidence(nestedKey, user, new Set(seen));
        if (nested.sourceStatus === "unavailable") {
          sourceStatus = "unavailable";
          break;
        }
        if (nested.sourceStatus === "review_required")
          sourceStatus = "review_required";
      }
    }
    return {
      evidence: { ...e, sourceStatus },
      source: sourceStatus === "unavailable" ? null : source,
      sourceStatus,
      currentVersion: source?.version ?? null,
    };
  }
  function dependencies(source) {
    return source.kind === "letter"
      ? [...new Set((source.blocks ?? []).flatMap((b) => b.evidenceIds))]
      : source.kind === "contribution"
        ? (source.evidenceIds ?? [])
        : [];
  }
  function checkedEvidence(keys, user) {
    return ids(keys, "선택 자료").map((key) => {
      const result = evidence(key, user);
      if (result.sourceStatus === "unavailable")
        fail(422, "EVIDENCE_UNAVAILABLE", "사용할 수 없는 자료가 있어요.");
      return key;
    });
  }
  function tags(keys, user, existing, max = 10) {
    return ids(keys, "태그", max).map((key) => {
      const t =
        db
          .prepare("SELECT * FROM tags WHERE id=? AND ownerId=?")
          .get(key, user.id) ??
        ([...store.list("record"), ...store.list("artifact")].some(
          (s) => readable(s, user) && s.tagIds?.includes(key),
        )
          ? db.prepare("SELECT * FROM tags WHERE id=?").get(key)
          : null);
      if (!t) fail(422, "INVALID_TAG", "내가 만든 태그를 선택해주세요.");
      // 종료된 프로젝트는 새로 붙일 수 없다 (이미 붙은 기록은 그대로)
      if (t.endedAt && !existing?.tagIds?.includes(key))
        fail(409, "PROJECT_ENDED", "이미 끝난 프로젝트예요.");
      return key;
    });
  }
  function readyUploads(keys, user, purpose) {
    return ids(keys, "파일", 10).map((key) => {
      const u = own(key, user, "upload");
      if (
        u.status !== "ready" ||
        (purpose === "record" && !u.mimeType.startsWith("image/"))
      )
        fail(422, "UPLOAD_NOT_READY", "업로드가 끝난 사진을 선택해주세요.");
      return key;
    });
  }
  function sourceInput(body, user, kind, existing) {
    const patch = {};
    const create = !existing;
    if (create || body.caption !== undefined)
      patch.caption = string(body.caption ?? "", "이야기", 5000);
    if (create || body.tagIds !== undefined)
      patch.tagIds = tags(
        body.tagIds ?? [],
        user,
        existing,
        kind === "record" ? 1 : 10,
      );
    if (create || body.activityDate !== undefined)
      patch.activityDate = date(body.activityDate);
    if (kind === "record") {
      // 직접 입력 가능한 칩. 예전 클라이언트의 mood 한 개도 moods로 받아준다.
      const chips = (v, name, min, max) => {
        if (!Array.isArray(v))
          fail(422, "INVALID_INPUT", `${name}을(를) 확인해주세요.`);
        const out = [...new Set(v.map((s) => string(s, name, 12, 1)))];
        if (out.length < min || out.length > max)
          fail(
            422,
            "INVALID_INPUT",
            `${name}은(는) ${min}~${max}개로 골라주세요.`,
          );
        return out;
      };
      const moods =
        body.moods ??
        (typeof body.mood === "string" && body.mood ? [body.mood] : undefined);
      if (create || moods !== undefined) {
        patch.moods = chips(moods ?? [], "기분", 1, 5);
        patch.mood = patch.moods[0];
      }
      if (create || body.skills !== undefined)
        patch.skills = chips(body.skills ?? [], "역량", 0, 5);
    }
    // 기록의 공개 범위는 서버가 친구 태그로 정한다 (클라이언트 값은 무시)
    if (kind === "record" ? create : create || body.visibility !== undefined)
      patch.visibility = choice(
        kind === "record" ? "private" : (body.visibility ?? "private"),
        ["private", "participants"],
        "공개 범위",
      );
    if (create || body.uploadIds !== undefined)
      patch.uploadIds = readyUploads(body.uploadIds ?? [], user, kind);
    if (
      kind === "record" &&
      (patch.uploadIds ?? existing?.uploadIds).length === 0
    )
      fail(422, "PHOTO_REQUIRED", "사진을 한 장 이상 올려주세요.");
    if (kind === "artifact") {
      if (body.uploadId !== undefined)
        patch.uploadIds = readyUploads([body.uploadId], user, kind);
      if (create || body.sourceRecordIds !== undefined)
        patch.sourceRecordIds = ids(
          body.sourceRecordIds ?? [],
          "관련 기록",
        ).map((key) => {
          const record = read(key, user, "record");
          if (!member(record, user))
            fail(403, "NOT_PARTICIPANT", "참여한 기록을 선택해주세요.");
          return key;
        });
      if (create || body.title !== undefined)
        patch.title = string(body.title, "제목", 200, 1);
      if (create || body.url !== undefined)
        patch.url = body.url ? url(body.url) : "";
      if (
        !(patch.url ?? existing?.url) &&
        !(patch.uploadIds ?? existing?.uploadIds)?.length
      )
        fail(422, "SOURCE_REQUIRED", "링크 또는 파일을 추가해주세요.");
    }
    return patch;
  }
  function sourceView(d, user) {
    const author = publicProfile(d.ownerId);
    return {
      ...d,
      ...(d.kind === "letter"
        ? {
            blocks: d.blocks,
            text: d.blocks.map((b) => b.text).join("\n"),
            title: "성장 편지",
            evidenceIds: dependencies(d),
          }
        : {}),
      ...(d.kind === "contribution"
        ? { text: `${d.role}\n${d.reason}`, title: "내가 맡은 역할" }
        : {}),
      ...(user && readable(d, user)
        ? { evidenceId: viewerEvidence(d, user) }
        : {}),
      ...(d.kind === "record"
        ? { moods: d.moods ?? (d.mood ? [d.mood] : []) }
        : {}),
      ...(d.kind === "record" ? { reflectionDone: !!d.reflectionDone } : {}),
      authorId: d.ownerId,
      author,
      tags: (d.tagIds ?? [])
        .map((key) =>
          db.prepare("SELECT id,name FROM tags WHERE id=?").get(key),
        )
        .filter(Boolean),
      assets: (d.uploadIds ?? []).map((key) => {
        const u = store.get(key);
        return {
          id: key,
          url: `/api/assets/${key}`,
          mimeType: u?.mimeType,
          filename: u?.filename,
        };
      }),
    };
  }
  // 감정 칩 (교수 면담 U26/U28): 기록에 붙이고, 직접 회고의 첫 질문을 감정에서 만든다
  const MOODS = {
    뿌듯해요: "뿌듯했구나! 어떤 점이 제일 뿌듯했어?",
    재밌어요: "재밌었구나! 어떤 순간이 제일 재밌었어?",
    힘들어요: "힘들었구나. 어떤 점이 제일 힘들었어?",
    막막해요: "막막했구나. 어디서 막혔는지 짧게 말해줄래?",
    아쉬워요: "아쉬웠구나. 어떤 점이 아쉬웠어?",
  };
  const questionTexts = [
    "그날 어떤 활동을 했어? 가장 기억에 남는 순간부터 들려줘.",
    "그 과정에서 네가 맡은 일은 뭐였어?",
    "다시 해본다면 어떤 점을 바꾸고 싶어?",
  ];
  // 프로젝트(태그)별 꾸로 채팅은 `kkuro-<userId>:<tagId>`, 태그 없는 기록·자유 대화는 `kkuro-<userId>`
  const chatId = (user, tagId) =>
    tagId ? `kkuro-${user.id}:${tagId}` : `kkuro-${user.id}`;
  function message(user, body) {
    const { sequence } = db
      .prepare(
        "SELECT COALESCE(MAX(json_extract(body,'$.sequence')),0)+1 AS sequence FROM documents WHERE kind='message' AND json_extract(body,'$.conversationId')=?",
      )
      .get(body.conversationId);
    return store.insert("message", user, {
      ...body,
      senderId: body.sender === "kkuro" ? null : user.id,
      sequence,
    });
  }
  function question(session, user) {
    if (session.status !== "active") return null;
    return (
      store
        .list("message")
        .find(
          (m) =>
            m.sessionId === session.id &&
            m.questionIndex === session.questionIndex &&
            m.kindOfMessage === "question",
        ) ??
      message(user, {
        conversationId: chatId(user, session.tagId),
        sessionId: session.id,
        kindOfMessage: "question",
        questionIndex: session.questionIndex,
        text: (session.questions ?? questionTexts)[session.questionIndex],
        sender: "kkuro",
      })
    );
  }
  const altQuestionTexts = [
    "이 활동에서 가장 뿌듯했던 순간은 언제였어?",
    "함께한 사람에게서 배운 점이 있다면 뭐야?",
    "활동하면서 가장 어려웠던 점은 뭐였어?",
    "이 활동으로 새롭게 알게 된 건 뭐야?",
    "다음에는 어떤 걸 시도해보고 싶어?",
  ];
  // 현재 질문만 다른 질문으로 교체 (이미 답한 질문은 건드리지 않음)
  function swapQuestion(session, user, text) {
    const q = question(session, user);
    const questions = [...(session.questions ?? questionTexts)];
    questions[session.questionIndex] = text;
    store.save(q, { text }, { bump: false });
    return {
      session: store.save(session, { questions }, { bump: false }),
      question: { ...q, text },
    };
  }
  function startReflection(user, body, generated) {
    return store.transaction(() => {
      const prompt = body.promptId ? own(body.promptId, user, "prompt") : null;
      if (prompt?.sessionId) {
        const session = own(prompt.sessionId, user, "reflection_session");
        return {
          session,
          conversationId: chatId(user, session.tagId),
          question: question(session, user),
        };
      }
      if (prompt?.recordId) body = { ...body, recordId: prompt.recordId };
      const record = body.recordId ? read(body.recordId, user, "record") : null;
      if (generated && record?.version !== generated.sourceVersion)
        fail(
          409,
          "RECORD_CHANGED",
          "질문을 만드는 동안 기록이 바뀌었어요. 새 기록을 확인한 뒤 다시 시작해주세요.",
        );
      // 기록 하나에 직접 회고 세션은 하나: 이미 있으면 이어서 한다 (빠져나왔다가 '이 기록 돌아보기'로 다시 들어오는 경우)
      const prior =
        !generated &&
        record &&
        store
          .list("reflection_session")
          .find((s) => s.ownerId === user.id && s.recordId === record.id);
      if (prior) {
        const session = store.save(
          prior,
          { status: prior.questionIndex < 3 ? "active" : "completed" },
          { bump: false },
        );
        return {
          session,
          conversationId: chatId(user, session.tagId),
          question: question(session, user),
        };
      }
      const first = MOODS[record?.moods?.[0] ?? record?.mood];
      const session = store.insert("reflection_session", user, {
        recordId: record?.id ?? null,
        sourceEvidenceId: record ? viewerEvidence(record, user) : null,
        tagId: body.tagId
          ? tags([body.tagId], user)[0]
          : (record?.tagIds?.[0] ?? null),
        promptId: body.promptId ?? null,
        status: "active",
        questionIndex: 0,
        questionSource: generated ? "ai" : "manual",
        ...(generated
          ? { questions: generated.questions, aiModel: generated.model }
          : first
            ? { questions: [first, ...questionTexts.slice(1)] }
            : {}),
      });
      if (prompt)
        store.save(
          prompt,
          { status: "answered", sessionId: session.id },
          { bump: false },
        );
      return {
        session,
        conversationId: chatId(user, session.tagId),
        question: question(session, user),
      };
    });
  }
  const CLOSING =
    "세 가지 질문에 모두 답해줘서 고마워. 이 기록에서 네가 한 일과 느낀 점이 잘 남았어. 다음에도 기억에 남는 순간이 생기면 기록으로 남겨줘!";
  // 3번째 질문까지 끝나면 그 기록에 꾸로가 마무리 댓글을 달고 '이 기록 돌아보기'를 닫는다 (기록당 한 번)
  function finishReflection(session, user) {
    const record = session.recordId && store.get(session.recordId);
    if (!record || record.reflectionDone) return;
    store.save(record, { reflectionDone: true }, { bump: false });
    store.insert("comment", user, {
      recordId: record.id,
      system: true,
      text: CLOSING,
    });
  }
  function answer(user, key, body) {
    const text = string(body.text, "회고", 5000, 1);
    const clientMessageId = uuid(body.clientMessageId);
    const questionId = string(body.questionId, "질문", 100, 1);
    return store.transaction(() => {
      const session = own(key, user, "reflection_session");
      const payload = JSON.stringify({ questionId, text });
      const previous = db
        .prepare("SELECT * FROM message_keys WHERE scope=? AND key=?")
        .get(session.id, clientMessageId);
      if (previous) {
        if (previous.payload !== payload)
          fail(409, "MESSAGE_KEY_REUSED", "이미 보낸 답변과 내용이 달라요.");
        return JSON.parse(previous.response);
      }
      const q = question(session, user);
      if (session.status !== "active" || q?.id !== questionId)
        fail(
          409,
          "QUESTION_CHANGED",
          "질문이 바뀌었어요. 대화를 다시 확인해주세요.",
        );
      const a = withEvidence(
        store.insert("reflection_answer", user, {
          sessionId: key,
          questionId,
          text,
          // 기록이 그 사이 고쳐졌을 수 있으니 답하는 시점의 기록을 근거로 삼는다
          sourceEvidenceId:
            (session.recordId &&
              store.get(session.recordId) &&
              viewerEvidence(store.get(session.recordId), user)) ||
            session.sourceEvidenceId,
        }),
        user,
      );
      message(user, {
        conversationId: chatId(user, session.tagId),
        sessionId: key,
        kindOfMessage: "answer",
        answerId: a.id,
        text,
        sender: "user",
      });
      const next = store.save(
        session,
        {
          questionIndex: session.questionIndex + 1,
          status: session.questionIndex >= 2 ? "completed" : "active",
        },
        { bump: false },
      );
      if (next.questionIndex >= 3) finishReflection(next, user);
      const response = {
        answer: a,
        nextQuestion: question(next, user),
        sessionStatus: next.status,
      };
      db.prepare(
        "INSERT INTO message_keys(scope,key,payload,response) VALUES(?,?,?,?)",
      ).run(session.id, clientMessageId, payload, JSON.stringify(response));
      return response;
    });
  }
  function preview(sections, user) {
    const statuses = {};
    const versions = {};
    const excludedItems = [];
    const rendered = [];
    for (const section of sections) {
      let valid = true;
      const sources = [];
      for (const key of section.evidenceIds ?? []) {
        const result = evidence(key, user);
        statuses[key] = result.sourceStatus;
        versions[key] = result.currentVersion;
        if (result.sourceStatus !== "current") {
          excludedItems.push({ id: key, reason: result.sourceStatus });
          if (result.sourceStatus === "unavailable") valid = false;
        }
        if (
          result.source &&
          result.sourceStatus !== "unavailable" &&
          (!section.displayEvidenceIds ||
            section.displayEvidenceIds.includes(key))
        ) {
          sources.push(sourceView(result.source, user));
        }
      }
      if (valid) rendered.push({ ...section, sources });
    }
    return {
      renderedSections: rendered,
      evidenceStatus: statuses,
      evidenceVersions: versions,
      excludedItems,
    };
  }
  return {
    find,
    own,
    read,
    readable,
    member,
    activeUser,
    blocked,
    publicProfile,
    handleOf,
    viewerEvidence,
    checkedEvidence,
    message,
    evidence,
    withEvidence,
    sourceSave,
    sourceInput,
    sourceView,
    startReflection,
    finishReflection,
    chatId,
    swapQuestion,
    altQuestionTexts,
    answer,
    question,
    preview,
  };
}
