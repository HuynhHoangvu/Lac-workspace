// "Cuộc họp": the meeting view of the calendar. A meeting is a calendar event with a video room;
// this page lists them (on now, later today, upcoming, done), starts or books one, and runs the
// waiting screen and the room.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DisconnectReason,
  LocalTrackPublication,
  Participant,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { Link, useSearchParams } from "react-router-dom";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useAuth } from "../lib/auth";
import { useOccurrences, type Occurrence } from "../lib/calendar";
import { useHostAction, useMeetingRoom, useMeetingRules, useMeetingToken, useRaiseHand, openRoom, type HostAction, type MeetingToken } from "../lib/meetings";
import { DEVICES, PeerRoom } from "../lib/peerRoom";
import { HostPanel } from "../components/meetings/HostPanel";
import { useMembers } from "../lib/workspaceAdmin";
import { EventForm } from "../components/calendar/EventModals";
import { addDays, fmtDayLong, fmtTime, sameDay, startOfDay } from "../components/calendar/dates";
import { errMsg } from "../components/admin/ui";
import { IconHand, IconUsers, IconMeetings, IconPlus, IconMic, IconMicOff, IconVideoOff, IconScreenShare, IconLogout } from "../components/Icons";
import { toast } from "sonner";

type Active = { id: string; title: string };
type PeerLink = "ok" | "connecting" | "failed";
type Join = { mic: boolean; cam: boolean; tok: MeetingToken; media?: Promise<MediaStream | undefined> };

const pill = (on: boolean) =>
  `touch-target-row inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium md:min-h-0 ${
    on ? "bg-gray-100 text-gray-800" : "bg-gray-800 text-white"
  }`;

function ParticipantTile({
  participant,
  isLocal,
  hand,
}: {
  participant: Participant;
  isLocal: boolean;
  hand?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [shows, setShows] = useState<"" | "camera" | "screen">("");
  const { link } = participant as { link?: PeerLink }; // built-in video only

  useEffect(() => {
    const attachAll = () => {
      const pubs = Array.from(participant.trackPublications.values()) as (LocalTrackPublication | RemoteTrackPublication)[];
      // A shared screen matters more than the face of the one sharing it.
      const live = (source: Track.Source) => pubs.find((p) => p.source === source && p.track && !p.isMuted);
      const screen = live(Track.Source.ScreenShare);
      const videoPub = screen ?? live(Track.Source.Camera);
      const audioPub = pubs.find((p) => p.kind === Track.Kind.Audio && p.track);
      if (videoPub?.track && videoRef.current) videoPub.track.attach(videoRef.current);
      setShows(screen ? "screen" : videoPub ? "camera" : "");
      if (!isLocal && audioPub?.track && audioRef.current) audioPub.track.attach(audioRef.current);
    };
    attachAll();
    const events = ["trackSubscribed", "trackUnsubscribed", "trackMuted", "trackUnmuted", "localTrackPublished", "localTrackUnpublished"] as const;
    events.forEach((e) => participant.on(e, attachAll));
    return () => events.forEach((e) => void participant.off(e, attachAll));
  }, [participant, isLocal]);

  return (
    <div className={`relative aspect-video overflow-hidden rounded-lg bg-gray-900 ${participant.isSpeaking ? "ring-2 ring-emerald-400" : ""}`}>
      <video ref={videoRef} autoPlay playsInline muted={isLocal} className={`h-full w-full ${shows === "screen" ? "object-contain" : "object-cover"} ${shows ? "" : "invisible"}`} />
      {!shows && <span className="absolute inset-0 flex items-center justify-center text-3xl font-light text-gray-400">{(participant.name || "?").split(" · ")[0].split(" ").pop()?.[0]}</span>}
      {(link === "connecting" || link === "failed") && (
        <span role="status" className="absolute inset-x-2 top-2 rounded bg-black/70 px-2 py-1 text-center text-xs text-white">
          {link === "failed" ? "Mạng của một trong hai bên chặn kết nối. Thử đổi Wi-Fi hoặc 4G." : "Đang nối…"}
        </span>
      )}
      {hand && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-1 text-xs font-semibold text-black"><IconHand className="h-3.5 w-3.5" /> Giơ tay</span>}
      {!isLocal && <audio ref={audioRef} autoPlay />}
      <div className="absolute bottom-1 left-2 max-w-[70%] truncate rounded bg-black/50 px-2 py-0.5 text-xs text-white">
        {participant.name || participant.identity} {isLocal ? "(bạn)" : ""}
      </div>
    </div>
  );
}

// Waiting screen: try the camera and mic, choose them on or off, see who is already inside.
function Lobby({ meeting, onJoin, onBack }: { meeting: Active; onJoin: (j: Join) => void; onBack: () => void }) {
  const info = useMeetingRoom(meeting.id);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [deviceErr, setDeviceErr] = useState(false);

  const media = useRef<Promise<MediaStream | undefined>>();
  const kept = useRef(false); // the room goes on with these tracks

  useEffect(() => {
    let cancelled = false;
    const opening = navigator.mediaDevices?.getUserMedia(DEVICES).catch(() => void setDeviceErr(true));
    media.current = opening as Promise<MediaStream | undefined> | undefined;
    void media.current?.then((ms) => ms && !cancelled && setStream(ms));
    return () => {
      cancelled = true;
      if (!kept.current) void media.current?.then((ms) => ms?.getTracks().forEach((t) => t.stop()));
    };
  }, []);
  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
    stream?.getVideoTracks().forEach((t) => (t.enabled = cam));
    stream?.getAudioTracks().forEach((t) => (t.enabled = mic));
  }, [stream, cam, mic]);

  const { mutate: askToken, isPending } = useMeetingToken();
  const [waiting, setWaiting] = useState(false);
  const [refused, setRefused] = useState("");
  const ask = () =>
    askToken(meeting.id, {
      onSuccess: (tok) => {
        if (tok.waiting) return setWaiting(true);
        kept.current = tok.built_in;
        const off = (ms?: MediaStream) => ms?.getTracks().forEach((t) => (!tok.built_in || !(t.kind === "audio" ? mic : cam)) && t.stop());
        off(stream ?? undefined); // LiveKit opens its own tracks; the built-in room keeps the ones that are on
        if (!stream) void media.current?.then(off);
        onJoin({ mic, cam, tok, media: tok.built_in ? media.current : undefined });
      },
      onError: (e) => {
        setWaiting(false);
        setRefused(errMsg(e));
      },
    });
  // Knocking goes on while the screen is open: that is also how the host sees I am still here.
  const knock = useRef(ask);
  knock.current = ask;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => knock.current(), 3000);
    return () => clearInterval(t);
  }, [waiting]);
  const listening = info.data?.can_speak === false;
  const inside = info.data?.participants ?? [];

  if (info.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center safe-bottom-nav">
        <p className="text-sm text-red-600">{errMsg(info.error)}</p>
        <button type="button" onClick={onBack} className="touch-target-row rounded-md border border-gray-300 px-4 py-1.5 text-sm hover:bg-gray-50 md:min-h-0">
          Quay lại
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-xl flex-col gap-4 overflow-y-auto p-4 safe-bottom-nav">
      <h2 className="truncate text-lg font-semibold">{info.data?.title ?? meeting.title}</h2>
      <div className="relative aspect-video overflow-hidden rounded-lg bg-gray-900">
        <video ref={videoRef} autoPlay playsInline muted className={`h-full w-full object-cover ${cam ? "" : "invisible"}`} />
        {(!cam || deviceErr) && (
          <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-gray-300">
            {deviceErr ? "Không mở được camera hoặc mic. Bạn vẫn vào họp được." : "Camera đang tắt"}
          </p>
        )}
      </div>
      {listening && <p className="text-center text-sm text-gray-600">Cuộc họp chỉ nghe. Vào phòng rồi giơ tay khi muốn nói.</p>}
      <div className={`flex flex-wrap justify-center gap-2 ${listening ? "hidden" : ""}`}>
        <button type="button" aria-pressed={mic} onClick={() => setMic(!mic)} className={pill(mic)}>
          {mic ? <IconMic className="h-4 w-4" /> : <IconMicOff className="h-4 w-4" />}
          {mic ? "Mic bật" : "Mic tắt"}
        </button>
        <button type="button" aria-pressed={cam} onClick={() => setCam(!cam)} className={pill(cam)}>
          {cam ? <IconMeetings className="h-4 w-4" /> : <IconVideoOff className="h-4 w-4" />}
          {cam ? "Camera bật" : "Camera tắt"}
        </button>
      </div>
      <p className="text-center text-sm text-gray-600">
        {info.isLoading
          ? "Đang xem ai đã vào…"
          : inside.length === 0
            ? "Chưa có ai trong phòng."
            : `Đang trong phòng: ${inside.map((p) => p.name || p.identity).join(", ")}`}
      </p>
      {refused && <p role="alert" className="text-center text-sm font-medium text-red-600">{refused}</p>}
      {waiting && <p role="status" className="text-center text-sm font-medium text-gray-900">{inside.some((p) => p.role) ? "Đang chờ chủ trì cho bạn vào." : "Chủ trì chưa vào phòng. Bạn cứ để màn hình này mở."}</p>}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <button type="button" disabled={waiting || isPending} onClick={() => { setRefused(""); ask(); }} className="disabled:opacity-60 touch-target-row flex-1 rounded-md bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-black md:min-h-0">
          {waiting ? "Đang chờ…" : info.data?.waiting_room && !info.data.is_host ? "Xin vào họp" : "Vào họp"}
        </button>
        <button type="button" onClick={onBack} className="touch-target-row flex-1 rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 md:min-h-0">
          Quay lại
        </button>
      </div>
    </div>
  );
}

const SCREEN_SHARE = 3; // TrackSource.SCREEN_SHARE of the LiveKit protocol

/** Tries twice: a camera or mic another tab or the waiting screen has just let go of may need a moment. */
const openDevice = (start: () => Promise<unknown>) =>
  start().catch(() => new Promise((done) => setTimeout(done, 800)).then(start));

function MeetingRoom({ meeting, join, onLeave }: { meeting: Active; join: Join; onLeave: () => void }) {
  const { me } = useAuth();
  const info = useMeetingRoom(meeting.id);
  const hostAct = useHostAction();
  const rules = useMeetingRules(meeting.id);
  const raise = useRaiseHand(meeting.id);
  const [panel, setPanel] = useState(false);
  const [may, setMay] = useState({ speak: true, share: true });
  const [room, setRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [micOn, setMicOn] = useState(join.mic);
  const [camOn, setCamOn] = useState(join.cam);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isHost = !!info.data?.is_host;

  useEffect(() => {
    let cancelled = false;
    let activeRoom: Room | null = null;
    (async () => {
      try {
        const tok = join.tok;
        const r = tok.built_in ? (new PeerRoom(meeting.id, tok, join.media) as unknown as Room) : new Room({ adaptiveStream: true, dynacast: true });
        activeRoom = r;
        const refresh = () => {
          if (cancelled) return;
          setParticipants([r.localParticipant, ...Array.from(r.remoteParticipants.values())]);
        };
        for (const ev of [
          RoomEvent.ParticipantConnected,
          RoomEvent.ParticipantDisconnected,
          RoomEvent.TrackSubscribed,
          RoomEvent.TrackUnsubscribed,
          RoomEvent.LocalTrackPublished,
          RoomEvent.LocalTrackUnpublished,
          RoomEvent.ActiveSpeakersChanged,
        ])
          r.on(ev, refresh);
        // The host muted me: keep the button honest.
        r.on(RoomEvent.TrackMuted, (pub, p) => {
          if (p.isLocal && pub.kind === Track.Kind.Audio) setMicOn(false);
        });
        // The video server decides what I may send; the buttons follow it.
        const rights = () => {
          const p = r.localParticipant.permissions;
          const speak = p?.canPublish !== false;
          const src = p?.canPublishSources ?? [];
          return { speak, share: speak && (!src.length || src.includes(SCREEN_SHARE)) };
        };
        r.on(RoomEvent.ParticipantPermissionsChanged, (_old, p) => {
          if (cancelled || !p.isLocal) return;
          const now = rights();
          setMay((was) => {
            if (!was.speak && now.speak) toast("Bạn được nói rồi", { id: "floor", description: "Bấm nút mic để bật." });
            if (was.speak && !now.speak) toast("Cuộc họp đang ở chế độ chỉ nghe", { id: "floor" });
            return now;
          });
        });
        // Also when the host takes the floor back, or the browser's own "stop sharing" is used.
        r.on(RoomEvent.LocalTrackUnpublished, (pub) => {
          if (pub.source === Track.Source.Microphone) setMicOn(false);
          if (pub.source === Track.Source.Camera) setCamOn(false);
          if (pub.source === Track.Source.ScreenShare) setSharingScreen(false);
        });
        r.on(RoomEvent.LocalTrackPublished, (pub) => {
          if (pub.source === Track.Source.Microphone) setMicOn(true);
          if (pub.source === Track.Source.Camera) setCamOn(true);
        });
        r.on(RoomEvent.Disconnected, (reason) => {
          if (cancelled) return;
          if (reason === DisconnectReason.ROOM_DELETED) toast.info("Người chủ trì đã kết thúc cuộc họp");
          if (reason === DisconnectReason.PARTICIPANT_REMOVED) toast.info("Bạn đã được mời ra khỏi phòng");
          if (reason === DisconnectReason.DUPLICATE_IDENTITY) toast.info("Bạn vừa vào phòng này từ một nơi khác");
          if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.PARTICIPANT_REMOVED || reason === DisconnectReason.DUPLICATE_IDENTITY) onLeave();
        });
        await r.connect(tok.url, tok.token);
        const first = rights();
        setMay(first);
        if (!first.speak) {
          setMicOn(false);
          setCamOn(false);
        }
        if (join.mic && first.speak)
          await openDevice(() => r.localParticipant.setMicrophoneEnabled(true)).catch(() => {
            setMicOn(false);
            toast.error("Không mở được mic", { description: "Bấm nút mic để thử lại." });
          });
        if (join.cam && first.speak)
          await openDevice(() => r.localParticipant.setCameraEnabled(true)).catch(() => {
            setCamOn(false);
            toast.error("Không mở được camera", { description: "Bấm nút camera để thử lại." });
          });
        if (cancelled) {
          await r.disconnect();
          return;
        }
        setRoom(r);
        refresh();
      } catch (e) {
        setError(errMsg(e) || "Không vào được cuộc họp");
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
    try {
      await openDevice(() => room.localParticipant.setMicrophoneEnabled(!micOn));
      setMicOn(!micOn);
    } catch {
      toast.error("Không mở được mic", { description: "Bấm nút mic để thử lại." });
    }
  }, [room, micOn]);

  const toggleCam = useCallback(async () => {
    if (!room) return;
    try {
      await openDevice(() => room.localParticipant.setCameraEnabled(!camOn));
      setCamOn(!camOn);
    } catch {
      toast.error("Không mở được camera", { description: "Bấm nút camera để thử lại." });
    }
  }, [room, camOn]);

  const toggleScreenShare = useCallback(async () => {
    if (!room) return;
    try {
      await room.localParticipant.setScreenShareEnabled(!sharingScreen);
      setSharingScreen(!sharingScreen);
    } catch {
      // user cancelled the share picker
    }
  }, [room, sharingScreen]);

  const leave = useCallback(() => {
    room?.disconnect();
    onLeave();
  }, [room, onLeave]);

  const act = (action: HostAction, identity?: string, done?: string) =>
    hostAct.mutate(
      { id: meeting.id, action, identity },
      { onSuccess: () => done && toast.success(done), onError: (e) => toast.error(errMsg(e)) },
    );

  // A host hears about each knock and each raised hand once, with the answer on the note itself.
  const seen = useRef(new Set<string>());
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    if (!info.data?.is_host) return;
    const now = new Map<string, () => void>();
    for (const p of info.data.waiting)
      now.set(`wait-${p.identity}`, () => toast(`${p.name.split(" · ")[0]} đang chờ vào`, { id: `wait-${p.identity}`, duration: 20_000, action: { label: "Cho vào", onClick: () => actRef.current("admit", p.identity) } }));
    for (const p of info.data.participants)
      if (p.hand) now.set(`hand-${p.identity}`, () => toast(`${p.name.split(" · ")[0]} giơ tay`, { id: `hand-${p.identity}`, duration: 20_000, action: { label: "Cho nói", onClick: () => actRef.current("allow-speak", p.identity) } }));
    now.forEach((show, id) => !seen.current.has(id) && show());
    seen.current.forEach((id) => !now.has(id) && toast.dismiss(id));
    seen.current = new Set(now.keys());
  }, [info.data]);
  useEffect(() => () => seen.current.forEach((id) => toast.dismiss(id)), []);
  useEffect(() => {
    openRoom.id = meeting.id;
    toast.dismiss(`/meetings?room=${meeting.id}`);
    return () => void delete openRoom.id;
  }, [meeting.id]);
  const calls = (info.data?.waiting.length ?? 0) + (info.data?.participants.filter((p) => p.hand).length ?? 0);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center safe-bottom-nav">
        <p className="text-sm text-red-600">{error}</p>
        <button type="button" onClick={onLeave} className="touch-target-row rounded-md border border-gray-300 px-4 py-1.5 text-sm hover:bg-gray-50 md:min-h-0">
          Quay lại
        </button>
      </div>
    );
  }

  return (
    <div className="enter flex h-full flex-col gap-4 overflow-y-auto p-4 safe-bottom-nav">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-lg font-semibold">{info.data?.title ?? meeting.title}</h2>
        <div className="flex shrink-0 flex-wrap gap-2">
          {isHost && (
            <button type="button" aria-expanded={panel} onClick={() => setPanel(!panel)} className="touch-target-row relative inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 md:min-h-0">
              <IconUsers className="h-4 w-4" />
              Quản lý
              {calls > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-semibold tabular-nums text-white">{calls}</span>}
            </button>
          )}
          {isHost && (
            <button
              type="button"
              onClick={() => act("end")}
              disabled={hostAct.isPending}
              className="touch-target-row rounded-md border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 md:min-h-0"
            >
              Kết thúc<span className="hidden sm:inline"> cho mọi người</span>
            </button>
          )}
          <button
            type="button"
            onClick={leave}
            className="touch-target-row inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-red-700 md:min-h-0"
          >
            <IconLogout className="h-4 w-4" />
            Rời phòng
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-start gap-4">
      <div className={`grid min-w-0 flex-1 content-start gap-2 sm:grid-cols-2 sm:gap-3 ${participants.length > 2 ? "grid-cols-2" : "grid-cols-1"} ${panel ? "" : "lg:grid-cols-3"}`}>
        {participants.length === 0 && <p className="text-sm text-gray-500">Đang kết nối…</p>}
        {participants.map((p) => {
          const local = p.isLocal;
          return (
            <ParticipantTile
              key={p.sid || p.identity}
              participant={p}
              isLocal={local}
              hand={info.data?.participants.some((x) => x.identity === p.identity && x.hand)}
            />
          );
        })}
      </div>
      {isHost && panel && info.data && (
        <HostPanel
          info={info.data}
          meId={me?.id}
          busy={hostAct.isPending || rules.isPending}
          act={act}
          setRules={(v) => rules.mutate(v, { onError: (e) => toast.error(errMsg(e)) })}
          onClose={() => setPanel(false)}
        />
      )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-gray-200 pt-3 sm:gap-3">
        {!may.speak && (
          <button type="button" aria-pressed={!!info.data?.hand} disabled={raise.isPending} onClick={() => raise.mutate(!info.data?.hand, { onError: (e) => toast.error(errMsg(e)) })} className={pill(!info.data?.hand)}>
            <IconHand className="h-4 w-4" />
            {info.data?.hand ? "Bỏ tay xuống" : "Giơ tay xin nói"}
          </button>
        )}
        {may.speak && <>
        <button type="button" onClick={toggleMic} className={pill(micOn)}>
          {micOn ? <IconMic className="h-4 w-4" /> : <IconMicOff className="h-4 w-4" />}
          {micOn ? "Đang bật mic" : "Đã tắt mic"}
        </button>
        <button type="button" onClick={toggleCam} className={pill(camOn)}>
          {camOn ? <IconMeetings className="h-4 w-4" /> : <IconVideoOff className="h-4 w-4" />}
          {camOn ? "Đang bật camera" : "Đã tắt camera"}
        </button>
        </>}
        {/* Phones only watch a shared screen; sharing needs a desktop browser. */}
        {may.share && <button type="button" onClick={toggleScreenShare} className={`${pill(!sharingScreen)} max-md:hidden`}>
          <IconScreenShare className="h-4 w-4" />
          {sharingScreen ? "Dừng chia sẻ" : "Chia sẻ màn hình"}
        </button>}
      </div>
    </div>
  );
}

function MeetingRow({ o, done, onJoin }: { o: Occurrence; done?: boolean; onJoin: () => void }) {
  const s = new Date(o.start);
  const e = new Date(o.end);
  return (
    <li className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{o.title}</p>
        <p className="text-xs text-gray-500">
          {fmtDayLong(s)} · {o.all_day ? "Cả ngày" : `${fmtTime(s)} – ${fmtTime(e)}`}
          {o.room_name && ` · ${o.room_name}`}
          {o.company_wide && " · Toàn công ty"}
        </p>
      </div>
      {done ? (
        <Link
          to={`/minutes?meeting_id=${o.meeting_id}`}
          className="touch-target-row inline-flex shrink-0 items-center justify-center rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 md:min-h-0"
        >
          Biên bản
        </Link>
      ) : (
        <button
          type="button"
          onClick={onJoin}
          className="touch-target-row shrink-0 rounded-md bg-black px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 md:min-h-0"
        >
          Vào họp
        </button>
      )}
    </li>
  );
}

export function MeetingsPage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { me } = useAuth();
  const { data: members = [] } = useMembers(ws);
  const [now] = useState(() => new Date());
  const occ = useOccurrences(addDays(startOfDay(now), -14), addDays(startOfDay(now), 31));
  const [active, setActive] = useState<Active | null>(null);
  const [joined, setJoined] = useState<Join | null>(null);
  const [form, setForm] = useState<"now" | "later" | null>(null);

  // Deep link from Calendar and notifications: /meetings?room=<meetingId> opens the waiting screen.
  const [params, setParams] = useSearchParams();
  const roomParam = params.get("room");
  useEffect(() => {
    if (!roomParam) return;
    if (roomParam !== openRoom.id) setJoined(null); // another room needs its own way in
    const o = occ.data?.find((x) => x.meeting_id === roomParam);
    setActive({ id: roomParam, title: o?.title ?? "Cuộc họp" });
    setParams({}, { replace: true });
  }, [roomParam, occ.data, setParams]);

  const groups = useMemo(() => {
    const list = (occ.data ?? []).filter((o) => o.meeting_id && o.my_rsvp !== "declined");
    const t = Date.now();
    const live = list.filter((o) => new Date(o.start).getTime() <= t && new Date(o.end).getTime() > t);
    const later = list.filter((o) => new Date(o.start).getTime() > t);
    return [
      { name: "Đang diễn ra", items: live },
      { name: "Hôm nay", items: later.filter((o) => sameDay(new Date(o.start), now)) },
      { name: "Sắp tới", items: later.filter((o) => !sameDay(new Date(o.start), now)) },
      { name: "Đã xong", items: list.filter((o) => new Date(o.end).getTime() <= t).reverse(), done: true },
    ];
  }, [occ.data, now]);

  const close = () => {
    setActive(null);
    setJoined(null);
  };
  if (active && joined) return <MeetingRoom meeting={active} join={joined} onLeave={close} />;
  if (active) return <Lobby meeting={active} onJoin={setJoined} onBack={close} />;

  const empty = !occ.isLoading && groups.every((g) => g.items.length === 0);
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 safe-bottom-nav">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold">Cuộc họp</h2>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setForm("now")}
            className="touch-target-row flex-1 rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 sm:flex-initial md:min-h-0"
          >
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Họp ngay
          </button>
          <button
            type="button"
            onClick={() => setForm("later")}
            className="touch-target-row flex-1 rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:flex-initial md:min-h-0"
          >
            Đặt lịch
          </button>
        </div>
      </div>

      {occ.isLoading && (
        <div className="space-y-2">
          <div className="skeleton skeleton-row" />
          <div className="skeleton skeleton-row" />
          <div className="skeleton skeleton-row" />
        </div>
      )}
      {occ.isError && (
        <div className="flex flex-col items-center gap-2 p-6 text-center">
          <p className="text-sm text-red-600">{errMsg(occ.error)}</p>
          <button type="button" onClick={() => occ.refetch()} className="touch-target-row rounded-md border border-gray-300 px-4 py-1.5 text-sm md:min-h-0">
            Thử lại
          </button>
        </div>
      )}
      {empty && !occ.isError && (
        <div className="flex flex-col items-center gap-2 p-10 text-center">
          <IconMeetings className="h-10 w-10 text-gray-300" />
          <p className="text-sm font-medium text-gray-500">Chưa có cuộc họp nào.</p>
          <p className="text-xs text-gray-400">Bấm "Họp ngay" để mở phòng, hoặc "Đặt lịch" để mời mọi người.</p>
        </div>
      )}
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <section key={g.name}>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{g.name}</h3>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {g.items.map((o) => (
                <MeetingRow
                  key={o.event_id + o.occurrence_start}
                  o={o}
                  done={g.done}
                  onJoin={() => setActive({ id: o.meeting_id!, title: o.title })}
                />
              ))}
            </ul>
          </section>
        ))}

      {form && (
        <EventForm
          meeting
          initialStart={form === "now" ? new Date() : undefined}
          members={members}
          meId={me?.id}
          onClose={() => setForm(null)}
          onSaved={(ev) => {
            if (form === "now" && ev.meeting_id) setActive({ id: ev.meeting_id, title: ev.title });
          }}
        />
      )}
    </div>
  );
}
