// Realtime sidecar: a Hocuspocus server that backs collaborative document
// editing (blueprint §15). It holds no authority of its own — every decision is
// delegated to the Go API over the internal collab endpoints:
//
//   POST /api/v1/internal/collab/verify   { token }        -> { user_id, document_id, can_write }
//   GET  /api/v1/internal/collab/doc?token=...              -> raw Yjs state (204 if none)
//   PUT  /api/v1/internal/collab/doc       { token, ydoc_state_b64, text }
//
// The browser obtains `token` from POST /documents/{id}/collab-token and passes
// it to HocuspocusProvider; the document name is the document id.

import {
  Server,
  type onAuthenticatePayload,
  type onLoadDocumentPayload,
  type onStoreDocumentPayload,
} from "@hocuspocus/server";
import * as Y from "yjs";

const PORT = Number(process.env.PORT ?? 1234);
const API = (process.env.INTERNAL_API ?? "http://localhost:8080").replace(/\/$/, "");

type Claims = {
  user_id: string;
  document_id: string;
  tenant_id: string;
  can_write: boolean;
};

type Ctx = { token: string; claims: Claims };

// How often open documents are checked against the API, so that a removed member or a withdrawn
// permission takes effect without waiting for a reconnect.
const RECHECK_MS = Number(process.env.RECHECK_MS ?? 10_000);

class ApiError extends Error {
  constructor(what: string, readonly status: number) {
    super(`${what}: ${status}`);
  }
}

/** The API clearly said no. A timeout or a 5xx is not a reason to throw people out. */
const isRefusal = (e: unknown) => e instanceof ApiError && [401, 403, 404].includes(e.status);

async function verify(token: string): Promise<Claims> {
  const res = await fetch(`${API}/api/v1/internal/collab/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new ApiError("collab verify failed", res.status);
  const body = (await res.json()) as { data: Claims };
  return body.data;
}

const server = Server.configure({
  port: PORT,

  async onAuthenticate({ token, documentName, connection }: onAuthenticatePayload) {
    const claims = await verify(token);
    if (claims.document_id !== documentName) {
      throw new Error("token/document mismatch");
    }
    if (!claims.can_write) {
      connection.readOnly = true;
    }
    return { token, claims } satisfies Ctx;
  },

  async onLoadDocument({ context, document }: onLoadDocumentPayload) {
    const { token } = context as Ctx;
    const res = await fetch(`${API}/api/v1/internal/collab/doc?token=${encodeURIComponent(token)}`);
    if (res.status === 204) return document;
    if (!res.ok) throw new Error(`load failed: ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > 0) Y.applyUpdate(document, buf);
    return document;
  },

  async onStoreDocument({ context, document }: onStoreDocumentPayload) {
    const ydoc_state_b64 = Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");
    // The last person to type may just have lost access. Their colleagues' edits are in the same
    // state, so fall back to the token of anyone else who is still allowed to write.
    const writers = [context as Ctx, ...document.getConnections().map((c) => c.context as Ctx)];
    const tokens = new Set(writers.filter((w) => w.claims.can_write).map((w) => w.token));
    let refused = 0;
    for (const token of tokens) {
      const res = await fetch(`${API}/api/v1/internal/collab/doc`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // text is intentionally empty: the browser keeps the search text fresh via
        // PUT /documents/{id}/content, which is where the editor lives.
        body: JSON.stringify({ token, ydoc_state_b64, text: "" }),
      });
      if (res.ok) return;
      refused = res.status;
    }
    if (refused) throw new ApiError("store failed", refused);
  },
});

async function recheck() {
  for (const doc of server.documents.values()) {
    await Promise.all(
      doc.getConnections().map(async (connection) => {
        const ctx = connection.context as Ctx;
        try {
          ctx.claims = await verify(ctx.token);
          connection.readOnly = !ctx.claims.can_write;
        } catch (e) {
          if (isRefusal(e)) connection.close({ code: 4403, reason: "Forbidden" });
        }
      }),
    );
  }
}

// Each round starts after the previous one ends, so a slow API never piles up checks.
const loop = () => setTimeout(() => void recheck().finally(loop), RECHECK_MS);
loop();

server.listen().then(() => {
  // eslint-disable-next-line no-console
  console.log(`realtime sidecar listening on :${PORT} (api ${API})`);
});
