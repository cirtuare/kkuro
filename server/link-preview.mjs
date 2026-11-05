import { url } from "./validation.mjs";

// Fetch established hosting services only; custom domains keep manual titles to avoid SSRF and DNS rebinding.
const hosts = [
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "vimeo.com",
  "www.vimeo.com",
  "github.com",
  "www.figma.com",
  "figma.com",
  "www.notion.so",
  "notion.so",
  "docs.google.com",
  "drive.google.com",
  "www.canva.com",
];
const allowed = (u) =>
  u.protocol === "https:" &&
  !u.port &&
  !u.username &&
  !u.password &&
  (hosts.includes(u.hostname) || u.hostname.endsWith(".notion.site"));
const decode = (s) =>
  s
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, 200);
export async function linkPreview(input, fetchImpl = fetch) {
  const original = url(input);
  const unavailable = {
    url: original,
    title: null,
    imageUrl: null,
    status: "unavailable",
  };
  let target = new URL(original);
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (!allowed(target)) return unavailable;
      const response = await fetchImpl(target.href, {
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
        headers: { Accept: "text/html" },
      });
      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get("location")
      ) {
        target = new URL(response.headers.get("location"), target);
        await response.body?.cancel();
        continue;
      }
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("text/html")
      ) {
        await response.body?.cancel();
        return unavailable;
      }
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let html = "",
        size = 0;
      while (size < 131072) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) break;
      }
      await reader.cancel();
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
      return title
        ? {
            url: original,
            title: decode(title),
            imageUrl: null,
            status: "ready",
          }
        : unavailable;
    }
  } catch {
    /* Preview failure never prevents saving a link with a manual title. */
  }
  return unavailable;
}
