import * as Y from "yjs";

// The editor keeps its content in this fragment (tiptap Collaboration's default field).
const FIELD = "default";

function load(state: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc;
}

function textOf(node: Y.XmlElement | Y.XmlText | Y.XmlHook): string {
  if (node instanceof Y.XmlText) {
    return (node.toDelta() as { insert: unknown }[]).map((d) => (typeof d.insert === "string" ? d.insert : "")).join("");
  }
  if (node instanceof Y.XmlElement) {
    const inner = node.toArray().map((c) => textOf(c as Y.XmlElement | Y.XmlText)).join("");
    return ["paragraph", "heading", "listItem", "taskItem", "codeBlock", "blockquote", "tableRow"].includes(node.nodeName)
      ? `${inner}\n`
      : inner;
  }
  return "";
}

/** Plain text of a saved version, for the preview. */
export function versionText(state: Uint8Array): string {
  return load(state)
    .getXmlFragment(FIELD)
    .toArray()
    .map((n) => textOf(n as Y.XmlElement | Y.XmlText))
    .join("")
    .trim();
}

/**
 * Put an old version's content into the live document. Yjs cannot go back in time (an old state is
 * already part of the new one), so the old content is written again as a new change: everyone with
 * the document open sees it, and the realtime server saves it as the newest version.
 */
export function restoreInto(live: Y.Doc, state: Uint8Array) {
  const old = load(state).getXmlFragment(FIELD);
  const target = live.getXmlFragment(FIELD);
  live.transact(() => {
    target.delete(0, target.length);
    target.insert(0, old.toArray().map((n) => (n as Y.XmlElement | Y.XmlText).clone()));
  });
}
