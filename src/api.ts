export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
// AI 동의 창을 띄우는 함수 (AiConsentHost가 등록). 서버가 동의를 요구하면 한 번 묻고 다시 시도한다.
let askAi: (() => Promise<boolean>) | undefined;
export const setAiAsker = (f?: () => Promise<boolean>) => {
  askAi = f;
};
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  try {
    return await call<T>(path, method, body);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "AI_CONSENT_REQUIRED" || !askAi)
      throw e;
    if (!(await askAi()))
      throw new ApiError(e.code, "AI 없이 직접 작성할 수 있어요.", e.status);
    await call("/me/preferences", "PATCH", { aiConsent: true });
    return call<T>(path, method, body);
  }
}
async function call<T>(
  path: string,
  method: string,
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
export type OnboardingStep =
  | "project"
  | "start"
  | "photo"
  | "mood"
  | "save"
  | "reflect"
  | "answer"
  | "complete";
export type OnboardingState = {
  enabled: boolean;
  status: "active" | "complete" | "disabled";
  step?: OnboardingStep;
  recordId?: string | null;
  sessionId?: string | null;
  uploadId?: string | null;
  attemptId?: string | null;
  answerCount?: number;
  recordGuideIndex?: number;
  seenGuides?: string[];
};
export type Tag = { id: string; name: string; ended?: boolean };
export type Source = {
  id: string;
  kind: string;
  ownerId: string;
  authorId: string;
  author?: { nickname: string; profileImageUrl?: string | null };
  version: number;
  evidenceId: string;
  caption?: string;
  mood?: string;
  moods?: string[];
  skills?: string[];
  reflectionDone?: boolean;
  participants?: { id: string; nickname: string }[];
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
