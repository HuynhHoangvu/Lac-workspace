import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Modal } from "../components/motion";
import { PeoplePicker } from "../components/chat/PeoplePicker";
import { IconCheck, IconPlus, IconRadio } from "../components/Icons";
import { useMyAccess } from "../lib/admin";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useDepartmentMembers, useDepartments, useMembers } from "../lib/workspaceAdmin";
import {
  useAckAnnouncement,
  useAnnouncement,
  useAnnouncements,
  useRemindAnnouncement,
  useSendAnnouncement,
  type AnnounceInput,
  type Announcement,
} from "../lib/notifications";

const when = (s: string) => new Date(s).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function AnnouncementsPage() {
  const { admin, hr, leads } = useMyAccess();
  const canSend = admin || hr || leads.length > 0;
  const [box, setBox] = useState<"inbox" | "sent">("inbox");
  const [params, setParams] = useSearchParams();
  const openId = params.get("id");
  const [composing, setComposing] = useState(false);
  const { data: items, isLoading } = useAnnouncements(box);

  const open = (id: string | null) => setParams(id ? { id } : {}, { replace: !id });

  return (
    <div className="enter mx-auto flex h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <IconRadio className="h-5 w-5" /> Thông báo chung
          </h1>
          <p className="text-xs text-slate-500">Thông báo gửi tới cả công ty, phòng ban hoặc từng người.</p>
        </div>
        {canSend && (
          <button
            type="button"
            onClick={() => setComposing(true)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-black px-3.5 text-xs font-semibold text-white md:min-h-9"
          >
            <IconPlus className="h-3.5 w-3.5" /> Soạn thông báo
          </button>
        )}
      </header>

      {canSend && (
        <div className="flex w-full gap-1 rounded-full bg-slate-100 p-1 text-xs sm:w-auto sm:self-start">
          {(["inbox", "sent"] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBox(b)}
              className={`min-h-[40px] flex-1 whitespace-nowrap rounded-full px-4 md:min-h-8 ${box === b ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}
            >
              {b === "inbox" ? "Đã nhận" : "Đã gửi"}
            </button>
          ))}
        </div>
      )}

      <ul className="enter flex flex-col gap-2">
        {isLoading && <li className="text-xs text-slate-400">Đang tải…</li>}
        {!isLoading && items?.length === 0 && (
          <li className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
            {box === "inbox" ? "Chưa có thông báo nào gửi tới bạn" : "Bạn chưa gửi thông báo nào"}
          </li>
        )}
        {items?.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => open(a.id)}
              className={`w-full rounded-xl border p-3 text-left transition-colors hover:bg-slate-50 ${
                box === "inbox" && !a.my_read_at ? "border-slate-900 bg-white" : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                <Badge a={a} box={box} />
              </div>
              {a.body && <p className="mt-1 line-clamp-2 text-xs text-slate-600">{a.body}</p>}
              <p className="mt-1.5 text-[11px] text-slate-400">
                {box === "sent" ? `${a.read_count}/${a.total} đã đọc` : a.sender_name} · {when(a.created_at)}
              </p>
            </button>
          </li>
        ))}
      </ul>

      {openId && <AnnouncementDialog id={openId} onClose={() => open(null)} />}
      {composing && <ComposeDialog onClose={() => setComposing(false)} onSent={() => setBox("sent")} />}
    </div>
  );
}

function Badge({ a, box }: { a: Announcement; box: "inbox" | "sent" }) {
  if (box === "sent")
    return a.require_ack ? (
      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
        {a.ack_count}/{a.total} xác nhận
      </span>
    ) : null;
  if (a.require_ack && !a.my_acked_at)
    return <span className="shrink-0 rounded-full bg-black px-2 py-0.5 text-[10px] text-white">Cần xác nhận</span>;
  if (!a.my_read_at) return <span className="shrink-0 rounded-full bg-slate-900 px-2 py-0.5 text-[10px] text-white">Mới</span>;
  return null;
}

function AnnouncementDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: a, isLoading, error } = useAnnouncement(id);
  const ack = useAckAnnouncement();
  const remind = useRemindAnnouncement();
  const missing = useMemo(
    () => (a?.recipients ?? []).filter((r) => (a?.require_ack ? !r.acked_at : !r.read_at)),
    [a],
  );

  return (
    <Modal open onClose={onClose} title={a?.title ?? "Thông báo"} size="md">
      {isLoading && <p className="text-xs text-slate-400">Đang tải…</p>}
      {error && <p className="text-xs text-slate-500">Không mở được thông báo này.</p>}
      {a && (
        <div className="flex flex-col gap-4">
          <p className="text-[11px] text-slate-400">
            {a.sender_name} · {when(a.created_at)}
          </p>
          {a.body && <p className="whitespace-pre-wrap text-sm text-slate-800">{a.body}</p>}

          {!a.mine && a.require_ack && (
            a.my_acked_at ? (
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <IconCheck className="h-4 w-4" /> Bạn đã xác nhận lúc {when(a.my_acked_at)}
              </p>
            ) : (
              <button
                type="button"
                disabled={ack.isPending}
                onClick={() => ack.mutate(a.id, { onSuccess: () => toast.success("Đã xác nhận") })}
                className="min-h-[44px] rounded-xl bg-black text-sm font-semibold text-white disabled:opacity-50"
              >
                Tôi đã đọc và nắm rõ
              </button>
            )
          )}

          {a.recipients && (
            <section className="flex flex-col gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  {a.read_count}/{a.total} đã đọc{a.require_ack && ` · ${a.ack_count} đã xác nhận`}
                </p>
                {a.mine && missing.length > 0 && (
                  <button
                    type="button"
                    disabled={!!a.reminded_at || remind.isPending}
                    onClick={() =>
                      remind.mutate(a.id, { onSuccess: (r) => toast.success(`Đã nhắc ${r.reminded} người`) })
                    }
                    className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs disabled:opacity-50 md:min-h-8"
                  >
                    {a.reminded_at ? `Đã nhắc lúc ${when(a.reminded_at)}` : `Nhắc ${missing.length} người chưa ${a.require_ack ? "xác nhận" : "đọc"}`}
                  </button>
                )}
              </div>
              <ul className="max-h-64 divide-y divide-slate-50 overflow-y-auto text-xs">
                {a.recipients.map((r) => (
                  <li key={r.user_id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="truncate text-slate-800">{r.name}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {r.acked_at ? "Đã xác nhận" : r.read_at ? "Đã đọc" : "Chưa đọc"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}

function ComposeDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { admin, hr, leads } = useMyAccess();
  const wide = admin || hr;
  const { data: members } = useMembers(ws);
  const { data: departments } = useDepartments(ws);
  const { data: deptMembers } = useDepartmentMembers(ws);
  const send = useSendAnnouncement();
  const [form, setForm] = useState<AnnounceInput>({
    title: "",
    body: "",
    scope: wide ? "company" : "departments",
    dept_ids: [],
    user_ids: [],
    require_ack: false,
  });
  const set = (p: Partial<AnnounceInput>) => setForm((f) => ({ ...f, ...p }));

  const deptOf = useMemo(() => {
    const names = new Map((departments ?? []).map((d) => [d.id, d.name]));
    return new Map((deptMembers ?? []).map((dm) => [dm.user_id, names.get(dm.department_id) ?? ""]));
  }, [departments, deptMembers]);
  const myDepts = (departments ?? []).filter((d) => wide || leads.includes(d.id));
  // shortcut: a head picks people from the departments they lead directly; sub-departments are reached via "Phòng ban".
  const people = useMemo(() => {
    const inMine = new Set((deptMembers ?? []).filter((dm) => leads.includes(dm.department_id)).map((dm) => dm.user_id));
    return (members ?? []).filter((m) => wide || inMine.has(m.user_id));
  }, [members, deptMembers, leads, wide]);

  useEffect(() => {
    if (!wide && form.scope === "company") set({ scope: "departments" });
  }, [wide, form.scope]);

  const submit = () => {
    const input = { ...form, dept_ids: form.scope === "departments" ? form.dept_ids : [], user_ids: form.scope === "people" ? form.user_ids : [] };
    send.mutate(input, {
      onSuccess: (a) => {
        toast.success(`Đã gửi tới ${a.total} người`);
        onSent();
        onClose();
      },
      onError: () => toast.error("Chưa gửi được: kiểm tra người nhận"),
    });
  };
  const ready =
    form.title.trim() !== "" &&
    (form.scope === "company" || (form.scope === "departments" ? form.dept_ids!.length > 0 : form.user_ids!.length > 0));

  return (
    <Modal
      open
      onClose={onClose}
      title="Soạn thông báo"
      size="md"
      footer={
        <button
          type="button"
          disabled={!ready || send.isPending}
          onClick={submit}
          className="min-h-[44px] w-full rounded-xl bg-black px-4 text-sm font-semibold text-white disabled:opacity-40 sm:w-auto md:min-h-9"
        >
          Gửi thông báo
        </button>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <input
          className="input-mobile-safe rounded-lg border border-slate-200 px-3 py-2"
          placeholder="Tiêu đề"
          maxLength={200}
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
        />
        <textarea
          className="input-mobile-safe min-h-28 rounded-lg border border-slate-200 px-3 py-2"
          placeholder="Nội dung"
          maxLength={5000}
          value={form.body}
          onChange={(e) => set({ body: e.target.value })}
        />
        <div className="flex flex-wrap gap-1 rounded-full bg-slate-100 p-1 text-xs">
          {(
            [
              ["company", "Cả công ty"],
              ["departments", "Phòng ban"],
              ["people", "Từng người"],
            ] as const
          )
            .filter(([k]) => wide || k !== "company")
            .map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => set({ scope: k })}
                className={`min-h-[40px] flex-1 rounded-full px-3 md:min-h-8 ${form.scope === k ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}
              >
                {label}
              </button>
            ))}
        </div>
        {form.scope === "departments" && (
          <div className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 text-xs">
            {myDepts.length === 0 && <p className="text-slate-400">Chưa có phòng ban</p>}
            {myDepts.map((d) => (
              <label key={d.id} className="flex min-h-[40px] items-center gap-2 md:min-h-7">
                <input
                  type="checkbox"
                  checked={form.dept_ids!.includes(d.id)}
                  onChange={(e) =>
                    set({ dept_ids: e.target.checked ? [...form.dept_ids!, d.id] : form.dept_ids!.filter((x) => x !== d.id) })
                  }
                />
                {d.name}
              </label>
            ))}
          </div>
        )}
        {form.scope === "people" && (
          <PeoplePicker people={people} deptOf={deptOf} value={form.user_ids!} onChange={(ids) => set({ user_ids: ids })} />
        )}
        <label className="flex min-h-[44px] items-center gap-2 text-xs md:min-h-0">
          <input type="checkbox" checked={form.require_ack} onChange={(e) => set({ require_ack: e.target.checked })} />
          Yêu cầu người nhận bấm xác nhận đã đọc
        </label>
      </div>
    </Modal>
  );
}
