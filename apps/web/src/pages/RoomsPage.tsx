import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { toast } from "sonner";
import { useState, useId } from "react";
import { MotionConfig, motion } from "framer-motion";
import {
  MeetingRoom,
  useBookRoom,
  useCancelBooking,
  useCreateRoom,
  useDeleteRoom,
  useRoomBookings,
  useRooms,
} from "../lib/rooms";
import { Modal } from "../components/motion";
import { IconRooms, IconUsers, IconCalendar, IconCheck, IconTrash, IconPlus } from "../components/Icons";

/** next_booking is the nearest one, which may be days away; the room is in use only once it has started. */
const bookingTime = (b: { start_time: string; end_time: string }) => {
  const t = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return `${new Date(b.start_time).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }).replace("-", "/")} ${t(b.start_time)} - ${t(b.end_time)}`;
};
const inUse = (r: MeetingRoom) => !!r.next_booking && new Date(r.next_booking.start_time) <= new Date();

export function RoomsPage() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedRoom, setSelectedRoom] = useState<MeetingRoom | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [bookingRoom, setBookingRoom] = useState<MeetingRoom | null>(null);

  const { data: rooms, isLoading } = useRooms({
    status: statusFilter === "all" ? undefined : statusFilter,
  });

  const deleteRoom = useDeleteRoom();
  const can = useCanManage();

  const totalRooms = rooms?.length ?? 0;
  const availableRooms = rooms?.filter((r) => r.status === "available" && !inUse(r)).length ?? 0;
  const occupiedRooms = rooms?.filter(inUse).length ?? 0;
  const totalCapacity = rooms?.reduce((acc, r) => acc + (r.capacity || 0), 0) ?? 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="enter h-full overflow-y-auto bg-slate-50/50 pb-10 safe-bottom-nav">
        {/* LẠC Curved Black Hero Header */}
        <div className="hero rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-black text-white px-4 pt-6 pb-7 sm:px-6 sm:pt-7 sm:pb-8 shadow-xl relative overflow-hidden">
          <div className="max-w-7xl mx-auto relative z-10">
            <div className="hero-top flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="hero-more inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                  <IconRooms className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Quản lý Phòng họp & Không gian</span>
                </div>
                <h1 className="mt-3 text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-white">
                  <span className="sm:hidden">Phòng họp</span><span className="hidden sm:inline">Đặt Phòng Họp & Hội Nghị Doanh Nghiệp</span>
                </h1>
                <p className="hero-more mt-1.5 text-sm text-slate-300 max-w-2xl">
                  Kiểm tra trạng thái thời gian thực, trang thiết bị hội nghị và điều phối lịch họp liền mạch.
                </p>
              </div>

              <div className="hero-act w-full md:w-auto shrink-0">
                {can() && (
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(true)}
                    className="touch-target-row md:min-h-0 w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black text-xs font-bold hover:bg-slate-100 transition-all shadow-md"
                  >
                    <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>Thêm phòng họp</span>
                  </button>
                )}
              </div>
            </div>

            {/* Metric Chips */}
            <div className="hero-stats mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Sẵn sàng</span><span className="hidden sm:inline">Đang sẵn sàng</span></div>
                <div className="mt-1 text-2xl font-bold text-white">{availableRooms}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Đang họp</span><span className="hidden sm:inline">Đang có cuộc họp</span></div>
                <div className="mt-1 text-2xl font-bold text-white">{occupiedRooms}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Sức chứa</span><span className="hidden sm:inline">Tổng sức chứa</span></div>
                <div className="mt-1 text-2xl font-bold text-white">{totalCapacity} chỗ</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Tổng phòng</span><span className="hidden sm:inline">Tổng số phòng</span></div>
                <div className="mt-1 text-2xl font-bold text-white">{totalRooms}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Main Body */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-3 sm:mt-8">
          {/* Filter Controls */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: "all", label: "Tất cả phòng" },
              { id: "available", label: "Đang sẵn sàng" },
              { id: "maintenance", label: "Bảo trì" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`touch-target-row md:min-h-0 shrink-0 whitespace-nowrap px-3.5 py-2 md:py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  statusFilter === tab.id
                    ? "bg-black text-white shadow-sm"
                    : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Rooms Grid */}
          <div className="enter mt-3 grid grid-cols-1 gap-3 sm:mt-6 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-64 bg-white rounded-3xl border border-slate-200 animate-pulse motion-reduce:animate-none" />
              ))
          ) : !rooms || rooms.length === 0 ? (
            <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-dashed border-slate-200 p-8">
              <IconRooms className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có phòng họp nào</p>
              <p className="text-xs text-slate-400 mt-1">{can() ? 'Bấm "Thêm phòng họp" để đăng ký phòng đầu tiên.' : "Quản trị viên chưa thêm phòng nào."}</p>
            </div>
          ) : (
            rooms.map((room) => {
              const isOccupied = inUse(room);
              return (
                <motion.div
                  key={room.id}
                  whileHover={{ y: -3 }}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between group"
                >
                  <div className="p-4 sm:p-6">
                    {/* Top Meta Bar */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        {room.building} · {room.floor}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          isOccupied
                            ? "bg-slate-900 text-white border-slate-700"
                            : room.status === "available"
                            ? "bg-slate-100 text-slate-800 border-slate-200"
                            : "bg-slate-50 text-slate-500 border-slate-200"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isOccupied
                              ? "bg-white animate-pulse"
                              : room.status === "available"
                              ? "bg-black"
                              : "bg-slate-400"
                          }`}
                        />
                        {isOccupied ? "Đang có lịch" : room.status === "available" ? "Sẵn sàng" : "Bảo trì"}
                      </span>
                    </div>

                    {/* Room Name */}
                    <h3 className="mt-1 text-base font-bold sm:mt-3 sm:text-lg text-slate-900 group-hover:text-black transition-colors">
                      {room.name}
                    </h3>

                    {/* Capacity */}
                    <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 font-medium">
                      <IconUsers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>Sức chứa: <strong className="text-slate-800">{room.capacity} người</strong></span>
                    </div>

                    {/* Equipment Chips */}
                    {room.equipment && room.equipment.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {room.equipment.map((eq, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-medium text-slate-700"
                          >
                            <IconCheck className="w-2.5 h-2.5 text-slate-500" />
                            <span>{eq}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Next Booking Info */}
                    {room.next_booking && (
                      <div className="mt-4 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800 space-y-1">
                        <div className="font-bold flex items-center justify-between text-[11px] text-slate-900">
                          <span>Lịch họp đang diễn ra / sắp tới:</span>
                          <span className="font-mono">
                            {bookingTime(room.next_booking)}
                          </span>
                        </div>
                        <div className="truncate font-semibold text-slate-800">{room.next_booking.title}</div>
                        <div className="text-[10px] text-slate-500">Người đặt: {room.next_booking.user_name}</div>
                      </div>
                    )}
                  </div>

                  {/* Actions Footer */}
                  <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBookingRoom(room)}
                      className="touch-target-row md:min-h-0 flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-black hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-sm"
                    >
                      <IconCalendar className="w-3.5 h-3.5 shrink-0" />
                      <span>Đặt phòng</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedRoom(room)}
                      className="touch-target-row md:min-h-0 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-all"
                    >
                      Lịch phòng
                    </button>

                    {can() && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog({ title: `Xoá phòng "${room.name}"?`, confirmLabel: "Xoá", danger: true })) {
                            deleteRoom.mutate(room.id);
                          }
                        }}
                        className="touch-target md:min-h-0 md:min-w-0 p-2 rounded-xl border border-transparent hover:border-slate-200 text-slate-400 hover:text-black transition-all inline-flex items-center justify-center"
                        title="Xoá phòng này"
                        aria-label="Xoá phòng này"
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      </div>

      {/* Booking Modal */}
      {bookingRoom && (
        <BookRoomModal
          room={bookingRoom}
          onClose={() => setBookingRoom(null)}
        />
      )}

      {/* Room Schedule Modal */}
      {selectedRoom && (
        <RoomScheduleModal
          room={selectedRoom}
          onClose={() => setSelectedRoom(null)}
        />
      )}

      {/* Create Room Modal */}
      {showCreateModal && (
        <CreateRoomModal onClose={() => setShowCreateModal(false)} />
      )}
    </div>
    </MotionConfig>
  );
}

// ── Book Room Modal ──────────────────────────────────────────────────────────

function BookRoomModal({
  room,
  onClose,
}: {
  room: MeetingRoom;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [attendeeCount, setAttendeeCount] = useState(4);

  const titleId = useId();
  const descId = useId();
  const startId = useId();
  const endId = useId();
  const countId = useId();

  const bookRoom = useBookRoom();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startTime || !endTime) return;

    bookRoom.mutate(
      {
        roomId: room.id,
        title: title.trim(),
        description: description.trim(),
        start_time: new Date(startTime).toISOString(),
        end_time: new Date(endTime).toISOString(),
        attendee_count: Number(attendeeCount),
      },
      {
        onSuccess: () => {
          toast.success("Đã đặt phòng");
          onClose();
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : String(err));
        },
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Đặt lịch phòng họp"
      description={`${room.name} (${room.building} · ${room.floor} · Tối đa ${room.capacity} người)`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={titleId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tiêu đề cuộc họp *
          </label>
          <input
            id={titleId}
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Họp rà soát tiến độ Sprint 42"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div>
          <label htmlFor={descId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Ghi chú nội dung
          </label>
          <textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mục đích hoặc tài liệu cần chuẩn bị..."
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={startId} className="block text-[11px] font-bold text-slate-500 mb-1">Giờ bắt đầu *</label>
            <input
              id={startId}
              type="datetime-local"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
          <div>
            <label htmlFor={endId} className="block text-[11px] font-bold text-slate-500 mb-1">Giờ kết thúc *</label>
            <input
              id={endId}
              type="datetime-local"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
        </div>

        <div>
          <label htmlFor={countId} className="block text-[11px] font-bold text-slate-500 mb-1">Số lượng người tham dự</label>
          <input
            id={countId}
            type="number"
            min="1"
            max={room.capacity}
            value={attendeeCount}
            onChange={(e) => setAttendeeCount(Number(e.target.value))}
            className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
          />
        </div>

        <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-4 py-2.5 md:py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={bookRoom.isPending}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-5 py-2.5 md:py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all shadow-sm"
          >
            {bookRoom.isPending ? "Đang xử lý..." : "Xác nhận đặt phòng"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Room Schedule Modal ──────────────────────────────────────────────────────

function RoomScheduleModal({
  room,
  onClose,
}: {
  room: MeetingRoom;
  onClose: () => void;
}) {
  const { data: bookings, isLoading } = useRoomBookings(room.id);
  const cancelBooking = useCancelBooking();

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={room.name}
      description="Lịch trình các cuộc họp đã lên lịch"
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-4 py-2.5 md:py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800"
          >
            Đóng
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {isLoading ? (
          <div className="h-24 bg-slate-100 rounded-2xl animate-pulse motion-reduce:animate-none" />
        ) : !bookings || bookings.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8 italic">
            Hiện chưa có cuộc họp nào được đặt cho phòng này.
          </p>
        ) : (
          bookings.map((b) => {
            const start = new Date(b.start_time);
            const end = new Date(b.end_time);

            return (
              <div
                key={b.id}
                className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 break-words">{b.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {start.toLocaleDateString("vi-VN", { weekday: "short", day: "numeric", month: "numeric" })} ·{" "}
                    {start.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} -{" "}
                    {end.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Người đặt: {b.user_name} ({b.attendee_count} người tham dự)
                  </div>
                </div>

                {b.status === "confirmed" && (
                  <button
                    type="button"
                    onClick={() => cancelBooking.mutate({ bookingId: b.id, roomId: room.id })}
                    className="touch-target-row md:min-h-0 w-full sm:w-auto shrink-0 px-3 py-1.5 md:py-1 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-black text-[11px] font-semibold transition-colors"
                  >
                    Huỷ lịch
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}

// ── Create Room Modal ────────────────────────────────────────────────────────

function CreateRoomModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [building, setBuilding] = useState("Trụ sở Chính LẠC");
  const [floor, setFloor] = useState("Tầng 3");
  const [capacity, setCapacity] = useState(10);
  const [equipmentStr, setEquipmentStr] = useState("TV 65 inch, Bảng trắng, Micro họp");

  const nameId = useId();
  const bldId = useId();
  const floorId = useId();
  const capId = useId();
  const eqId = useId();

  const createRoom = useCreateRoom();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const equipment = equipmentStr
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    createRoom.mutate(
      {
        name: name.trim(),
        building: building.trim(),
        floor: floor.trim(),
        capacity: Number(capacity),
        equipment,
      },
      {
        onSuccess: () => onClose(),
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Thêm phòng họp mới"
      description="Khai báo tài nguyên phòng họp vật lý và trang thiết bị đi kèm."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={nameId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tên phòng họp *
          </label>
          <input
            id={nameId}
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Phòng Hội thảo An Dương Vương"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={bldId} className="block text-[11px] font-bold text-slate-500 mb-1">Tòa nhà / Cơ sở</label>
            <input
              id={bldId}
              type="text"
              value={building}
              onChange={(e) => setBuilding(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
          <div>
            <label htmlFor={floorId} className="block text-[11px] font-bold text-slate-500 mb-1">Tầng lầu</label>
            <input
              id={floorId}
              type="text"
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
        </div>

        <div>
          <label htmlFor={capId} className="block text-[11px] font-bold text-slate-500 mb-1">Sức chứa tối đa (người)</label>
          <input
            id={capId}
            type="number"
            min="2"
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
          />
        </div>

        <div>
          <label htmlFor={eqId} className="block text-[11px] font-bold text-slate-500 mb-1">
            Trang thiết bị (phân tách bởi dấu phẩy)
          </label>
          <input
            id={eqId}
            type="text"
            value={equipmentStr}
            onChange={(e) => setEquipmentStr(e.target.value)}
            placeholder="TV 65 inch, Micro họp, Bảng kính"
            className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
          />
        </div>

        <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-4 py-2.5 md:py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createRoom.isPending}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-5 py-2.5 md:py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all shadow-sm"
          >
            {createRoom.isPending ? "Đang tạo..." : "Lưu phòng họp"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
