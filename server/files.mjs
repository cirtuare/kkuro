import { mkdirSync, writeFileSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fail } from "./validation.mjs";

export function localFiles(directory) {
  mkdirSync(directory, { recursive: true });
  return {
    remove(id) {
      return rm(join(directory, id), { force: true });
    },
    write(id, bytes) {
      try {
        writeFileSync(join(directory, id), bytes, { flag: "wx" });
      } catch (error) {
        if (error.code === "EEXIST")
          fail(
            409,
            "UPLOAD_ALREADY_SENT",
            "이미 전송한 파일이에요. 저장을 완료해주세요.",
          );
        throw error;
      }
    },
    async read(id) {
      try {
        return await readFile(join(directory, id));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
  };
}
