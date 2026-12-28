// Thin fetch wrapper around the Lark API. Every response uses the
// { data, meta } / { error } envelope (blueprint §25).

import { getActiveWorkspaceId } from "./activeWorkspace";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080";

export class ApiError extends Error {
  code: string;
  status: number;
  fields?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const VI: Record<string, string> = {
  NETWORK: "Mất kết nối mạng. Nội dung chưa được lưu, hãy thử lại.",
  INTERNAL: "Máy chủ gặp lỗi. Nội dung chưa được lưu, hãy thử lại.",
  UNAVAILABLE: "Máy chủ đang bận, hãy thử lại sau ít giây.",
  UNAUTHORIZED: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
  FORBIDDEN: "Bạn không có quyền làm việc này.",
  NOT_FOUND: "Không tìm thấy nội dung, hoặc bạn không có quyền xem.",
  CONFLICT: "Nội dung bị trùng hoặc vừa được người khác thay đổi.",
  VALIDATION: "Thông tin chưa hợp lệ, hãy kiểm tra lại.",
  RATE_LIMITED: "Bạn thao tác quá nhanh, hãy đợi một chút rồi thử lại.",
  SEAT_LIMIT: "Đã dùng hết số ghế của gói. Hãy mua thêm ghế ở mục Gói và thanh toán.",
  PRODUCT_DISABLED: "Quản trị viên đã tắt phân hệ này.",
  GUEST_DISABLED: "Không gian làm việc này không nhận tài khoản Khách.",
  SESSION_EXPIRED: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
  NOT_IMPLEMENTED: "Tính năng này chưa được bật trên máy chủ.",
  BAD_REQUEST: "Thông tin gửi đi chưa đúng, hãy kiểm tra lại.",
};

/** The API's generic messages are English; the ones written for users are already Vietnamese. */
export function userMessage(code: string, message: string): string {
  return /[^\x20-\x7e]/.test(message) ? message : (VI[code] ?? "Đã xảy ra lỗi, hãy thử lại.");
}

/** Fired when the API says the session is gone, so that AuthProvider can check and go to login. */
export const SESSION_EVENT = "lac:unauthorized";

type Envelope<T> = { data: T; meta?: unknown };
type ErrEnvelope = { error: { code: string; message: string; fields?: Record<string, unknown> } };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const ws = getActiveWorkspaceId();
  const res = await fetch(`${BASE_URL}/api/v1${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(ws ? { "X-Workspace-Id": ws } : {}),
      ...(init?.headers ?? {}),
    },
  }).catch(() => {
    throw new ApiError(0, "NETWORK", userMessage("NETWORK", ""));
  });

  if (res.status === 204) return undefined as T;

  // A proxy or a crashed server may answer with HTML.
  const body = (await res.json().catch(() => ({}))) as Envelope<T> | ErrEnvelope;
  if (!res.ok || "error" in body) {
    const e = (body as ErrEnvelope).error ?? { code: res.status >= 500 ? "INTERNAL" : "UNKNOWN", message: "" };
    if (res.status === 401 && path !== "/me" && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SESSION_EVENT));
    throw new ApiError(res.status, e.code, userMessage(e.code, e.message), e.fields);
  }
  return (body as Envelope<T>).data;
}

export const health = () => fetch(`${BASE_URL}/health`).then((r) => r.ok);
