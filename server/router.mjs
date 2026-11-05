import { id } from "./store.mjs";
import { fail } from "./validation.mjs";

// Fetch runtime for the shared API handlers; URLPattern avoids runtime code generation.
export function requestRouter() {
  const routes = [];
  const hooks = [];
  const limits = new Map();
  let handleError;
  return {
    route(route) {
      routes.push({
        ...route,
        pattern: new URLPattern({ pathname: route.url }),
      });
    },
    addHook(name, fn) {
      if (name !== "onRequest") throw Error("Unsupported hook");
      hooks.push(fn);
    },
    setErrorHandler(fn) {
      handleError = fn;
    },
    async fetch(request) {
      const url = new URL(request.url);
      const route = routes.find(
        (r) =>
          (r.method === request.method ||
            (request.method === "HEAD" && r.method === "GET")) &&
          r.pattern.test(url),
      );
      const headers = new Headers();
      let status = 200;
      let payload;
      const reply = {
        header(key, value) {
          headers.set(key, String(value));
          return reply;
        },
        type(value) {
          return reply.header("Content-Type", value);
        },
        code(value) {
          status = value;
          return reply;
        },
        send(value) {
          payload = value;
          return reply;
        },
      };
      const req = {
        id: id(),
        method: request.method,
        url: url.pathname + url.search,
        headers: Object.fromEntries(request.headers),
        routeOptions: { config: route?.config ?? {} },
        params: {},
        query: {},
        body: undefined,
        // Do not log tokens, record contents or provider responses on the shared runtime.
        log: { error() {} },
      };
      try {
        const ip = request.headers.get("cf-connecting-ip") ?? "local";
        const time = Date.now();
        for (const [key, value] of limits)
          if (value.until <= time) limits.delete(key);
        if (!limits.has(ip)) {
          if (limits.size >= 5000)
            fail(429, "RATE_LIMITED", "잠시 후 다시 시도해주세요.");
          limits.set(ip, { count: 0, until: time + 60000 });
        }
        const limit = limits.get(ip);
        if (++limit.count > 180) {
          reply.header("Retry-After", Math.ceil((limit.until - time) / 1000));
          fail(
            429,
            "RATE_LIMITED",
            "요청이 많아요. 잠시 후 다시 시도해주세요.",
          );
        }
        for (const hook of hooks) await hook(req, reply);
        if (!route) fail(404, "NOT_FOUND", "요청한 경로가 없어요.");
        req.params = Object.fromEntries(
          Object.entries(route.pattern.exec(url).pathname.groups).map(
            ([key, value]) => [key, decodeURIComponent(value)],
          ),
        );
        for (const [key, value] of url.searchParams) {
          if (Object.hasOwn(req.query, key))
            req.query[key] = [req.query[key], value].flat();
          else
            Object.defineProperty(req.query, key, {
              value,
              writable: true,
              enumerable: true,
            });
        }
        if (request.body) {
          const binary =
            request.headers.get("content-type")?.split(";")[0] ===
            "application/octet-stream";
          const max =
            binary &&
            request.method === "PUT" &&
            /^\/api\/uploads\/[^/]+\/content$/.test(url.pathname)
              ? 10 * 1024 * 1024
              : 120000;
          const chunks = [];
          let size = 0;
          const reader = request.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > max) {
              await reader.cancel();
              fail(413, "BODY_TOO_LARGE", "파일이나 글의 크기를 줄여주세요.");
            }
            chunks.push(value);
          }
          const bytes = Buffer.concat(chunks);
          if (binary) req.body = bytes;
          else if (size > 0) {
            if (
              !request.headers
                .get("content-type")
                ?.startsWith("application/json")
            )
              fail(415, "INVALID_CONTENT_TYPE", "JSON 형식으로 요청해주세요.");
            try {
              req.body = JSON.parse(bytes.toString("utf8"));
            } catch {
              fail(400, "INVALID_JSON", "요청 형식을 확인해주세요.");
            }
          }
        }
        const result = await route.handler(req, reply);
        if (result !== reply && result !== undefined) payload = result;
      } catch (error) {
        handleError(error, req, reply);
      }
      if (payload !== undefined && !Buffer.isBuffer(payload)) {
        reply.type("application/json; charset=utf-8");
        payload = JSON.stringify(payload);
      }
      return new Response(
        request.method === "HEAD" || status === 204 || status === 304
          ? null
          : payload,
        { status, headers },
      );
    },
  };
}
