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

async function verify(token: string): Promise<Claims> {
  const res = await fetch(`${API}/api/v1/internal/collab/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`collab verify failed: ${res.status}`);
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
    const { token, claims } = context as Ctx;
    if (!claims.can_write) return;
    const update = Y.encodeStateAsUpdate(document);
    const b64 = Buffer.from(update).toString("base64");
    const res = await fetch(`${API}/api/v1/internal/collab/doc`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      // text is intentionally empty: the browser keeps the search text fresh via
      // PUT /documents/{id}/content, which is where the editor lives.
      body: JSON.stringify({ token, ydoc_state_b64: b64, text: "" }),
    });
    if (!res.ok) throw new Error(`store failed: ${res.status}`);
  },
});

server.listen().then(() => {
  // eslint-disable-next-line no-console
  console.log(`realtime sidecar listening on :${PORT} (api ${API})`);
});
