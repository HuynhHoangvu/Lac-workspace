import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ApiError } from "../lib/api";
import { crm, openCrm, useCrmAction, useDeal, useMe, type DealPage, type Me } from "../lib/crm";
import { dm, fullMoney, money } from "../lib/crmLogic";
import { uploadFile } from "../lib/files";
import { Button, errMsg } from "../components/admin/ui";
import { confirmDialog } from "../components/confirm";
import { EmptyState, ListSkeleton } from "../components/motion";
import { IconBack, IconCheck, IconFileText, IconPaperclip, IconPlus, IconX } from "../components/Icons";
import { CrmDialogs } from "../components/crm/dialogs";
import { Thread, openFile, when } from "../components/crm/Thread";
import { Box, CallButton, DueTag, LineItem, MoneyInput, NoteBox, StageBar, StageTag, ZaloButton } from "../components/crm/ui";

export function CrmDealPage() {
  const { id } = useParams();
  const { data: me } = useMe();
  const { data: page, error, refetch } = useDeal(id);
  const go = useNavigate();
  if (error) {
    const hidden = error instanceof ApiError && (error.status === 404 || error.status === 403);
    return (
      <EmptyState
        title={hidden ? "Bạn không xem được khách này" : "Chưa tải được khách"}
        description={hidden ? "Khách đã bị xóa, hoặc do người khác phụ trách. Cần xem thì hỏi trưởng nhóm bán hàng." : errMsg(error)}
        action={hidden ? { label: "Về danh sách khách", onClick: () => go("/crm") } : { label: "Thử lại", onClick: () => void refetch() }}
      />
    );
  }
  if (!page || !me) return <div className="p-4"><ListSkeleton rows={8} /></div>;
  return (
    <>
      <Detail key={page.deal.id} page={page} me={me} />
      <CrmDialogs />
    </>
  );
}

function Detail({ page, me }: { page: DealPage; me: Me }) {
  const { deal: d, customer: c, tasks, activities } = page;
  const go = useNavigate();
  const note = useCrmAction(crm.note);
  const done = useCrmAction(crm.done);
  const reopen = useCrmAction(crm.reopen);
  const remove = useCrmAction(crm.removeCustomer);
  const restore = useCrmAction(crm.restore);
  const attach = useCrmAction(crm.attach);
  const [sending, setSending] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const can = d.can_edit;
  const files = activities.filter((a) => a.kind === "file" && a.file_id);

  const upload = async (f?: File) => {
    if (!f) return;
    setSending(f.name);
    try {
      const up = await uploadFile(f);
      await attach.mutateAsync({ id: d.id, file_id: up.id });
      toast.success(`Đã đính kèm ${f.name}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSending("");
    }
  };
  const trash = async () => {
    if (!(await confirmDialog({ title: `Xóa ${c.name}?`, body: "Khách và mọi cơ hội của họ vào thùng rác, khôi phục được trong 30 ngày.", confirmLabel: "Xóa khách", danger: true }))) return;
    remove.mutate(c.id, {
      onSuccess: () => {
        go("/crm");
        toast(`Đã xóa ${c.name}`, { duration: 6000, action: { label: "Hoàn tác", onClick: () => restore.mutate(c.id) } });
      },
    });
  };

  return (
    <div className="enter h-full overflow-y-auto bg-slate-50 safe-bottom-nav">
      <header className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <button type="button" onClick={() => (window.history.state?.idx > 0 ? go(-1) : go("/crm"))} aria-label="Quay lại" className="touch-target -ml-2 grid place-items-center rounded-lg text-slate-600 hover:bg-slate-200/60 md:h-9 md:min-h-0 md:w-9 md:min-w-0">
          <IconBack className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 basis-[200px]">
          <h1 className="break-words text-lg font-semibold leading-tight tracking-tight text-slate-900">{d.customer}</h1>
          <p className="text-xs text-slate-500">
            {d.title && `${d.title}, `}<span className="tabular-nums">{fullMoney(d.value)}</span>, {d.owner_name ? `${d.owner_name} phụ trách` : "chưa ai phụ trách"}
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <CallButton deal={d} />
          <ZaloButton deal={d} />
          {can && !d.lost_at && !d.won_at && <Button onClick={() => openCrm({ kind: "task", deal: d })}>Đặt việc</Button>}
          {can && !d.lost_at && <Button variant="primary" onClick={() => openCrm({ kind: "move", deal: d })}>Chuyển giai đoạn</Button>}
        </div>
      </header>

      <div className="space-y-3 p-4">
        <StageBar stages={me.stage_list} deal={d} />
        {d.lost_at && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-200 px-3.5 py-2.5 text-[13px] text-slate-800">
            <span className="flex-1">Khách không mua: <b>{d.lost_reason}</b>, {when(d.lost_at)}</span>
            {can && <Button disabled={reopen.isPending} onClick={() => reopen.mutate({ id: d.id, version: d.version })}>Mở lại</Button>}
          </div>
        )}

        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-[270px_minmax(0,1fr)_minmax(320px,.8fr)]">
          {/* On a phone: what to do next, then the log, then the details. */}
          <div className="min-w-0 space-y-3 md:order-2 xl:order-3">
            <Box title="Việc tiếp theo" right={can && !d.won_at && !d.lost_at && <Button onClick={() => openCrm({ kind: "task", deal: d })}>{tasks.length ? "Đổi" : "Đặt việc"}</Button>}>
              {tasks.length ? tasks.map((t) => (
                <LineItem
                  key={t.id}
                  title={<span className="whitespace-normal">{t.title}</span>}
                  sub={
                    <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {dm(t.due_on)}{t.due_time && ` lúc ${t.due_time}`}
                      {t.id === d.next?.id && <DueTag deal={d} idle={me.idle_days} />}
                    </span>
                  }
                  right={
                    <Button disabled={done.isPending} onClick={() => done.mutate(t.id, { onSuccess: () => toast.success("Đã xong việc") })}>
                      <IconCheck className="h-4 w-4" />Xong
                    </Button>
                  }
                />
              )) : <p className="py-1.5 text-xs text-slate-500">{d.won_at ? "Đã chốt, không còn việc." : "Đặt một việc để không quên khách."}</p>}
            </Box>
            <Others page={page} me={me} />
          </div>

          <div className="min-w-0 md:order-1 md:row-span-2 xl:order-2 xl:row-span-1">
            <Box title="Dòng việc">
              {can && (
                <>
                  <NoteBox deal={d.id} busy={note.isPending} onSend={(body, mentions) => note.mutateAsync({ id: d.id, body, mentions })} />
                  <div className="mb-1 mt-2 flex flex-wrap gap-2">
                    <Button onClick={() => openCrm({ kind: "call", deal: d })}>Ghi cuộc gọi</Button>
                    <Button onClick={() => pick.current?.click()} disabled={!!sending}>
                      <IconPaperclip className="h-4 w-4" />{sending ? "Đang tải lên" : "Đính kèm tệp"}
                    </Button>
                    <input ref={pick} type="file" className="hidden" onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ""))} />
                  </div>
                </>
              )}
              <Thread dealId={d.id} items={activities} />
            </Box>
          </div>

          <div className="min-w-0 space-y-3 md:order-3 xl:order-1">
            <Info page={page} me={me} onTrash={trash} />
            <Box title="Tệp" count={files.length}>
              {files.length ? files.map((f) => (
                <button key={f.id} type="button" onClick={() => openFile(d.id, f.file_id!)} className="flex min-h-[44px] w-full items-center gap-2.5 border-t border-slate-100 py-1.5 text-left first:border-t-0 hover:bg-slate-50">
                  <IconFileText className="h-4 w-4 shrink-0 text-slate-500" />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{f.body}</span>
                    <small className="text-slate-500">{f.actor_name}, {when(f.created_at)}</small>
                  </span>
                </button>
              )) : <p className="py-1 text-xs text-slate-500">Chưa có tệp.</p>}
            </Box>
          </div>
        </div>
      </div>
    </div>
  );
}

function Others({ page, me }: { page: DealPage; me: Me }) {
  const add = useCrmAction(crm.addDeal);
  const [on, setOn] = useState(false);
  const [title, setTitle] = useState("");
  const [value, setValue] = useState(0);
  const go = useNavigate();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate({ customer: page.customer.id, title, value }, { onSuccess: (d) => go(`/crm/deals/${d.id}`) });
  };
  return (
    <Box title="Cơ hội khác của khách này" right={page.customer.can_edit && !on && <Button onClick={() => setOn(true)}><IconPlus className="h-4 w-4" />Thêm</Button>}>
      {on && (
        <form onSubmit={submit} className="mb-2 space-y-2">
          <input autoFocus required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Khách cần gì" aria-label="Tên cơ hội" className="input-mobile-safe min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-slate-900 md:min-h-[36px]" />
          <MoneyInput value={value} onChange={setValue} />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOn(false)}>Hủy</Button>
            <Button type="submit" variant="primary" disabled={add.isPending}>Tạo cơ hội</Button>
          </div>
        </form>
      )}
      {page.others.length ? page.others.map((o) => (
        <LineItem
          key={o.id}
          to={`/crm/deals/${o.id}`}
          title={o.title || "Cơ hội"}
          sub={o.lost_at ? `Không mua: ${o.lost_reason}` : o.won_at ? `Đã chốt ${when(o.won_at)}` : <StageTag stage={me.stage_list.find((s) => s.id === o.stage_id)} />}
          right={<b className="text-[13px] tabular-nums">{money(o.value)}</b>}
        />
      )) : !on && <p className="py-1 text-xs text-slate-500">Chưa có cơ hội nào khác.</p>}
    </Box>
  );
}

function Info({ page: { deal, customer: c, contacts }, me, onTrash }: { page: DealPage; me: Me; onTrash: () => void }) {
  const add = useCrmAction(crm.addContact);
  const drop = useCrmAction(crm.removeContact);
  const [on, setOn] = useState(false);
  const [k, setK] = useState({ name: "", title: "", phone: "", email: "" });
  const rows: [string, string][] = [
    ["Điện thoại", c.phone],
    ["Email", c.email],
    ["Địa chỉ", c.address],
    ["Mã số thuế", c.tax_code],
    ["Nguồn", c.source],
    ["Dự kiến chốt", deal.expected_close && `${dm(deal.expected_close)}/${deal.expected_close.slice(0, 4)}`],
    ["Phụ trách", c.owner_name || "Chưa ai nhận"],
    ["Khách từ", new Date(c.created_at).toLocaleDateString("vi-VN")],
  ];
  const input = "input-mobile-safe min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-slate-900 md:min-h-[34px]";
  return (
    <>
      <Box title="Thông tin" right={c.can_edit && <Button onClick={() => openCrm({ kind: "edit", deal })}>Sửa</Button>}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
          {rows.filter(([, v]) => v).map(([l, v]) => (
            <div key={l} className="contents">
              <dt className="text-slate-500">{l}</dt>
              <dd className="break-words text-right font-medium text-slate-900">
                {l === "Địa chỉ" ? <a className="underline decoration-slate-300 underline-offset-2" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v)}`}>{v}</a> : v}
              </dd>
            </div>
          ))}
        </dl>
        {(me.leads || me.delete) && c.can_edit && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            {me.leads && <Button onClick={() => openCrm({ kind: "assign", deals: [deal] })}>Giao cho người khác</Button>}
            {me.delete && <Button variant="ghostDanger" onClick={onTrash}>Xóa khách</Button>}
          </div>
        )}
      </Box>
      <Box title="Người liên hệ" right={c.can_edit && !on && <Button onClick={() => setOn(true)}><IconPlus className="h-4 w-4" />Thêm</Button>}>
        {contacts.map((p) => (
          <LineItem
            key={p.id}
            title={p.name}
            sub={[p.title, p.phone, p.email].filter(Boolean).join(", ")}
            right={c.can_edit && (
              <button
                type="button"
                aria-label={`Xóa liên hệ ${p.name}`}
                className="touch-target grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 md:h-8 md:min-h-0 md:w-8 md:min-w-0"
                onClick={async () => {
                  if (await confirmDialog({ title: `Xóa liên hệ ${p.name}?`, confirmLabel: "Xóa", danger: true })) drop.mutate({ customer: c.id, id: p.id });
                }}
              >
                <IconX className="h-4 w-4" />
              </button>
            )}
          />
        ))}
        {!contacts.length && !on && <p className="py-1 text-xs text-slate-500">Chưa có ai.</p>}
        {on && (
          <form
            className="space-y-2 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate({ customer: c.id, ...k }, { onSuccess: () => (setOn(false), setK({ name: "", title: "", phone: "", email: "" })) });
            }}
          >
            <input autoFocus required maxLength={200} placeholder="Tên" aria-label="Tên" value={k.name} onChange={(e) => setK({ ...k, name: e.target.value })} className={input} />
            <input maxLength={100} placeholder="Chức vụ" aria-label="Chức vụ" value={k.title} onChange={(e) => setK({ ...k, title: e.target.value })} className={input} />
            <input inputMode="tel" maxLength={40} placeholder="Điện thoại" aria-label="Điện thoại" value={k.phone} onChange={(e) => setK({ ...k, phone: e.target.value })} className={input} />
            <input type="email" maxLength={200} placeholder="Email" aria-label="Email" value={k.email} onChange={(e) => setK({ ...k, email: e.target.value })} className={input} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOn(false)}>Hủy</Button>
              <Button type="submit" variant="primary" disabled={add.isPending}>Lưu</Button>
            </div>
          </form>
        )}
      </Box>
    </>
  );
}
