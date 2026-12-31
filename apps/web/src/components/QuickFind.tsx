import { useMemo, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Modal } from "./motion";
import { IconSearch } from "./Icons";
import { DueTag } from "./crm/ui";
import { useCrmSearch, useMe } from "../lib/crm";
import { plain } from "../lib/crmLogic";
import { useDebounced } from "../lib/useDebounced";

/** Ctrl K: customers this person may see (name or a few digits of the number) and pages of the app. */
export function QuickFind({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: { to: string; label: string }[] }) {
  return (
    <Modal open={open} onClose={onClose} title="Tìm nhanh" size="lg">
      <Find onClose={onClose} pages={pages} />
    </Modal>
  );
}

function Find({ onClose, pages }: { onClose: () => void; pages: { to: string; label: string }[] }) {
  const go = useNavigate();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const { data: me } = useMe();
  const term = useDebounced(q.trim(), 180);
  const { data: deals, isFetching } = useCrmSearch(term, !!me?.role);
  const found = useMemo(() => {
    const t = plain(q.trim());
    const pg = pages.filter((p, i) => pages.findIndex((x) => x.to === p.to) === i && (!t || plain(p.label).includes(t)));
    return [
      ...(t.length > 1 ? (deals ?? []) : []).map((d) => ({ to: `/crm/deals/${d.id}`, title: d.customer, sub: [d.contact, d.phone, d.last_note].filter(Boolean).join(", "), deal: d })),
      ...pg.slice(0, t ? 8 : 6).map((p) => ({ to: p.to, title: p.label, sub: "Mở trang", deal: undefined })),
    ];
  }, [q, deals, pages]);
  const open = (i: number) => {
    if (!found[i]) return;
    onClose();
    go(found[i].to);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((n) => (n + (e.key === "ArrowDown" ? 1 : -1) + found.length) % Math.max(1, found.length));
    } else if (e.key === "Enter") open(at);
  };
  return (
    <div className="space-y-2">
      <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3 focus-within:border-slate-900">
        <IconSearch className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          autoFocus
          type="search"
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls="quick-find"
          aria-activedescendant={found[at] ? `find-${at}` : undefined}
          aria-label="Tìm nhanh"
          value={q}
          onChange={(e) => (setQ(e.target.value), setAt(0))}
          onKeyDown={onKey}
          placeholder={me?.role ? "Tên khách, vài số cuối, hoặc tên trang" : "Tên trang"}
          className="w-full min-w-0 bg-transparent text-base outline-none md:text-sm"
        />
      </label>
      <ul id="quick-find" role="listbox" className="max-h-[50dvh] overflow-y-auto">
        {found.map((f, i) => (
          <li key={f.to} id={`find-${i}`} role="option" aria-selected={i === at}>
            <button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => open(i)} className={`flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left ${i === at ? "bg-slate-100" : ""}`}>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[13px] font-semibold text-slate-900">{f.title}</b>
                <small className="block truncate text-xs text-slate-500">{f.sub}</small>
              </span>
              {f.deal && me && <DueTag deal={f.deal} idle={me.idle_days} />}
            </button>
          </li>
        ))}
      </ul>
      {!found.length && <p className="px-3 py-4 text-[13px] text-slate-500">{isFetching || term !== q.trim() ? "Đang tìm" : "Không thấy. Bạn chỉ tìm được khách mình có quyền xem."}</p>}
    </div>
  );
}
