import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useHome, type HomeBlock, type HomeItem } from "../../lib/home";

const hhmm = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "");
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
function ago(iso?: string) {
  if (!iso) return "";
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 36e5);
  return h < 1 ? "vừa gửi" : h < 24 ? `chờ ${h} giờ` : `chờ ${Math.floor(h / 24)} ngày`;
}
const ST: Record<string, string> = { pending: "Đang chờ duyệt", approved: "Đã duyệt", rejected: "Bị từ chối", cancelled: "Đã hủy" };

function Card({ title, count, to, tone, children, empty }: { title: string; count?: number; to?: string; tone?: "alert"; children?: ReactNode; empty: string }) {
  const none = !children || (Array.isArray(children) && children.length === 0);
  return (
    <section className={`rounded-2xl border bg-white p-4 ${tone === "alert" && count ? "border-black" : "border-slate-200"}`}>
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="flex items-center gap-2">
          {count != null && count > 0 && <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold text-white">{count}</span>}
          {to && (
            <Link to={to} className="text-xs font-medium text-slate-500 hover:text-black">
              Mở
            </Link>
          )}
        </span>
      </header>
      {none ? <p className="mt-3 text-xs text-slate-400">{empty}</p> : <ul className="mt-2 divide-y divide-slate-100">{children}</ul>}
    </section>
  );
}

function Row({ to, title, sub, right, flag }: { to: string; title: string; sub?: string; right?: string; flag?: string }) {
  return (
    <li>
      <Link to={to} className="touch-target-row flex items-center justify-between gap-3 py-2.5">
        <span className="min-w-0">
          <span className="block truncate text-sm text-slate-900">{title}</span>
          {sub && <span className="block truncate text-xs text-slate-500">{sub}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
          {flag === "overdue" && <b className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-600">Quá hạn</b>}
          {flag === "soon" && <b className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">Sắp đến hạn</b>}
          {flag === "ack" && <b className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">Cần xác nhận</b>}
          {right}
        </span>
      </Link>
    </li>
  );
}

const rows = (b: HomeBlock | undefined, link: (i: HomeItem) => string, right: (i: HomeItem) => string, sub?: (i: HomeItem) => string | undefined) =>
  b?.items.map((i) => <Row key={i.id} to={link(i)} title={i.title} sub={sub ? sub(i) : i.sub} right={right(i)} flag={i.flag} />);

export function RoleHome() {
  const { data: h } = useHome();
  if (!h) return <div className="h-40 animate-pulse rounded-2xl bg-slate-50" aria-hidden />;
  const lead = h.role.head || h.role.hr || h.role.admin;
  const cards: ReactNode[] = [];

  const approvals = h.approvals && (
    <Card key="ap" title="Chờ tôi duyệt" count={h.approvals.count} to="/approval" tone="alert" empty="Không có đơn nào chờ bạn.">
      {rows(h.approvals, (i) => `/approval?request=${i.id}`, (i) => ago(i.at))}
    </Card>
  );
  const review = h.attendance_review && (lead || h.attendance_review.count > 0) && (
    <Card key="ar" title="Chấm công cần xem xét" count={h.attendance_review.count} to="/attendance?tab=review" tone="alert" empty="Không có lượt chấm công nào cần xem.">
      {rows(h.attendance_review, () => "/attendance?tab=review", (i) => hhmm(i.at), (i) => i.sub || "Chấm ngoài khu vực")}
    </Card>
  );
  const events = h.events && (
    <Card key="ev" title="Lịch hôm nay" count={h.events.count} to="/calendar" empty="Hôm nay bạn không có lịch.">
      {rows(h.events, (i) => `/calendar?event=${i.id}`, (i) => hhmm(i.at), (i) => (i.flag === "meeting" ? "Họp video" : i.sub))}
    </Card>
  );
  const tasks = h.tasks && (
    <Card key="tk" title="Việc của tôi" count={h.tasks.overdue || h.tasks.count} to="/meegle" tone={h.tasks.overdue ? "alert" : undefined} empty="Bạn chưa có việc nào được giao.">
      {rows(h.tasks, (i) => `/meegle?task=${i.id}`, (i) => (i.due ? dm(i.due) : ""))}
    </Card>
  );
  const notices = h.notices && (
    <Card key="nt" title="Thông báo chưa đọc" count={h.notices.count} to="/announcements" empty="Bạn đã đọc hết thông báo.">
      {rows(h.notices, (i) => `/announcements?id=${i.id}`, (i) => hhmm(i.at))}
    </Card>
  );
  const requests = h.requests && (
    <Card key="rq" title="Đơn của tôi" count={h.requests.count} to="/approval" empty="Bạn chưa gửi đơn nào.">
      {rows(h.requests, (i) => `/approval?request=${i.id}`, (i) => ST[i.sub ?? ""] ?? "", () => undefined)}
    </Card>
  );
  const away = h.away && (
    <Card key="aw" title="Ai vắng trong 7 ngày tới" count={h.away.length} empty="Không ai nghỉ trong tuần tới.">
      {h.away.map((a) => (
        <li key={a.user_id + a.from} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="truncate text-slate-900">
            {a.name}
            {a.in_team && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">Phòng của bạn</span>}
          </span>
          <span className="shrink-0 text-xs text-slate-500">{a.from === a.to ? dm(a.from) : `${dm(a.from)} đến ${dm(a.to)}`}</span>
        </li>
      ))}
    </Card>
  );
  const ex = h.exceptions && lead && (
    <Card key="ex" title={h.exceptions.scope === "all" ? "Chấm công toàn công ty tháng này" : "Chấm công phòng bạn tháng này"} to="/attendance?tab=review" empty="">
      <li className="grid grid-cols-3 gap-2 py-3 text-center">
        {[
          ["Ngoài khu vực", h.exceptions.totals.outside_zone],
          ["Chờ duyệt", h.exceptions.totals.pending],
          ["Bị từ chối", h.exceptions.totals.rejected],
        ].map(([l, n]) => (
          <div key={l as string}>
            <p className="text-xl font-semibold text-slate-900">{n}</p>
            <p className="text-[11px] text-slate-500">{l}</p>
          </div>
        ))}
      </li>
    </Card>
  );

  // What waits on this person comes first; leads see their review work above their own.
  if (lead) cards.push(approvals, review, ex, away, events, tasks, notices, requests);
  else cards.push(events, tasks, approvals, notices, requests, away);
  const shown = cards.filter(Boolean);

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{shown.length ? shown : <p className="text-sm text-slate-400">Chưa có gì để hiển thị.</p>}</div>
  );
}
