import { useState } from "react";
import type { Person } from "./ConversationView";

/** A searchable list of colleagues to tick. Typing a department name finds everyone in it. */
export function PeoplePicker({ people, deptOf, value, onChange }: {
  people: Person[];
  deptOf: Map<string, string>;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = people.filter((p) => `${p.display_name} ${deptOf.get(p.user_id) ?? ""}`.toLowerCase().includes(needle));
  const allOn = shown.length > 0 && shown.every((p) => value.includes(p.user_id));
  const toggleAll = () => {
    const ids = shown.map((p) => p.user_id);
    onChange(allOn ? value.filter((id) => !ids.includes(id)) : [...new Set([...value, ...ids])]);
  };
  return (
    <div>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Tìm theo tên hoặc phòng ban"
        aria-label="Tìm người"
        className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-black focus:bg-white"
      />
      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <span>Đã chọn {value.length}</span>
        {shown.length > 0 && (
          <button type="button" onClick={toggleAll} className="touch-target-row px-2 font-semibold text-slate-900 md:min-h-0">
            {allOn ? "Bỏ chọn" : `Chọn cả ${shown.length} người`}
          </button>
        )}
      </div>
      <div className="mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200">
        {shown.map((p) => (
          <label key={p.user_id} className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-1.5 last:border-0 hover:bg-slate-50">
            <input
              type="checkbox"
              className="h-4 w-4 accent-black"
              checked={value.includes(p.user_id)}
              onChange={(e) => onChange(e.target.checked ? [...value, p.user_id] : value.filter((id) => id !== p.user_id))}
            />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-slate-900">{p.display_name}</span>
              <span className="block truncate text-[11px] text-slate-500">{deptOf.get(p.user_id) ?? "Chưa có phòng ban"}</span>
            </span>
          </label>
        ))}
        {shown.length === 0 && <p className="p-5 text-center text-xs text-slate-500">Không có ai</p>}
      </div>
    </div>
  );
}
