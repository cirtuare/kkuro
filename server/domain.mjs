import { id, now } from "./db.mjs";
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
  const readable = (d, user) =>
    !!d &&
    !d.deletedAt &&
    (d.ownerId === user.id ||
      (d.visibility === "school" && d.schoolId === user.schoolId));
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
    if (sourceStatus !== "unavailable" && source.sourceEvidenceId) {
      const nested = evidence(source.sourceEvidenceId, user, seen);
      if (
        nested.sourceStatus === "unavailable" ||
        nested.sourceStatus === "review_required"
      )
        sourceStatus = nested.sourceStatus;
    }
    return {
      evidence: { ...e, sourceStatus },
      source: sourceStatus === "unavailable" ? null : source,
      sourceStatus,
      currentVersion: source?.version ?? null,
    };
  }
  function checkedEvidence(keys, user) {
    return ids(keys, "선택 자료").map((key) => {
      const result = evidence(key, user);
      if (result.sourceStatus === "unavailable")
        fail(422, "EVIDENCE_UNAVAILABLE", "사용할 수 없는 자료가 있어요.");
      return key;
    });
  }
  function tags(keys, user) {
    return ids(keys, "태그", 10).map((key) => {
      const t = db
        .prepare("SELECT * FROM tags WHERE id=? AND schoolId=?")
        .get(key, user.schoolId);
      if (!t) fail(422, "INVALID_TAG", "같은 학교의 태그를 선택해주세요.");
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
      patch.tagIds = tags(body.tagIds ?? [], user);
    if (create || body.activityDate !== undefined)
      patch.activityDate = date(body.activityDate);
    if (create || body.visibility !== undefined)
      patch.visibility = choice(
        body.visibility ?? "private",
        ["private", "participants", "school"],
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
  function sourceView(d) {
    const author = db
      .prepare("SELECT id,nickname FROM users WHERE id=?")
      .get(d.ownerId);
    return {
      ...d,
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
  const questionTexts = [
    "그날 어떤 활동을 했어? 가장 기억에 남는 순간부터 들려줘.",
    "그 과정에서 네가 맡은 일은 뭐였어?",
    "다시 해본다면 어떤 점을 바꾸고 싶어?",
  ];
  function message(user, body) {
    const { sequence } = db
      .prepare(
        "SELECT COALESCE(MAX(json_extract(body,'$.sequence')),0)+1 AS sequence FROM documents WHERE kind='message' AND ownerId=?",
      )
      .get(user.id);
    return store.insert("message", user, { ...body, sequence });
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
        conversationId: `kkuro-${user.id}`,
        sessionId: session.id,
        kindOfMessage: "question",
        questionIndex: session.questionIndex,
        text: (session.questions ?? questionTexts)[session.questionIndex],
        sender: "kkuro",
      })
    );
  }
  function startReflection(user, body, generated) {
    return store.transaction(() => {
      const record = body.recordId ? own(body.recordId, user, "record") : null;
      if (generated && record?.version !== generated.sourceVersion)
        fail(
          409,
          "RECORD_CHANGED",
          "질문을 만드는 동안 기록이 바뀌었어요. 새 기록을 확인한 뒤 다시 시작해주세요.",
        );
      const session = store.insert("reflection_session", user, {
        recordId: record?.id ?? null,
        sourceEvidenceId: record?.evidenceId ?? null,
        status: "active",
        questionIndex: 0,
        questionSource: generated ? "ai" : "manual",
        ...(generated
          ? { questions: generated.questions, aiModel: generated.model }
          : {}),
      });
      return {
        session,
        conversationId: `kkuro-${user.id}`,
        question: question(session, user),
      };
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
          sourceEvidenceId: session.sourceEvidenceId,
        }),
        user,
      );
      message(user, {
        conversationId: `kkuro-${user.id}`,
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
  function site(user) {
    const row = db.prepare("SELECT * FROM sites WHERE ownerId=?").get(user.id);
    return row
      ? { ...JSON.parse(row.body), version: row.version }
      : { version: 0, sections: [], appliedDraftId: null };
  }
  function preview(sections, user, publicOnly = false) {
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
          if (publicOnly || result.sourceStatus === "unavailable")
            valid = false;
        }
        if (result.source) sources.push(sourceView(result.source));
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
  function checkDraft(key, user, version) {
    const d = own(key, user, "draft");
    integer(version, "초안 버전", 1);
    if (d.status === "applied" || d.version !== version)
      fail(
        409,
        "DRAFT_CONFLICT",
        "다른 곳에서 초안이 바뀌었어요. 새 내용을 불러와주세요.",
      );
    return d;
  }
  function createDraft(user, body) {
    const saved = site(user);
    if (
      body.baseSiteVersion !== undefined &&
      body.baseSiteVersion !== saved.version
    )
      fail(409, "SITE_CONFLICT", "저장된 사이트가 바뀌었어요.");
    const selected = checkedEvidence(body.evidenceIds ?? [], user);
    return store.insert("draft", user, {
      baseSiteVersion: saved.version,
      status: "editing",
      evidenceIds: selected,
      description: "",
      sections: saved.sections,
    });
  }
  function updateInputs(key, user, body) {
    return store.transaction(() => {
      const d = checkDraft(key, user, body.expectedVersion);
      const p = {};
      for (const f of ["description", "emphasis", "layoutRequest"])
        if (body[f] !== undefined) p[f] = string(body[f], f, 5000);
      if (body.evidenceIds !== undefined)
        p.evidenceIds = checkedEvidence(body.evidenceIds, user);
      return store.save(d, p);
    });
  }
  function updateSection(key, sectionId, user, body) {
    return store.transaction(() => {
      uuid(sectionId);
      const d = checkDraft(key, user, body.expectedVersion);
      choice(body.action, ["upsert", "remove"], "작업");
      const sections = [...d.sections];
      const index = sections.findIndex((s) => s.id === sectionId);
      const previous = sections[index] ?? {
        id: sectionId,
        type: "text",
        text: "",
        evidenceIds: [],
        layout: "stack",
      };
      if (body.action === "remove") {
        if (index >= 0) sections.splice(index, 1);
      } else {
        if (index === -1 && sections.length >= 30)
          fail(422, "SECTION_LIMIT", "섹션은 30개까지 추가할 수 있어요.");
        const next = { ...previous };
        if (body.text !== undefined)
          next.text = string(body.text, "내용", 10000);
        if (body.type !== undefined)
          next.type = choice(
            body.type,
            ["text", "gallery", "project", "links"],
            "섹션",
          );
        if (body.layout !== undefined)
          next.layout = choice(body.layout, ["stack", "split"], "배치");
        if (body.evidenceIds !== undefined)
          next.evidenceIds = checkedEvidence(body.evidenceIds, user);
        if (index >= 0) sections.splice(index, 1);
        const position =
          body.position === undefined
            ? index < 0
              ? sections.length
              : index
            : integer(body.position, "순서", 0, sections.length);
        sections.splice(position, 0, next);
      }
      const next = store.save(d, { sections });
      return { draftVersion: next.version, sections: next.sections };
    });
  }
  function apply(key, user, body) {
    return store.transaction(() => {
      const original = own(key, user, "draft");
      if (original.status === "applied")
        return {
          siteVersion: original.appliedSiteVersion,
          appliedDraftId: key,
        };
      const d = checkDraft(key, user, body.expectedVersion);
      const current = site(user);
      if (current.version !== body.expectedSiteVersion)
        fail(
          409,
          "SITE_CONFLICT",
          "저장된 사이트가 바뀌었어요. 새 초안에서 이어주세요.",
        );
      const checked = preview(d.sections, user);
      const replacements = {};
      for (const [key, status] of Object.entries(checked.evidenceStatus)) {
        if (status === "unavailable")
          fail(
            409,
            "EVIDENCE_UNAVAILABLE",
            "사용할 수 없는 자료를 빼고 저장해주세요.",
          );
        if (status === "review_required") {
          const e = evidence(key, user);
          if (
            body.acknowledgedEvidenceVersions?.[key] !== e.currentVersion ||
            e.source.sourceEvidenceId
          )
            fail(
              409,
              "EVIDENCE_CHANGED",
              "바뀐 원본을 확인한 뒤 저장해주세요.",
            );
          replacements[key] = evidenceFor(e.source, user).id;
        }
      }
      const sections = d.sections.map((s) => ({
        ...s,
        evidenceIds: s.evidenceIds.map((key) => replacements[key] ?? key),
      }));
      const version = current.version + 1;
      db.prepare(
        "INSERT INTO sites(ownerId,version,body) VALUES(?,?,?) ON CONFLICT(ownerId) DO UPDATE SET version=excluded.version,body=excluded.body",
      ).run(
        user.id,
        version,
        JSON.stringify({ sections, appliedDraftId: key }),
      );
      store.save(d, { status: "applied", appliedSiteVersion: version });
      return { siteVersion: version, appliedDraftId: key };
    });
  }
  return {
    find,
    own,
    read,
    readable,
    evidence,
    withEvidence,
    sourceSave,
    sourceInput,
    sourceView,
    startReflection,
    answer,
    question,
    site,
    preview,
    createDraft,
    updateInputs,
    updateSection,
    apply,
  };
}
