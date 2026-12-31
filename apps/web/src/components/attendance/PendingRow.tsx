import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { photoUrl, useReview, type AttendanceRecord } from "../../lib/attendance";
import { Badge, Button, errMsg, fmtDateTime } from "../admin/ui";

// A clock-in or out made outside every zone, waiting for a reviewer.
export function PendingRow({ r }: { r: AttendanceRecord }) {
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
    <div className="flex flex-col gap-3 py-3 sm:flex-row">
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
    </div>
  );
}
