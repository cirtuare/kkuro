import { createClient } from "@supabase/supabase-js";
import { fail } from "./validation.mjs";

export function supabaseFiles(url, key) {
  const bucket = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from("kkuro-private");
  return {
    async remove(id) {
      const { error } = await bucket.remove([id]);
      if (error)
        fail(503, "STORAGE_UNAVAILABLE", "파일 정리를 다시 시도하고 있어요.");
    },
    async write(id, bytes) {
      const { error } = await bucket.upload(id, bytes, {
        contentType: "application/octet-stream",
        upsert: false,
      });
      if (String(error?.statusCode) === "409")
        fail(
          409,
          "UPLOAD_ALREADY_SENT",
          "이미 전송한 파일이에요. 저장을 완료해주세요.",
        );
      if (error)
        fail(
          503,
          "STORAGE_UNAVAILABLE",
          "파일을 저장하지 못했어요. 잠시 후 다시 시도해주세요.",
        );
    },
    async read(id) {
      const { data, error } = await bucket.download(id);
      if (error) {
        if (
          String(error.statusCode) === "404" ||
          error.message === "Object not found"
        )
          return null;
        fail(
          503,
          "STORAGE_UNAVAILABLE",
          "파일을 불러오지 못했어요. 잠시 후 다시 시도해주세요.",
        );
      }
      return Buffer.from(await data.arrayBuffer());
    },
  };
}
