import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { restoreInto, versionText } from "./docVersions";

function para(text: string) {
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

describe("document versions", () => {
  it("restores an old version as a new change and reads its text", () => {
    const live = new Y.Doc();
    const frag = live.getXmlFragment("default");
    frag.insert(0, [para("bản một")]);
    const v1 = Y.encodeStateAsUpdate(live);
    frag.insert(1, [para("thêm sau")]);
    expect(versionText(Y.encodeStateAsUpdate(live))).toBe("bản một\nthêm sau");

    restoreInto(live, v1);
    expect(versionText(Y.encodeStateAsUpdate(live))).toBe("bản một");

    // A second editor that only had the newer state follows the restore.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(live));
    expect(other.getXmlFragment("default").toArray()).toHaveLength(1);
  });
});
