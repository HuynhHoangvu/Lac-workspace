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
  });

  if (res.status === 204) return undefined as T;

  const body = (await res.json()) as Envelope<T> | ErrEnvelope;
  if (!res.ok || "error" in body) {
    const e = (body as ErrEnvelope).error ?? { code: "UNKNOWN", message: res.statusText };
    throw new ApiError(res.status, e.code, e.message, e.fields);
  }
  return (body as Envelope<T>).data;
}

export const health = () => fetch(`${BASE_URL}/health`).then((r) => r.ok);
