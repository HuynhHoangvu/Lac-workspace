import { useCallback, useEffect, useRef, useState } from "react";
import {
  LocalParticipant,
  LocalTrackPublication,
  Participant,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { Link, useSearchParams } from "react-router-dom";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { Meeting, useCreateMeeting, useMeetingToken, useMeetings } from "../lib/meetings";
import { IconMeetings, IconPlus, IconMic, IconMicOff, IconVideoOff, IconScreenShare, IconLogout } from "../components/Icons";

function ParticipantTile({
  participant,
  isLocal,
}: {
  participant: Participant;
  isLocal: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const attachAll = () => {
      const videoPub = Array.from(participant.trackPublications.values()).find(
        (p) => p.kind === Track.Kind.Video && p.track,
      ) as LocalTrackPublication | RemoteTrackPublication | undefined;
      const audioPub = Array.from(participant.trackPublications.values()).find(
        (p) => p.kind === Track.Kind.Audio && p.track,
      ) as LocalTrackPublication | RemoteTrackPublication | undefined;

      if (videoPub?.track && videoRef.current) {
        videoPub.track.attach(videoRef.current);
      }
      if (!isLocal && audioPub?.track && audioRef.current) {
        audioPub.track.attach(audioRef.current);
      }
    };

    attachAll();
    participant.on("trackSubscribed", attachAll);
    participant.on("trackMuted", attachAll);
    participant.on("trackUnmuted", attachAll);
    participant.on("localTrackPublished", attachAll);
    return () => {
      participant.off("trackSubscribed", attachAll);
      participant.off("trackMuted", attachAll);
      participant.off("trackUnmuted", attachAll);
      participant.off("localTrackPublished", attachAll);
    };
  }, [participant, isLocal]);

  return (
    <div className="relative aspect-video overflow-hidden rounded-lg bg-gray-900">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className="h-full w-full object-cover"
      />
      {!isLocal && <audio ref={audioRef} autoPlay />}
      <div className="absolute bottom-1 left-2 rounded bg-black/50 px-2 py-0.5 text-xs text-white">
        {participant.name || participant.identity} {isLocal ? "(bạn)" : ""}
      </div>
    </div>
  );
}

function MeetingRoom({ meeting, onLeave }: { meeting: Meeting; onLeave: () => void }) {
  const tokenMut = useMeetingToken();
  const [room, setRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let activeRoom: Room | null = null;

    (async () => {
      try {
        const tok = await tokenMut.mutateAsync(meeting.id);
        if (cancelled) return;
        const r = new Room();
        activeRoom = r;

        const refresh = () => {
          if (cancelled) return;
          setParticipants([r.localParticipant, ...Array.from(r.remoteParticipants.values())]);
        };

        r.on(RoomEvent.ParticipantConnected, refresh);
        r.on(RoomEvent.ParticipantDisconnected, refresh);
        r.on(RoomEvent.TrackSubscribed, refresh);
        r.on(RoomEvent.TrackUnsubscribed, refresh);
        r.on(RoomEvent.LocalTrackPublished, refresh);
        r.on(RoomEvent.LocalTrackUnpublished, refresh);

        await r.connect(tok.url, tok.token);
        await r.localParticipant.setMicrophoneEnabled(true);
        await r.localParticipant.setCameraEnabled(true);
        if (cancelled) {
          await r.disconnect();
          return;
        }
        setRoom(r);
        refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không vào được cuộc họp");
      }
    })();

    return () => {
      cancelled = true;
      activeRoom?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meeting.id]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    const next = !micOn;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicOn(next);
  }, [room, micOn]);

  const toggleCam = useCallback(async () => {
    if (!room) return;
    const next = !camOn;
    await room.localParticipant.setCameraEnabled(next);
    setCamOn(next);
  }, [room, camOn]);

  const toggleScreenShare = useCallback(async () => {
    if (!room) return;
    const next = !sharingScreen;
    try {
      await room.localParticipant.setScreenShareEnabled(next);
      setSharingScreen(next);
    } catch {
      // user cancelled the share picker — no-op
    }
  }, [room, sharingScreen]);

  const leave = useCallback(() => {
    room?.disconnect();
    onLeave();
  }, [room, onLeave]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center safe-bottom-nav">
        <p className="text-sm text-red-600">{error}</p>
        <button
          type="button"
          onClick={onLeave}
          className="touch-target-row rounded-md border border-gray-300 px-4 py-1.5 text-sm hover:bg-gray-50 md:min-h-0"
        >
          Quay lại
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 p-4 safe-bottom-nav">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-lg font-semibold">{meeting.title}</h2>
        <button
          type="button"
          onClick={leave}
          className="touch-target-row inline-flex shrink-0 items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-red-700 md:min-h-0"
        >
          <IconLogout className="h-4 w-4" />
          Rời phòng
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
        {participants.length === 0 && (
          <p className="text-sm text-gray-500">Đang kết nối…</p>
        )}
        {participants.map((p) => (
          <ParticipantTile
            key={p.sid || p.identity}
            participant={p}
            isLocal={p instanceof LocalParticipant}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-gray-200 pt-3 sm:gap-3">
        <button
          type="button"
          onClick={toggleMic}
          className={`touch-target-row inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium md:min-h-0 ${
            micOn ? "bg-gray-100 text-gray-800" : "bg-gray-800 text-white"
          }`}
        >
          {micOn ? <IconMic className="h-4 w-4" /> : <IconMicOff className="h-4 w-4" />}
          {micOn ? "Đang bật mic" : "Đã tắt mic"}
        </button>
        <button
          type="button"
          onClick={toggleCam}
          className={`touch-target-row inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium md:min-h-0 ${
            camOn ? "bg-gray-100 text-gray-800" : "bg-gray-800 text-white"
          }`}
        >
          {camOn ? <IconMeetings className="h-4 w-4" /> : <IconVideoOff className="h-4 w-4" />}
          {camOn ? "Đang bật camera" : "Đã tắt camera"}
        </button>
        <button
          type="button"
          onClick={toggleScreenShare}
          className={`touch-target-row inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium md:min-h-0 ${
            sharingScreen ? "bg-slate-900 text-white" : "bg-gray-100 text-gray-800"
          }`}
        >
          <IconScreenShare className="h-4 w-4" />
          {sharingScreen ? "Dừng chia sẻ" : "Chia sẻ màn hình"}
        </button>
      </div>
    </div>
  );
}

export function MeetingsPage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data: meetings, isLoading } = useMeetings(ws);
  const createMeeting = useCreateMeeting(ws);
  const [activeMeeting, setActiveMeeting] = useState<Meeting | null>(null);
  // Deep link from Calendar: /meetings?room=<meetingId> joins that room.
  const [params, setParams] = useSearchParams();
  const roomParam = params.get("room");
  useEffect(() => {
    if (!roomParam || !meetings) return;
    const m = meetings.find((x) => x.id === roomParam);
    if (m) setActiveMeeting(m);
    setParams({}, { replace: true });
  }, [roomParam, meetings, setParams]);
  const [title, setTitle] = useState("");

  if (activeMeeting) {
    return <MeetingRoom meeting={activeMeeting} onLeave={() => setActiveMeeting(null)} />;
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 safe-bottom-nav">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Cuộc họp</h2>
      </div>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault();
          const m = await createMeeting.mutateAsync(title || "Cuộc họp");
          setTitle("");
          setActiveMeeting(m);
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tên cuộc họp"
          className="input-mobile-safe flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm md:h-10"
        />
        <button
          type="submit"
          disabled={createMeeting.isPending}
          className="touch-target-row w-full rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
        >
          <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
          Cuộc họp mới
        </button>
      </form>

      <div className="flex-1 overflow-auto rounded-lg border border-gray-200">
        {isLoading && (
          <div className="space-y-2 p-3">
            <div className="skeleton skeleton-row" />
            <div className="skeleton skeleton-row" />
            <div className="skeleton skeleton-row" />
          </div>
        )}
        {!isLoading && (meetings ?? []).length === 0 && (
          <div className="reveal flex flex-col items-center gap-2 p-10 text-center">
            <IconMeetings className="h-10 w-10 text-gray-300" />
            <p className="text-sm font-medium text-gray-500">Chưa có cuộc họp nào.</p>
            <p className="text-xs text-gray-400">Đặt tên rồi bấm "Cuộc họp mới" để bắt đầu.</p>
          </div>
        )}
        {!isLoading && (meetings ?? []).length > 0 && (
          <ul className="divide-y divide-gray-100">
            {(meetings ?? []).map((m, i) => (
              <li
                key={m.id}
                className="reveal-item flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                style={{ animationDelay: `${Math.min(i, 8) * 0.05}s` }}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.title}</p>
                  <p className="text-xs text-gray-500">
                    {{ SCHEDULED: "Đã lên lịch", ACTIVE: "Đang mở", ENDED: "Đã kết thúc" }[m.status]} · {new Date(m.created_at).toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/minutes?meeting_id=${m.id}`}
                    className="press touch-target-row inline-flex flex-1 items-center justify-center rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors motion-reduce:transition-none hover:bg-gray-50 sm:flex-initial md:min-h-0"
                  >
                    Biên bản AI
                  </Link>
                  <button
                    type="button"
                    onClick={() => setActiveMeeting(m)}
                    className="press touch-target-row flex-1 rounded-md bg-black px-3 py-1.5 text-xs font-medium text-white transition-colors motion-reduce:transition-none hover:bg-gray-800 sm:flex-initial md:min-h-0"
                  >
                    Tham gia
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
