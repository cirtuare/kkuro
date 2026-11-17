export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      data.error?.code ?? "REQUEST_FAILED",
      data.error?.message ?? "요청을 처리하지 못했어요.",
      response.status,
    );
  return data;
}
export async function upload(file: File, purpose: string) {
  const prepared = await api("/uploads", "POST", {
    filename: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    purpose,
  });
  const response = await fetch(prepared.uploadUrl, {
    method: "PUT",
    headers: prepared.uploadHeaders,
    body: file,
  });
  if (!response.ok)
    throw new Error("파일 전송에 실패했어요. 다시 선택해주세요.");
  const result = await api(
    `/uploads/${prepared.uploadId}/complete`,
    "POST",
    {},
  );
  if (result.status !== "ready")
    throw new Error("파일 형식 또는 크기를 확인해주세요.");
  return prepared.uploadId as string;
}
export type User = {
  id: string;
  nickname: string;
  handle?: string;
  bio: string;
  profileImageUrl?: string | null;
  profileUploadId?: string | null;
};
export type Tag = { id: string; name: string };
export type Source = {
  id: string;
  kind: string;
  ownerId: string;
  authorId: string;
  author?: { nickname: string; profileImageUrl?: string | null };
  version: number;
  evidenceId: string;
  caption?: string;
  text?: string;
  title?: string;
  url?: string;
  activityDate: string;
  visibility: string;
  tagIds: string[];
  tags: Tag[];
  uploadIds: string[];
  sourceRecordIds?: string[];
  assets: { id: string; url: string; mimeType: string; filename: string }[];
};
export type Section = {
  id: string;
  type: string;
  text: string;
  evidenceIds: string[];
  layout: string;
  sources?: Source[];
};
export type Draft = {
  id: string;
  version: number;
  baseSiteVersion: number;
  evidenceIds: string[];
  description: string;
  sections: Section[];
  status: string;
};
