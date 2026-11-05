import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setup } from "./helpers.mjs";

test("community: accepted participants share one source; leave, privacy and blocks revoke files and external sharing", async (t) => {
  const { call, user, record, draft } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    outsider = await user("elsewhere");
  const r = await record(alice, { visibility: "participants" });
  const invite = () =>
    call(
      "POST",
      `/records/${r.id}/collaborations`,
      { userIds: [bob.id] },
      alice.cookie,
    );
  assert.equal((await invite()).statusCode, 201);
  assert.equal((await invite()).json().collaborations.length, 1);
  assert.equal(
    (await call("GET", `/records/${r.id}`, undefined, bob.cookie)).statusCode,
    404,
  );
  const pending = (
    await call("GET", "/me/collaborations", undefined, bob.cookie)
  ).json().items;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].record, null);
  assert.equal(
    (
      await call(
        "PATCH",
        `/records/${r.id}/collaborations/me`,
        { action: "accept" },
        outsider.cookie,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        `/records/${r.id}/collaborations/me`,
        { action: "accept" },
        bob.cookie,
      )
    ).statusCode,
    200,
  );
  const shared = (
    await call("GET", `/records/${r.id}`, undefined, bob.cookie)
  ).json();
  assert.equal(shared.record.id, r.id);
  assert.equal(shared.capabilities.canEdit, false);
  assert.notEqual(shared.record.evidenceId, r.evidenceId);
  assert.equal(
    (await call("GET", `/assets/${r.uploadIds[0]}`, undefined, bob.cookie))
      .statusCode,
    200,
  );
  assert.equal(
    (
      await call(
        "GET",
        "/me/records?origin=collaborated",
        undefined,
        bob.cookie,
      )
    ).json().items.length,
    1,
  );
  assert.equal(
    (await call("PATCH", `/records/${r.id}`, { caption: "forged" }, bob.cookie))
      .statusCode,
    404,
  );
  const site = await draft(bob, shared.record.evidenceId);
  assert.equal(
    (
      await call(
        "POST",
        `/site-drafts/${site.id}/apply`,
        { expectedVersion: site.version, expectedSiteVersion: 0 },
        bob.cookie,
      )
    ).statusCode,
    200,
  );
  let preview = (
    await call(
      "GET",
      `/me/site/preview?siteVersion=1&sectionIds=${site.sectionId}`,
      undefined,
      bob.cookie,
    )
  ).json();
  assert.equal(preview.publicSections.length, 0);
  assert.equal(
    (
      await call(
        "PUT",
        `/records/${r.id}/external-use-permissions`,
        { mode: "selected_participants", allowedUserIds: [outsider.id] },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
  await call(
    "PUT",
    `/records/${r.id}/external-use-permissions`,
    { mode: "accepted_participants" },
    alice.cookie,
  );
  preview = (
    await call(
      "GET",
      `/me/site/preview?siteVersion=1&sectionIds=${site.sectionId}`,
      undefined,
      bob.cookie,
    )
  ).json();
  assert.equal(preview.publicSections.length, 1);
  const link = await call(
    "POST",
    "/me/site/shares",
    { previewToken: preview.previewToken, expectedSiteVersion: 1 },
    bob.cookie,
  );
  assert.equal(link.statusCode, 201, link.body);
  const token = link.json().shareUrl.split("/").at(-1);
  assert.equal(
    (await call("GET", `/sites/${token}`)).json().sections.length,
    1,
  );
  await call(
    "PATCH",
    `/records/${r.id}/visibility`,
    { visibility: "private" },
    alice.cookie,
  );
  assert.equal(
    (await call("GET", `/sites/${token}`)).json().sections.length,
    0,
  );
  await call(
    "PATCH",
    `/records/${r.id}/visibility`,
    { visibility: "participants" },
    alice.cookie,
  );
  await call("PUT", `/blocks/${bob.id}`, {}, alice.cookie);
  assert.equal(
    (await call("GET", `/assets/${r.uploadIds[0]}?share=${token}`)).statusCode,
    404,
  );
  await call("DELETE", `/blocks/${bob.id}`, undefined, alice.cookie);
  await call(
    "PATCH",
    `/records/${r.id}/collaborations/me`,
    { action: "leave" },
    bob.cookie,
  );
  assert.equal(
    (await call("GET", `/records/${r.id}`, undefined, bob.cookie)).statusCode,
    404,
  );
  assert.equal(
    (await call("GET", `/sites/${token}`)).json().sections.length,
    0,
  );
});

test("community: comments, reactions, contributions and artifact participation enforce source and author permissions", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    outsider = await user("elsewhere");
  const tag = (
    await call("POST", "/tags", { name: "공동 프로젝트" }, alice.cookie)
  ).json().tag;
  const r = await record(alice, {
    visibility: "participants",
    tagIds: [tag.id],
  });
  await call(
    "POST",
    `/records/${r.id}/collaborations`,
    { userIds: [bob.id] },
    alice.cookie,
  );
  await call(
    "PATCH",
    `/records/${r.id}/collaborations/me`,
    { action: "accept" },
    bob.cookie,
  );
  const comment = (
    await call(
      "POST",
      `/records/${r.id}/comments`,
      { text: "함께 했어" },
      bob.cookie,
    )
  ).json().comment;
  assert.equal(
    (
      await call(
        "PATCH",
        `/comments/${comment.id}`,
        { text: "위조" },
        alice.cookie,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        `/comments/${comment.id}`,
        { text: "고친 댓글" },
        bob.cookie,
      )
    ).statusCode,
    200,
  );
  await call(
    "PUT",
    `/records/${r.id}/reactions/me`,
    { emoji: "👏" },
    bob.cookie,
  );
  const reaction = (
    await call(
      "PUT",
      `/records/${r.id}/reactions/me`,
      { emoji: "❤️" },
      bob.cookie,
    )
  ).json();
  assert.deepEqual(reaction.reactions, { "❤️": 1 });
  assert.equal(
    (
      await call(
        "PUT",
        `/records/${r.id}/reactions/me`,
        { emoji: "👍" },
        outsider.cookie,
      )
    ).statusCode,
    404,
  );
  const contribution = await call(
    "PUT",
    `/records/${r.id}/contributions/me`,
    { role: "인터뷰 진행", reason: "질문을 다듬었어" },
    bob.cookie,
  );
  assert.equal(contribution.statusCode, 200, contribution.body);
  assert.equal(
    (await call("GET", `/records/${r.id}`, undefined, bob.cookie)).json()
      .contribution.role,
    "인터뷰 진행",
  );
  const artifact = await call(
    "POST",
    "/artifacts",
    {
      title: "팀의 발표",
      url: "https://example.com/slides",
      activityDate: "2026-11-05",
      sourceRecordIds: [r.id],
      tagIds: [tag.id],
      visibility: "participants",
    },
    bob.cookie,
  );
  assert.equal(artifact.statusCode, 201, artifact.body);
  assert.equal(
    (
      await call(
        "GET",
        `/artifacts/${artifact.json().artifact.id}`,
        undefined,
        alice.cookie,
      )
    ).statusCode,
    200,
  );
  assert.equal(
    (await call("GET", `/tags/${tag.id}/items`, undefined, bob.cookie)).json()
      .items.length,
    2,
  );
  assert.equal(
    (
      await call("GET", `/tags/${tag.id}/items`, undefined, outsider.cookie)
    ).json().items.length,
    0,
  );
  await call("DELETE", `/comments/${comment.id}`, undefined, bob.cookie);
  assert.equal(
    (await call("DELETE", `/comments/${comment.id}`, undefined, bob.cookie))
      .statusCode,
    204,
  );
});

test("community: human DM deduplicates retries, read position never retreats, cancellation and reports preserve access control", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    outsider = await user("elsewhere");
  const start = () =>
    call("POST", "/conversations", { recipientUserId: bob.id }, alice.cookie);
  const c = (await start()).json().conversation;
  assert.equal((await start()).json().conversation.id, c.id);
  const body = { clientMessageId: randomUUID(), text: "같이 정리하자" };
  const send = () =>
    call("POST", `/conversations/${c.id}/messages`, body, alice.cookie);
  const message = (await send()).json().message;
  assert.equal((await send()).json().message.id, message.id);
  assert.equal(
    (
      await call(
        "POST",
        `/conversations/${c.id}/messages`,
        { ...body, text: "다른 내용" },
        alice.cookie,
      )
    ).statusCode,
    409,
  );
  assert.equal(
    (
      await call(
        "GET",
        `/conversations/${c.id}/messages`,
        undefined,
        outsider.cookie,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (await call("GET", "/conversations", undefined, bob.cookie))
      .json()
      .items.find((x) => x.conversation.id === c.id).unreadCount,
    1,
  );
  const second = (
    await call(
      "POST",
      `/conversations/${c.id}/messages`,
      { clientMessageId: randomUUID(), text: "두 번째" },
      alice.cookie,
    )
  ).json().message;
  await call(
    "PUT",
    `/conversations/${c.id}/read`,
    { lastReadMessageId: second.id },
    bob.cookie,
  );
  const read = await call(
    "PUT",
    `/conversations/${c.id}/read`,
    { lastReadMessageId: message.id },
    bob.cookie,
  );
  assert.equal(read.json().lastReadMessageId, second.id);
  assert.equal(read.json().unreadCount, 0);
  const report = await call(
    "POST",
    "/reports",
    { targetType: "message", targetId: message.id, reason: "불편한 메시지" },
    bob.cookie,
  );
  assert.equal(report.statusCode, 201);
  assert.equal(
    (
      await call(
        "POST",
        "/reports",
        { targetType: "message", targetId: message.id, reason: "위조" },
        outsider.cookie,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (await call("DELETE", `/messages/${message.id}`, undefined, bob.cookie))
      .statusCode,
    403,
  );
  await call("DELETE", `/messages/${message.id}`, undefined, alice.cookie);
  assert.equal(
    (
      await call(
        "GET",
        `/conversations/${c.id}/messages`,
        undefined,
        bob.cookie,
      )
    )
      .json()
      .items.find((m) => m.id === message.id).text,
    "취소한 메시지예요.",
  );
  assert.equal(
    (await call("GET", "/me/reports", undefined, bob.cookie)).json().items
      .length,
    1,
  );
  const r = await record(alice, { visibility: "participants" });
  await call(
    "POST",
    `/records/${r.id}/collaborations`,
    { userIds: [bob.id] },
    alice.cookie,
  );
  await call(
    "PATCH",
    `/records/${r.id}/collaborations/me`,
    { action: "accept" },
    bob.cookie,
  );
  assert.equal(
    (
      await call(
        "POST",
        `/records/${r.id}/replies`,
        { clientMessageId: randomUUID(), text: "이날 기억나?" },
        bob.cookie,
      )
    ).json().conversationId,
    c.id,
  );
  await call("PUT", `/blocks/${alice.id}`, {}, bob.cookie);
  assert.equal(
    (
      await call(
        "POST",
        `/conversations/${c.id}/messages`,
        { clientMessageId: randomUUID(), text: "차단 후" },
        alice.cookie,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await call("GET", "/users?q=alice", undefined, bob.cookie)).json().items
      .length,
    0,
  );
  assert.equal(
    (
      await call(
        "GET",
        `/conversations/${c.id}/messages`,
        undefined,
        bob.cookie,
      )
    )
      .json()
      .items.find((m) => m.recordId === r.id).record,
    null,
  );
});
