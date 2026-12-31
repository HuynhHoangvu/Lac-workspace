// What a host may do while the meeting runs: let people in, give the floor, name co-hosts, set the
// room rules. The server checks every action; this only offers it.
import type { ReactNode } from "react";
import type { HostAction, MeetingRoomInfo, MeetingRules } from "../../lib/meetings";
import { Button, Toggle } from "../admin/ui";
import { IconMicOff, IconX } from "../Icons";

export const RULES: { key: keyof MeetingRules; label: string; hint: string }[] = [
  { key: "listen_only", label: "Chỉ nghe", hint: "Chủ trì cho phép ai thì người đó mới bật được mic và camera" },
  { key: "share_host_only", label: "Chỉ chủ trì chia sẻ màn hình", hint: "Người khác không chia sẻ được" },
  { key: "waiting_room", label: "Phòng chờ", hint: "Chủ trì cho từng người vào" },
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 px-3 py-2">
      <h4 className="pb-1 text-xs font-semibold text-slate-500">{title}</h4>
      <ul>{children}</ul>
    </section>
  );
}

/** `stack` puts the buttons under the name, for people with several of them. */
function Line({ name, tag, stack, children }: { name: string; tag?: string; stack?: boolean; children?: ReactNode }) {
  const [who, dept] = name.split(" · ");
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
      <span className={`min-w-0 flex-1 truncate text-sm text-slate-900 ${stack ? "basis-full" : ""}`}>
        {who}
        {(tag || dept) && <span className="ml-1.5 text-xs text-slate-500">{tag ?? dept}</span>}
      </span>
      <span className="flex shrink-0 flex-wrap gap-1.5">{children}</span>
    </li>
  );
}

export function HostPanel({ info, meId, busy, act, setRules, onClose }: {
  info: MeetingRoomInfo;
  meId?: string;
  busy: boolean;
  act: (action: HostAction, identity: string, done?: string) => void;
  setRules: (r: Partial<MeetingRules>) => void;
  onClose: () => void;
}) {
  const hands = info.participants.filter((p) => p.hand);
  return (
    <aside
      aria-label="Quản lý cuộc họp"
      className="flex flex-col overflow-y-auto border border-slate-200 bg-white max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-50 max-md:max-h-[75dvh] max-md:rounded-t-2xl max-md:pb-[env(safe-area-inset-bottom)] max-md:shadow-2xl md:w-80 md:shrink-0 md:rounded-xl"
    >
      <header className="flex items-center justify-between py-1 pl-3 pr-1">
        <h3 className="text-sm font-semibold">Quản lý cuộc họp</h3>
        <button type="button" aria-label="Đóng" onClick={onClose} className="touch-target flex items-center justify-center text-slate-500 hover:text-black">
          <IconX className="h-4 w-4" />
        </button>
      </header>

      {info.waiting.length > 0 && (
        <Group title={`Đang chờ vào (${info.waiting.length})`}>
          {info.waiting.map((p) => (
            <Line key={p.identity} name={p.name}>
              <Button disabled={busy} onClick={() => act("remove", p.identity)}>Từ chối</Button>
              <Button variant="primary" disabled={busy} onClick={() => act("admit", p.identity)}>Cho vào</Button>
            </Line>
          ))}
        </Group>
      )}
      {hands.length > 0 && (
        <Group title={`Giơ tay (${hands.length})`}>
          {hands.map((p) => (
            <Line key={p.identity} name={p.name}>
              <Button variant="primary" disabled={busy} onClick={() => act("allow-speak", p.identity)}>Cho nói</Button>
            </Line>
          ))}
        </Group>
      )}

      <Group title={`Trong phòng (${info.participants.length})`}>
        {info.participants.map((p) => {
          const me = p.identity === meId;
          const tag = p.role === "host" ? "Chủ trì" : p.role === "cohost" ? "Đồng chủ trì" : undefined;
          // The one who started the meeting is out of reach for co-hosts.
          const mine = !me && (p.role !== "host" || info.is_owner);
          return (
            <Line key={p.identity} name={p.name} tag={me ? [tag, "bạn"].filter(Boolean).join(", ") : tag} stack={mine}>
              {mine && info.listen_only && !p.role && (
                <Button disabled={busy} onClick={() => act(p.can_speak ? "stop-speak" : "allow-speak", p.identity)}>{p.can_speak ? "Ngừng nói" : "Cho nói"}</Button>
              )}
              {mine && info.is_owner && p.role !== "host" && (
                <Button disabled={busy} onClick={() => act(p.role ? "drop-cohost" : "add-cohost", p.identity)}>{p.role ? "Bỏ quyền" : "Đồng chủ trì"}</Button>
              )}
              {mine && p.can_speak && (
                <Button disabled={busy} aria-label={`Tắt mic ${p.name}`} title="Tắt mic" onClick={() => act("mute", p.identity, `Đã tắt mic ${p.name}`)}><IconMicOff className="h-4 w-4" /></Button>
              )}
              {mine && <Button variant="danger" disabled={busy} onClick={() => act("remove", p.identity, `Đã mời ${p.name} ra`)}>Mời ra</Button>}
            </Line>
          );
        })}
      </Group>
      {info.removed.length > 0 && (
        <Group title="Đã mời ra">
          {info.removed.map((p) => (
            <Line key={p.identity} name={p.name}>
              <Button disabled={busy} onClick={() => act("admit", p.identity, `${p.name} vào lại được rồi`)}>Cho vào lại</Button>
            </Line>
          ))}
        </Group>
      )}

      <Group title="Quy tắc phòng">
        {[...RULES, { key: "locked" as const, label: "Khóa phòng", hint: "Không ai mới vào được, tới khi mọi người ra hết" }].map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-1.5">
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-slate-900">{r.label}</span>
              <span className="block text-xs text-slate-500">{r.hint}</span>
            </span>
            <Toggle label={r.label} checked={info[r.key]} disabled={busy} onChange={(v) => setRules({ [r.key]: v })} />
          </li>
        ))}
      </Group>
    </aside>
  );
}
