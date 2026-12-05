import { fail, choice, string, uuid } from "./validation.mjs";

const MAIN_STEPS = [
  "project",
  "start",
  "photo",
  "mood",
  "save",
  "reflect",
  "answer",
];
const GUIDES = [
  "projects",
  "project-chat",
  "artifact",
  "record-edit",
  "comments-reactions",
  "overall-chat",
  "letters",
  "settings",
  "safety",
];
const rank = (step) => MAIN_STEPS.indexOf(step);

export function onboarding(store, d, { enabled = true } = {}) {
  const keyFor = (user) => `onboarding:${user.id}`;
  // 온보딩 전부터 기록을 써 온 계정은 튜토리얼을 다시 시키지 않는다 (상태가 처음 만들어질 때만 판단)
  const hasRecord = (user) =>
    !!store.db
      .prepare(
        "SELECT 1 FROM documents WHERE ownerId=? AND kind='record' AND deletedAt IS NULL LIMIT 1",
      )
      .get(user.id);
  const hasTag = (user) =>
    !!store.db
      .prepare("SELECT 1 FROM tags WHERE ownerId=? LIMIT 1")
      .get(user.id);
  function ensure(user) {
    const key = keyFor(user);
    if (store.get(key)) return store.get(key);
    const veteran = hasRecord(user);
    return store.insert(
      "onboarding",
      user,
      {
        status: veteran ? "complete" : "active",
        step: veteran ? "complete" : hasTag(user) ? "start" : "project",
        recordId: null,
        sessionId: null,
        uploadId: null,
        attemptId: null,
        answerCount: 0,
        recordGuideIndex: null,
        seenGuides: [],
      },
      key,
    );
  }
  function finishIfReady(state, user) {
    if (state.status !== "active" || !state.recordId || !state.sessionId)
      return state;
    const record = store.get(state.recordId);
    const session = store.get(state.sessionId);
    const closing = store
      .list("comment")
      .some((c) => c.recordId === state.recordId && c.system);
    if (
      record?.ownerId === user.id &&
      record.reflectionDone &&
      session?.ownerId === user.id &&
      session.questionIndex >= 3 &&
      closing
    )
      return store.save(
        state,
        { status: "complete", step: "complete", answerCount: 3 },
        { bump: false },
      );
    return state;
  }
  function view(user) {
    if (!enabled) return { enabled: false, status: "disabled" };
    let state = ensure(user);
    if (
      state.status === "active" &&
      state.step === "save" &&
      state.recordGuideIndex == null
    )
      state = store.save(state, { recordGuideIndex: 0 }, { bump: false });
    state = finishIfReady(state, user);
    return {
      enabled: true,
      status: state.status,
      step: state.step,
      recordId: state.recordId,
      sessionId: state.sessionId,
      uploadId: state.uploadId,
      attemptId: state.attemptId,
      answerCount: state.answerCount,
      recordGuideIndex: state.recordGuideIndex ?? null,
      seenGuides: state.seenGuides ?? [],
    };
  }
  function viewIfStarted(user) {
    if (!enabled) return { enabled: false, status: "disabled" };
    return store.get(keyFor(user)) ? view(user) : undefined;
  }
  function patch(user, body) {
    if (!enabled) return view(user);
    return store.transaction(() => {
      let state = finishIfReady(ensure(user), user);
      const action = choice(
        body.action,
        ["stage", "prepareRecord", "recordGuide", "dismissGuide"],
        "온보딩 작업",
      );
      if (action === "dismissGuide") {
        const guideId = choice(body.guideId, GUIDES, "안내 항목");
        const seenGuides = state.seenGuides ?? [];
        if (!seenGuides.includes(guideId))
          state = store.save(
            state,
            { seenGuides: [...seenGuides, guideId] },
            { bump: false },
          );
        return view(user);
      }
      if (state.status === "complete") return view(user);
      if (action === "prepareRecord") {
        if (state.step !== "save" || !state.uploadId)
          fail(409, "ONBOARDING_STEP", "사진 입력 단계를 먼저 완료해주세요.");
        const attemptId = uuid(body.attemptId);
        if (state.attemptId && state.attemptId !== attemptId)
          fail(409, "ONBOARDING_ATTEMPT", "기록 저장을 다시 확인해주세요.");
        state = store.save(state, { attemptId }, { bump: false });
        return view(user);
      }
      if (action === "recordGuide") {
        if (state.step !== "save" || !Number.isInteger(body.index))
          fail(409, "ONBOARDING_STEP", "기록 안내 단계를 확인해주세요.");
        const current = state.recordGuideIndex ?? 0;
        if (body.index !== current + 1 || body.index > 4)
          fail(409, "ONBOARDING_STEP", "기록 안내 순서를 확인해주세요.");
        state = store.save(
          state,
          { recordGuideIndex: body.index },
          { bump: false },
        );
        return view(user);
      }
      const step = choice(body.step, MAIN_STEPS, "온보딩 단계");
      // 저장 단계에서 새로고침하면 화면에 고른 기분이 사라지므로, 기록 저장 전에는 기분 단계로 한 칸 되돌릴 수 있다
      const backToMood =
        step === "mood" && state.step === "save" && !state.recordId;
      if (
        !backToMood &&
        (rank(step) < rank(state.step) || rank(step) > rank(state.step) + 1)
      )
        fail(409, "ONBOARDING_STEP", "온보딩 단계를 다시 확인해주세요.");
      if (step === "start" && state.step === "project" && !hasTag(user))
        fail(409, "ONBOARDING_PROJECT", "먼저 프로젝트를 하나 만들어주세요.");
      if (step === "reflect" && !state.recordId)
        fail(409, "ONBOARDING_RECORD", "먼저 첫 기록을 저장해주세요.");
      if (step === "answer" && !state.sessionId)
        fail(409, "ONBOARDING_SESSION", "기록 회고를 먼저 시작해주세요.");
      const patch = { step };
      if (step === "mood" && state.step === "photo") {
        const upload = d.own(
          string(body.uploadId, "사진", 100, 1),
          user,
          "upload",
        );
        if (upload.status !== "ready" || upload.purpose !== "record_photo")
          fail(422, "ONBOARDING_PHOTO", "사진 업로드를 완료해주세요.");
        patch.uploadId = upload.id;
      }
      if (step === "save" && !state.uploadId)
        fail(409, "ONBOARDING_PHOTO", "먼저 사진을 선택해주세요.");
      if (step === "save" && state.step === "mood") patch.recordGuideIndex = 0;
      if (backToMood) patch.recordGuideIndex = null;
      state = store.save(state, patch, { bump: false });
      return view(user);
    });
  }
  // 첫 프로젝트(태그)를 만들면 project → start 로 자동 전진
  function projectCreated(user) {
    if (!enabled) return;
    const state = store.get(keyFor(user));
    if (state?.status === "active" && state.step === "project" && hasTag(user))
      store.save(state, { step: "start" }, { bump: false });
  }
  function assertRecordAttempt(user, attemptId) {
    if (!enabled) return;
    const state = store.get(keyFor(user));
    if (state?.status !== "active") return;
    if (
      state.step !== "save" ||
      !state.attemptId ||
      state.attemptId !== attemptId
    )
      fail(403, "ONBOARDING_REQUIRED", "첫 기록 온보딩을 진행해주세요.");
  }
  function recordCreated(user, record, attemptId) {
    if (!enabled) return;
    const state = store.get(keyFor(user));
    if (
      !state ||
      state.status !== "active" ||
      state.step !== "save" ||
      !state.attemptId ||
      state.attemptId !== attemptId ||
      record.kind !== "record" ||
      record.ownerId !== user.id ||
      !record.uploadIds?.includes(state.uploadId)
    )
      return;
    const session = store
      .list("reflection_session")
      .find((s) => s.ownerId === user.id && s.recordId === record.id);
    store.save(
      state,
      {
        step: "reflect",
        recordId: record.id,
        sessionId: session?.id ?? null,
        uploadId: null,
        answerCount: 0,
      },
      { bump: false },
    );
  }
  function recordForAttempt(user, attemptId) {
    if (!enabled || typeof attemptId !== "string" || !attemptId) return null;
    const state = store.get(keyFor(user));
    if (
      state?.ownerId !== user.id ||
      state.status !== "active" ||
      state.attemptId !== attemptId ||
      !state.recordId
    )
      return null;
    const record = store.get(state.recordId);
    return record?.ownerId === user.id && record.kind === "record"
      ? record
      : null;
  }
  function reflectionStarted(user, session) {
    if (!enabled || !session?.recordId) return;
    const state = store.get(keyFor(user));
    if (
      !state ||
      state.status !== "active" ||
      state.recordId !== session.recordId ||
      session.ownerId !== user.id
    )
      return;
    store.save(
      state,
      { step: "answer", sessionId: session.id },
      { bump: false },
    );
  }
  function reflectionAnswered(user, sessionId) {
    if (!enabled) return;
    const session = store.get(sessionId);
    const state = store.get(keyFor(user));
    if (
      !state ||
      state.status !== "active" ||
      state.sessionId !== sessionId ||
      session?.ownerId !== user.id
    )
      return;
    store.save(
      state,
      { answerCount: Math.min(3, session.questionIndex ?? 0) },
      { bump: false },
    );
    const finished = finishIfReady(store.get(state.id), user);
    if (finished.status === "complete") {
      const chatGuide = session.tagId ? "project-chat" : "overall-chat";
      const seenGuides = finished.seenGuides ?? [];
      if (!seenGuides.includes(chatGuide))
        store.save(
          finished,
          { seenGuides: [...seenGuides, chatGuide] },
          { bump: false },
        );
    }
  }
  function isLockedForRecord(user, recordId) {
    if (!enabled) return false;
    const state = store.get(keyFor(user));
    return state?.status === "active" && state.recordId === recordId;
  }
  return {
    install(api) {
      api("GET", "/me/onboarding", (req) => view(req.user));
      api("PATCH", "/me/onboarding", (req) => patch(req.user, req.body));
    },
    projectCreated,
    recordCreated,
    recordForAttempt,
    assertRecordAttempt,
    reflectionStarted,
    reflectionAnswered,
    isLockedForRecord,
    view,
    viewIfStarted,
  };
}
