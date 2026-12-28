import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useDepartments } from "../../lib/workspaceAdmin";
import {
  hhmm,
  toMin,
  useDeleteHoliday,
  useDeleteShift,
  useHolidays,
  useOfficeQr,
  useSaveHoliday,
  useSaveShift,
  useShifts,
  type ShiftInput,
} from "../../lib/attendance";

const WEEK = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const field = "input-mobile-safe mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-black";
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : "Không lưu được");

/** Shifts, public holidays and the office QR screen. Admins and HR only. */
export function AttendanceSetup() {
  return (
    <div className="space-y-8">
      <ShiftsPanel />
      <HolidaysPanel />
      <section>
        <h3 className="text-sm font-semibold">Mã QR ở quầy lễ tân</h3>
        <p className="mt-1 text-xs text-slate-500">
          Mở trên máy tính bảng ở văn phòng. Mã đổi mỗi 30 giây; nhân viên quét bằng camera điện thoại hoặc nút “Quét mã QR” để chấm công, kể cả khi không bật vị trí.
        </p>
        <Link to="/attendance?view=qr" className="touch-target-row mt-3 inline-flex items-center rounded-full border border-slate-300 px-4 py-2 text-sm font-medium">
          Mở màn hình mã QR
        </Link>
      </section>
    </div>
  );
}

const emptyShift: ShiftInput = { dept_id: null, name: "Hành chính", start_min: 480, end_min: 1050, grace_min: 10, weekdays: [1, 2, 3, 4, 5] };

function ShiftsPanel() {
  const ws = useActiveWorkspace().id ?? "";
  const { data: shifts, isLoading, isError, refetch } = useShifts();
  const { data: depts } = useDepartments(ws);
  const save = useSaveShift();
  const del = useDeleteShift();
  const [edit, setEdit] = useState<ShiftInput | null>(null);

  const submit = () => {
    if (!edit) return;
    save.mutate(edit, {
      onSuccess: () => {
        setEdit(null);
        toast.success("Đã lưu ca làm");
      },
      onError: fail,
    });
  };

  return (
    <section>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Ca làm</h3>
        {!edit && (
          <button type="button" onClick={() => setEdit(emptyShift)} className="touch-target-row rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium">
            Thêm ca
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">Ca của phòng ban áp cho người trong phòng; ca chung áp cho những người còn lại. Vào sau giờ ca cộng số phút cho phép là đi muộn.</p>
      {isLoading ? (
        <p className="py-4 text-sm text-slate-400">Đang tải…</p>
      ) : isError ? (
        <button type="button" onClick={() => refetch()} className="py-4 text-sm underline">Không tải được, thử lại</button>
      ) : !shifts?.length && !edit ? (
        <p className="py-4 text-sm text-slate-400">Chưa có ca. Chưa có ca thì không tính đi muộn, về sớm; ngày làm mặc định là thứ 2 đến thứ 6.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {shifts?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {s.name} · {hhmm(s.start_min)}–{hhmm(s.end_min)}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {s.dept_name || "Cả công ty"} · cho phép muộn {s.grace_min} phút · {s.weekdays.map((d) => WEEK[d]).join(", ")}
                </p>
              </div>
              <button type="button" onClick={() => setEdit({ ...s })} className="touch-target-row text-xs font-medium underline">Sửa</button>
              <button
                type="button"
                onClick={() => del.mutate(s.id, { onSuccess: () => toast.success("Đã xoá ca"), onError: fail })}
                className="touch-target-row text-xs text-slate-500 underline"
              >
                Xoá
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <div className="mt-3 space-y-3 rounded-2xl border border-slate-200 p-4">
          <label className="block text-xs font-medium text-slate-600">
            Tên ca
            <input value={edit.name} maxLength={120} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={field} />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Áp cho
            <select value={edit.dept_id ?? ""} onChange={(e) => setEdit({ ...edit, dept_id: e.target.value || null })} className={field}>
              <option value="">Cả công ty</option>
              {depts?.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block text-xs font-medium text-slate-600">
              Vào
              <input type="time" value={hhmm(edit.start_min)} onChange={(e) => setEdit({ ...edit, start_min: toMin(e.target.value) })} className={field} />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Ra
              <input type="time" value={hhmm(edit.end_min % 1440)} onChange={(e) => setEdit({ ...edit, end_min: toMin(e.target.value) })} className={field} />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Muộn (phút)
              <input type="number" min={0} max={240} value={edit.grace_min} onChange={(e) => setEdit({ ...edit, grace_min: Number(e.target.value) })} className={field} />
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WEEK.map((w, d) => {
              const on = edit.weekdays.includes(d);
              return (
                <button
                  key={w}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setEdit({ ...edit, weekdays: on ? edit.weekdays.filter((x) => x !== d) : [...edit.weekdays, d] })}
                  className={`h-11 w-11 rounded-full text-xs font-medium ${on ? "bg-black text-white" : "border border-slate-300 text-slate-600"}`}
                >
                  {w}
                </button>
              );
            })}
          </div>
          {edit.end_min <= edit.start_min && <p className="text-xs text-slate-500">Giờ ra phải sau giờ vào trong cùng ngày. Ca qua đêm chưa hỗ trợ.</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setEdit(null)} className="touch-target-row flex-1 rounded-full border border-slate-300 py-2.5 text-sm font-medium">Huỷ</button>
            <button
              type="button"
              disabled={save.isPending || !edit.name.trim() || edit.end_min <= edit.start_min || !edit.weekdays.length}
              onClick={submit}
              className="touch-target-row flex-[2] rounded-full bg-black py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {save.isPending ? "Đang lưu…" : "Lưu ca"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function HolidaysPanel() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const { data, isLoading, isError, refetch } = useHolidays(year);
  const save = useSaveHoliday();
  const del = useDeleteHoliday();
  const [day, setDay] = useState("");
  const [name, setName] = useState("");

  return (
    <section>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Ngày lễ {year}</h3>
        <div className="flex gap-1">
          <button type="button" onClick={() => setYear(year - 1)} className="touch-target-row rounded-full border border-slate-300 px-3 text-xs" aria-label="Năm trước">‹</button>
          <button type="button" onClick={() => setYear(year + 1)} className="touch-target-row rounded-full border border-slate-300 px-3 text-xs" aria-label="Năm sau">›</button>
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500">Ngày lễ không tính là vắng.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <div className="w-36 shrink-0">
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={`${field} mt-0`} aria-label="Ngày" />
        </div>
        <div className="min-w-32 flex-1">
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Tên ngày lễ" className={`${field} mt-0`} />
        </div>
        <button
          type="button"
          disabled={!day || !name.trim() || save.isPending}
          onClick={() =>
            save.mutate(
              { day, name: name.trim() },
              { onSuccess: () => { setDay(""); setName(""); toast.success("Đã thêm ngày lễ"); }, onError: fail },
            )
          }
          className="touch-target-row shrink-0 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
        >
          Thêm
        </button>
      </div>
      {isLoading ? (
        <p className="py-4 text-sm text-slate-400">Đang tải…</p>
      ) : isError ? (
        <button type="button" onClick={() => refetch()} className="py-4 text-sm underline">Không tải được, thử lại</button>
      ) : !data?.length ? (
        <p className="py-4 text-sm text-slate-400">Chưa có ngày lễ năm {year}.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {data.map((h) => (
            <li key={h.day} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-24 shrink-0 tabular-nums text-slate-500">{h.day.split("-").reverse().join("/")}</span>
              <span className="min-w-0 flex-1 truncate">{h.name}</span>
              <button type="button" onClick={() => del.mutate(h.day, { onError: fail })} className="touch-target-row text-xs text-slate-500 underline">Xoá</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Full-screen code for a tablet at the front desk. */
export function OfficeQrScreen() {
  const { data, isError, refetch } = useOfficeQr();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-5 bg-white p-6 text-center">
      <p className="text-xs uppercase tracking-[0.25em] text-slate-500">Chấm công</p>
      <h1 className="text-xl font-semibold tracking-tight">Quét mã để vào ca hoặc ra ca</h1>
      {isError ? (
        <button type="button" onClick={() => refetch()} className="touch-target-row rounded-full border border-slate-300 px-4 py-2 text-sm">Không tải được mã, thử lại</button>
      ) : data ? (
        <img src={data.png} alt="Mã QR chấm công" className="aspect-square w-full max-w-xs [image-rendering:pixelated]" />
      ) : (
        <div className="aspect-square w-full max-w-xs animate-pulse rounded-2xl bg-slate-100 motion-reduce:animate-none" />
      )}
      <p className="max-w-xs text-xs text-slate-500">Mã đổi mỗi 30 giây. Mở camera điện thoại hoặc dùng nút “Quét mã QR” trong Lạc.</p>
      <Link to="/attendance" className="text-xs text-slate-400 underline">Thoát</Link>
    </div>
  );
}
