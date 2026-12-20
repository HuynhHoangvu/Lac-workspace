import { useEffect, useState } from "react";
import { Circle, CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import "leaflet/dist/leaflet.css";
import {
  photoUrl,
  usePending,
  useDeleteZone,
  useReview,
  useSaveZone,
  useZones,
  useAdminSummary,
  useRecords,
  type AttendanceRecord,
  type EmployeeSummary,
  type Zone,
} from "../../lib/attendance";
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Section,
  SkeletonRows,
  StatCard,
  TableShell,
  Tabs,
  Toggle,
  errMsg,
  fmtDateTime,
  inputCls,
  tdCls,
  thCls,
  useConfirm,
} from "../../components/admin/ui";
import { Modal } from "../../components/motion";
import { IconMapPin, IconPlus } from "../../components/Icons";

const DEFAULT_CENTER: [number, number] = [10.7769, 106.7009]; // TP.HCM

type Draft = { id?: string; name: string; lat: number; lng: number; radius_m: number; active: boolean };

function Picker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Recenter({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
  }, [lat, lng, map]);
  return null;
}

function ZoneMap({ zones, draft, onPick }: { zones: Zone[]; draft: Draft | null; onPick: (lat: number, lng: number) => void }) {
  const start = draft ? ([draft.lat, draft.lng] as [number, number]) : zones[0] ? ([zones[0].lat, zones[0].lng] as [number, number]) : DEFAULT_CENTER;
  return (
    <MapContainer center={start} zoom={16} scrollWheelZoom className="isolate z-0 h-72 w-full rounded-xl border border-slate-200">
      <TileLayer attribution='&copy; OpenStreetMap' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {zones.filter((z) => z.id !== draft?.id).map((z) => (
        <Circle key={z.id} center={[z.lat, z.lng]} radius={z.radius_m} pathOptions={{ color: "#111", weight: 1.5, fillOpacity: 0.08, dashArray: z.active ? undefined : "4 4" }} />
      ))}
      {draft && (
        <>
          <Circle center={[draft.lat, draft.lng]} radius={draft.radius_m} pathOptions={{ color: "#000", weight: 2, fillOpacity: 0.18 }} />
          <CircleMarker center={[draft.lat, draft.lng]} radius={6} pathOptions={{ color: "#000", fillColor: "#000", fillOpacity: 1 }} />
          <Recenter lat={draft.lat} lng={draft.lng} />
        </>
      )}
      <Picker onPick={onPick} />
    </MapContainer>
  );
}

function PendingRow({ r }: { r: AttendanceRecord }) {
  const review = useReview();
  const { data: img } = useQuery({
    queryKey: ["attendance-photo", r.photo_file_id],
    queryFn: () => photoUrl(r.photo_file_id as string),
    enabled: !!r.photo_file_id,
    staleTime: 10 * 60 * 1000,
  });
  const act = (decision: "approve" | "reject") =>
    review.mutate({ id: r.id, decision }, { onSuccess: () => toast.success(decision === "approve" ? "Đã duyệt" : "Đã từ chối"), onError: (e) => toast.error(errMsg(e)) });
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row">
      {img ? (
        <a href={img} target="_blank" rel="noreferrer" className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200">
          <img src={img} alt="Ảnh chấm công" className="h-full w-full object-cover" />
        </a>
      ) : (
        <div className="h-20 w-20 shrink-0 rounded-lg bg-slate-100" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">{r.user_name}</span>
          <Badge tone="dark">{r.kind === "in" ? "Vào" : "Ra"}</Badge>
          <span className="text-xs text-slate-500">{fmtDateTime(r.at)}</span>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          {r.distance_m != null ? `Cách khu vực ${Math.round(r.distance_m)} m` : "Chưa có khu vực"} · ±{Math.round(r.accuracy_m)} m ·{" "}
          <a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=18/${r.lat}/${r.lng}`}>
            Xem vị trí
          </a>
        </p>
        <p className="mt-1 text-sm text-slate-700">“{r.reason}”</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="primary" disabled={review.isPending} onClick={() => act("approve")}>Duyệt</Button>
          <Button variant="danger" disabled={review.isPending} onClick={() => act("reject")}>Từ chối</Button>
        </div>
      </div>
    </li>
  );
}

function EmployeeDetailModal({ employee, month, onClose }: { employee: EmployeeSummary; month: string; onClose: () => void }) {
  const { data: records, isLoading } = useRecords(month, employee.user_id);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Chi tiết chấm công: ${employee.user_name}`}
      description={`Tháng ${month} · Tổng ${records?.length ?? 0} lượt bấm giờ`}
      footer={<Button variant="secondary" className="w-full sm:w-auto" onClick={onClose}>Đóng</Button>}
    >
      {isLoading && <SkeletonRows />}
      {records && !records.length && <EmptyState title="Không có bản ghi chấm công nào trong tháng này" />}
      <ul className="divide-y divide-slate-100">
        {records?.map((r) => (
          <li key={r.id} className="flex flex-col gap-1.5 py-2.5 text-xs sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.kind === "in" ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
                  {r.kind === "in" ? "VÀO" : "RA"}
                </span>
                <span className="font-semibold text-slate-900">{new Date(r.at).toLocaleString("vi-VN")}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${r.inside_zone ? "text-emerald-700 bg-emerald-50" : "text-amber-800 bg-amber-50"}`}>
                  {r.inside_zone ? "Trong khu vực" : "Ngoài khu vực"}
                </span>
              </div>
              {r.reason && <p className="mt-1 text-slate-600 italic break-words">“{r.reason}”</p>}
            </div>
            <div className="shrink-0 sm:text-right">
              <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-medium ${
                r.status === "approved" ? "bg-emerald-50 text-emerald-700" : r.status === "rejected" ? "bg-red-50 text-red-700" : r.status === "pending" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"
              }`}>
                {r.status === "approved" ? "Đã duyệt" : r.status === "rejected" ? "Từ chối" : r.status === "pending" ? "Chờ duyệt" : "Hợp lệ"}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function AttendanceZonesPage() {
  const { data: zones, isLoading, error } = useZones();
  const { data: pending } = usePending();
  const [tab, setTab] = useState<"zones" | "pending" | "report">("zones");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const { data: summaries, isLoading: summariesLoading } = useAdminSummary(month);
  const [inspectEmployee, setInspectEmployee] = useState<EmployeeSummary | null>(null);

  const save = useSaveZone();
  const del = useDeleteZone();
  const { confirm, dialog } = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);

  const [searchAddress, setSearchAddress] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Trình duyệt không hỗ trợ định vị GPS");
      return;
    }
    toast.info("Đang lấy toạ độ vị trí hiện tại...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!draft) {
          setDraft({
            name: "Văn phòng của tôi",
            lat,
            lng,
            radius_m: 250,
            active: true,
          });
        } else {
          setDraft({ ...draft, lat, lng });
        }
        toast.success(`Đã lấy toạ độ GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      },
      (err) => {
        toast.error("Không lấy được toạ độ GPS: " + err.message);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSearchLocation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchAddress.trim()) return;
    setIsSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          searchAddress.trim()
        )}&limit=1`
      );
      const data = await res.json();
      if (data && data[0]) {
        const lat = parseFloat(data[0].lat);
        const lng = parseFloat(data[0].lon);
        if (!draft) {
          setDraft({
            name: searchAddress.trim().split(",")[0],
            lat,
            lng,
            radius_m: 250,
            active: true,
          });
        } else {
          setDraft({ ...draft, lat, lng });
        }
        toast.success(`Đã di chuyển tới toạ độ: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      } else {
        toast.error("Không tìm thấy địa điểm này. Vui lòng nhập chi tiết hơn.");
      }
    } catch {
      toast.error("Không thể kết nối dịch vụ bản đồ");
    } finally {
      setIsSearching(false);
    }
  };

  const startNew = () => {
    setTab("zones");
    setDraft({ name: "", lat: zones?.[0]?.lat ?? DEFAULT_CENTER[0], lng: zones?.[0]?.lng ?? DEFAULT_CENTER[1], radius_m: 100, active: true });
  };

  const onSave = () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error("Nhập tên khu vực");
    save.mutate(draft, {
      onSuccess: () => {
        toast.success("Đã lưu khu vực");
        setDraft(null);
      },
      onError: (e) => toast.error(errMsg(e)),
    });
  };

  const onDelete = async (z: Zone) => {
    if (!(await confirm({ title: `Xoá khu vực “${z.name}”?`, body: "Các bản ghi chấm công cũ được giữ nguyên.", danger: true, confirmLabel: "Xoá" }))) return;
    del.mutate(z.id, { onSuccess: () => toast.success("Đã xoá"), onError: (e) => toast.error(errMsg(e)) });
  };

  return (
    <div>
      <PageHeader
        title="Quản lý Chấm công"
        description="Thiết lập khu vực GPS, duyệt chấm công ngoài khu vực và theo dõi báo cáo công nhân viên."
        actions={!draft && <Button variant="primary" className="w-full sm:w-auto" onClick={startNew}><IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />Thêm khu vực</Button>}
      />
      {error && <p className="mb-2 text-sm text-red-600">{errMsg(error)}</p>}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "zones", label: "Khu vực GPS & Bản đồ" },
          { value: "pending", label: "Chờ duyệt", count: pending?.length },
          { value: "report", label: "Báo cáo theo nhân viên" },
        ]}
      />

      {tab === "zones" && (
        <div className="space-y-4">
          <Section
            title={draft ? (draft.id ? "Sửa khu vực" : "Khu vực mới") : "Bản đồ khu vực"}
            description={draft ? "Chạm lên bản đồ, nhập toạ độ hoặc bấm lấy vị trí hiện tại để đặt tâm." : undefined}
          >
            {/* Quick GPS & Address Search Toolbar */}
            <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <form onSubmit={handleSearchLocation} className="flex w-full min-w-0 flex-1 items-center gap-1.5 sm:min-w-[240px]">
                <input
                  type="text"
                  value={searchAddress}
                  onChange={(e) => setSearchAddress(e.target.value)}
                  placeholder="Nhập địa chỉ, toà nhà (ví dụ: Bitexco, Q1, Hà Nội)..."
                  className={`${inputCls} min-w-0 flex-1 py-1.5 text-xs`}
                />
                <Button type="submit" className="shrink-0" disabled={isSearching || !searchAddress.trim()}>
                  {isSearching ? "Đang tìm..." : "Tìm vị trí"}
                </Button>
              </form>

              <button
                type="button"
                onClick={handleGetCurrentLocation}
                className="touch-target-row flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-all motion-reduce:transition-none hover:bg-black active:scale-95 sm:w-auto md:min-h-0"
              >
                <IconMapPin className="h-3.5 w-3.5 shrink-0" />
                <span>Lấy vị trí hiện tại của tôi</span>
              </button>
            </div>

            <ZoneMap zones={zones ?? []} draft={draft} onPick={(lat, lng) => draft && setDraft({ ...draft, lat, lng })} />
            {draft && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600 sm:col-span-2">
                  Tên khu vực
                  <input className={`${inputCls} mt-1`} value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Văn phòng chính" />
                </label>

                {/* Direct Coordinate Editing */}
                <label className="text-xs font-medium text-slate-600">
                  Vĩ độ
                  <input
                    type="number"
                    step="0.00001"
                    className={`${inputCls} mt-1`}
                    value={draft.lat}
                    onChange={(e) => setDraft({ ...draft, lat: parseFloat(e.target.value) || 0 })}
                  />
                </label>
                <label className="text-xs font-medium text-slate-600">
                  Kinh độ
                  <input
                    type="number"
                    step="0.00001"
                    className={`${inputCls} mt-1`}
                    value={draft.lng}
                    onChange={(e) => setDraft({ ...draft, lng: parseFloat(e.target.value) || 0 })}
                  />
                </label>

                <div className="sm:col-span-2">
                  <div className="mb-2 flex flex-col gap-2 text-xs font-medium text-slate-600 sm:flex-row sm:items-center sm:justify-between">
                    <span>Bán kính: <strong className="font-semibold text-slate-900">{draft.radius_m} mét</strong></span>
                    <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                      {[50, 100, 250, 500, 1000].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setDraft({ ...draft, radius_m: r })}
                          className={`touch-target-row shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors motion-reduce:transition-none md:min-h-0 md:px-2 md:py-0.5 md:text-[10px] ${
                            draft.radius_m === r
                              ? "bg-black text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {r}m
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={1000}
                    step={10}
                    value={draft.radius_m}
                    onChange={(e) => setDraft({ ...draft, radius_m: Number(e.target.value) })}
                    className="w-full accent-black cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-2">
                  <Toggle checked={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} label="Đang hoạt động" /> Đang hoạt động
                </div>

                <div className="flex flex-col gap-2 border-t border-slate-100 pt-2 sm:col-span-2 sm:flex-row">
                  <Button variant="primary" className="w-full sm:w-auto" disabled={save.isPending} onClick={onSave}>Lưu khu vực</Button>
                  <Button className="w-full sm:w-auto" onClick={() => setDraft(null)}>Huỷ</Button>
                </div>
              </div>
            )}
          </Section>

          <Section title="Danh sách khu vực">
            {isLoading && <SkeletonRows />}
            {zones && !zones.length && <EmptyState title="Chưa có khu vực" hint="Khi chưa có khu vực, mọi lượt chấm công đều cần ảnh và lý do." />}
            <ul className="divide-y divide-slate-100">
              {zones?.map((z) => (
                <li key={z.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{z.name} {!z.active && <Badge>Tắt</Badge>}</p>
                    <p className="text-xs text-slate-500">Bán kính {z.radius_m} m · {z.lat.toFixed(5)}, {z.lng.toFixed(5)}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" onClick={() => setDraft({ ...z })}>Sửa</Button>
                    <Button variant="ghostDanger" onClick={() => onDelete(z)}>Xoá</Button>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}

      {tab === "pending" && (
        <Section title={`Chờ duyệt${pending?.length ? ` (${pending.length})` : ""}`} description="Lượt chấm công ngoài khu vực kèm ảnh và lý do cần phê duyệt.">
          {pending && !pending.length && <EmptyState title="Không có lượt nào chờ duyệt" />}
          <ul className="divide-y divide-slate-100">
            {pending?.map((r) => <PendingRow key={r.id} r={r} />)}
          </ul>
        </Section>
      )}

      {tab === "report" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">Báo cáo chấm công tổng hợp</h2>
              <p className="text-xs text-slate-500">Tổng hợp ngày công và tỷ lệ tuân thủ của nhân viên theo tháng.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs font-medium text-slate-600">Chọn tháng:</span>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="input-mobile-safe w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-slate-400 sm:w-auto md:h-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Nhân viên có công" value={summaries?.length ?? 0} hint={`Tháng ${month}`} />
            <StatCard label="Tổng ngày công" value={summaries?.reduce((a, s) => a + s.days_worked, 0) ?? 0} hint="Tổng số ngày làm việc" />
            <StatCard label="Ngoài khu vực" value={summaries?.reduce((a, s) => a + s.outside_zone, 0) ?? 0} hint="Cần kiểm tra lý do" />
            <StatCard label="Lượt chờ duyệt" value={summaries?.reduce((a, s) => a + s.pending, 0) ?? 0} hint="Đang chờ xử lý" />
          </div>

          <Section title="Chi tiết từng nhân viên">
            {summariesLoading && <SkeletonRows />}
            {summaries && !summaries.length && (
              <EmptyState title="Chưa có dữ liệu chấm công" hint={`Không có bản ghi nào trong tháng ${month}.`} />
            )}
            {summaries && summaries.length > 0 && (
              <TableShell minWidth={600} cards>
                <thead className="border-b border-slate-200">
                  <tr>
                    <th className={thCls}>Nhân viên</th>
                    <th className={thCls}>Ngày công</th>
                    <th className={thCls}>Ngoài khu vực</th>
                    <th className={thCls}>Chờ duyệt</th>
                    <th className={thCls}>Bị từ chối</th>
                    <th className={`${thCls} text-right`}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.map((s) => (
                    <tr key={s.user_id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                      <td className={`${tdCls} font-semibold text-slate-900`} data-label="Nhân viên">{s.user_name}</td>
                      <td className={`${tdCls} font-medium text-slate-800`} data-label="Ngày công">{s.days_worked} ngày</td>
                      <td className={tdCls} data-label="Ngoài khu vực">
                        {s.outside_zone > 0 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                            {s.outside_zone}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className={tdCls} data-label="Chờ duyệt">
                        {s.pending > 0 ? (
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                            {s.pending}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className={tdCls} data-label="Bị từ chối">
                        {s.rejected > 0 ? (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                            {s.rejected}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className={`${tdCls} text-right`} data-label="">
                        <Button variant="ghost" className="w-full md:w-auto" onClick={() => setInspectEmployee(s)}>
                          Xem chi tiết
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </Section>
        </div>
      )}

      {inspectEmployee && (
        <EmployeeDetailModal
          employee={inspectEmployee}
          month={month}
          onClose={() => setInspectEmployee(null)}
        />
      )}

      {dialog}
    </div>
  );
}
