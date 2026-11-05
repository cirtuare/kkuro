export function fail(status, code, message, fields) {
  throw Object.assign(new Error(message), { statusCode: status, code, fields });
}
export function object(v) {
  if (!v || typeof v !== "object" || Array.isArray(v))
    fail(422, "INVALID_INPUT", "입력 내용을 확인해주세요.");
  return v;
}
export function string(v, name, max = 5000, min = 0) {
  if (typeof v !== "string" || v.trim().length < min || v.length > max)
    fail(422, "INVALID_INPUT", `${name}을(를) 확인해주세요.`, {
      [name]: `문자 ${min}~${max}자`,
    });
  return v.trim();
}
export function choice(v, options, name) {
  if (!options.includes(v))
    fail(422, "INVALID_INPUT", `${name}을(를) 확인해주세요.`);
  return v;
}
export function ids(v, name = "자료", max = 30) {
  if (
    !Array.isArray(v) ||
    v.length > max ||
    v.some((s) => typeof s !== "string" || !s || s.length > 100) ||
    new Set(v).size !== v.length
  )
    fail(422, "INVALID_INPUT", `${name} 목록을 확인해주세요.`);
  return v;
}
export function date(v) {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    Number.isNaN(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail(422, "INVALID_INPUT", "활동일을 확인해주세요.");
  return v;
}
export function integer(v, name, min = 0, max = 1000000) {
  if (!Number.isInteger(v) || v < min || v > max)
    fail(422, "INVALID_INPUT", `${name}을(를) 확인해주세요.`);
  return v;
}
export function uuid(v) {
  if (
    typeof v !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
  )
    fail(422, "INVALID_INPUT", "메시지 식별자를 확인해주세요.");
  return v;
}
export function url(v) {
  const s = string(v, "링크", 2000, 1);
  let u;
  try {
    u = new URL(s);
  } catch {
    fail(422, "INVALID_INPUT", "올바른 링크를 입력해주세요.");
  }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
    fail(422, "INVALID_INPUT", "http 또는 https 링크를 입력해주세요.");
  return u.href;
}
export function page(items, q = {}, field = "createdAt", order = "desc") {
  const limit = q.limit === undefined ? 20 : Number(q.limit);
  integer(limit, "목록 크기", 1, 100);
  const direction = order === "asc" ? 1 : -1;
  const compare = (a, b) =>
    direction *
    (a[field] < b[field]
      ? -1
      : a[field] > b[field]
        ? 1
        : a.id.localeCompare(b.id));
  items = [...items].sort(compare);
  let start = 0;
  if (q.cursor) {
    try {
      const cursor = JSON.parse(Buffer.from(q.cursor, "base64url").toString());
      if (
        !cursor.id ||
        cursor.field !== field ||
        cursor.order !== order ||
        cursor.value === undefined
      )
        throw Error();
      start = items.findIndex(
        (i) => compare(i, { id: cursor.id, [field]: cursor.value }) > 0,
      );
      if (start < 0) start = items.length;
    } catch {
      fail(422, "INVALID_CURSOR", "목록 위치를 다시 확인해주세요.");
    }
  }
  const selected = items.slice(start, start + limit);
  const last = selected.at(-1);
  return {
    items: selected,
    nextCursor:
      start + limit < items.length
        ? Buffer.from(
            JSON.stringify({ id: last.id, value: last[field], field, order }),
          ).toString("base64url")
        : null,
  };
}
