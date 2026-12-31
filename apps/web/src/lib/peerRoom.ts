// The built-in video room, used when the server has no LiveKit: browsers send picture and sound
// straight to each other (WebRTC). The API says who is inside and what each may send, and passes the
// offer and answer between two browsers; after that the two talk directly.
//
// PeerRoom speaks the small part of LiveKit's Room interface that MeetingsPage uses, so the page is
// the same for both.
import { DisconnectReason, ParticipantEvent, RoomEvent, Track } from "livekit-client";
import { api, ApiError } from "./api";
import { SIGNAL_EVENT, type Signal } from "./meetingSignal";
import type { MeetingToken } from "./meetings";

type Peer = { identity: string; name: string; session: string; can_speak: boolean; can_share: boolean };
type Alive = { gone: "" | "removed" | "ended" | "replaced"; peers: Peer[] };

/** Every connection has these three lines in this order, so switching a device never renegotiates. */
const LINES = [
  { source: Track.Source.Microphone, kind: "audio", rate: 40_000 },
  { source: Track.Source.Camera, kind: "video", rate: 600_000 },
  { source: Track.Source.ScreenShare, kind: "video", rate: 1_500_000 },
] as const;
const MIC = 0, CAM = 1, SCREEN = 2;
type On = [boolean, boolean, boolean];

/** What of a person's media may be used: only lines they say are on, and only what their rights allow. */
export const allowed = (on: On, p: { can_speak: boolean; can_share: boolean }): On => [
  on[MIC] && p.can_speak,
  on[CAM] && p.can_speak,
  on[SCREEN] && p.can_speak && p.can_share,
];

type Fn = (...a: never[]) => void;
class Emitter {
  private fns = new Map<string, Set<Fn>>();
  on(ev: string, f: Fn) {
    this.fns.set(ev, (this.fns.get(ev) ?? new Set()).add(f));
    return this;
  }
  off(ev: string, f: Fn) {
    this.fns.get(ev)?.delete(f);
    return this;
  }
  protected emit(ev: string, ...a: unknown[]) {
    [...(this.fns.get(ev) ?? [])].forEach((f) => (f as (...x: unknown[]) => void)(...a));
  }
}

const show = (el: HTMLMediaElement, track: MediaStreamTrack) => {
  const now = el.srcObject as MediaStream | null;
  if (now?.getTracks()[0] !== track) el.srcObject = new MediaStream([track]);
};

type Publication = { source: Track.Source; kind: Track.Kind; isMuted: boolean; track: { attach: (el: HTMLMediaElement) => void } };

class PeerParticipant extends Emitter {
  sid: string;
  isSpeaking = false;
  /** How the direct connection to this person is doing. */
  link: "ok" | "connecting" | "failed" = "ok";
  permissions = { canPublish: true, canPublishSources: [] as number[] };
  trackPublications = new Map<number, Publication>();
  constructor(public identity: string, public name: string, session: string, public isLocal: boolean) {
    super();
    this.sid = session;
  }
  show(tracks: (MediaStreamTrack | null)[], on: On) {
    this.trackPublications.clear();
    LINES.forEach((l, i) => {
      const t = tracks[i];
      if (t && on[i]) this.trackPublications.set(i, { source: l.source, kind: l.kind as Track.Kind, isMuted: false, track: { attach: (el) => show(el, t) } });
    });
    this.emit(ParticipantEvent.TrackSubscribed);
  }
}

class LocalPeer extends PeerParticipant {
  constructor(private room: PeerRoom, tok: MeetingToken) {
    super(tok.identity, tok.name ?? "", tok.token, true);
  }
  setMicrophoneEnabled = (on: boolean) => this.room.send(MIC, on);
  setCameraEnabled = (on: boolean) => this.room.send(CAM, on);
  setScreenShareEnabled = (on: boolean) => this.room.send(SCREEN, on);
}

/** What the camera and mic are opened with, on the waiting screen and in the room. */
export const DEVICES = {
  audio: { echoCancellation: true, noiseSuppression: true },
  video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 24 } },
};

const capture = async (line: number): Promise<MediaStreamTrack> => {
  const m = navigator.mediaDevices;
  const s =
    line === MIC
      ? await m.getUserMedia({ audio: DEVICES.audio })
      : line === CAM
        ? await m.getUserMedia({ video: DEVICES.video })
        : await m.getDisplayMedia({ video: { frameRate: { max: 15 } } });
  return s.getTracks()[0];
};

/** Waits for the browser to list its addresses, but not for slow ones: a retry sends the rest. */
const gathered = (pc: RTCPeerConnection) =>
  new Promise<void>((done) => {
    if (pc.iceGatheringState === "complete") return done();
    setTimeout(done, 1500);
    pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && done());
  });

const RETRY = 8000;

/** One direct connection, to one tab of one other person. */
class Link {
  who: PeerParticipant;
  private pc: RTCPeerConnection;
  private state: RTCDataChannel;
  private on: On = [false, false, false];
  private tracks: (MediaStreamTrack | null)[] = [null, null, null];
  private queue: Promise<unknown> = Promise.resolve();
  private n = 0;
  private downSince = Date.now();
  private lastTry = 0;
  private closed = false;
  /** One side of each pair makes the offers, so the two never cross. */
  private offers: boolean;

  constructor(private room: PeerRoom, public peer: Peer) {
    this.who = new PeerParticipant(peer.identity, peer.name, peer.session, false);
    this.who.link = "connecting";
    this.offers = room.localParticipant.identity < peer.identity;
    this.pc = new RTCPeerConnection({ iceServers: room.tok.ice_servers });
    this.state = this.pc.createDataChannel("on", { negotiated: true, id: 0 });
    this.state.onopen = () => this.tell();
    this.state.onmessage = (e) => {
      try {
        const v = JSON.parse(String(e.data)) as unknown;
        if (!Array.isArray(v)) return;
        this.on = [v[0] === true, v[1] === true, v[2] === true];
        this.refresh();
      } catch {
        // not a message of ours
      }
    };
    this.pc.ontrack = (e) => {
      this.tracks[this.pc.getTransceivers().indexOf(e.transceiver)] = e.track;
      this.refresh();
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === "connected") {
        this.downSince = 0;
        this.limit();
      } else if (!this.downSince) this.downSince = Date.now();
      this.check();
    };
    if (this.offers) {
      LINES.forEach((l) => this.pc.addTransceiver(l.kind, { direction: "sendrecv" }));
      this.check();
    }
  }

  /** Retries a connection that does not come up, and says how it is doing. */
  check() {
    if (this.closed) return;
    const was = this.who.link;
    const down = this.downSince ? Date.now() - this.downSince : 0;
    this.who.link = !this.downSince ? "ok" : down > 3 * RETRY ? "failed" : "connecting";
    if (this.downSince && this.offers && Date.now() - this.lastTry >= RETRY) {
      this.lastTry = Date.now();
      this.run(() => this.offer());
    }
    if (was !== this.who.link) this.room.changed();
  }

  private run(step: () => Promise<unknown>) {
    this.queue = this.queue.then(() => (this.closed ? undefined : step())).catch((e) => console.warn("meeting link", e));
  }

  private async offer() {
    this.n++;
    const n = this.n;
    await this.fill();
    await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart: n > 1 }));
    await this.post("offer", n);
  }

  private async post(kind: "offer" | "answer", n: number) {
    await gathered(this.pc);
    if (this.closed) return;
    await this.room.post("signal", { to: this.peer.identity, to_session: this.peer.session, kind, n, sdp: this.pc.localDescription?.sdp });
  }

  take(s: Extract<Signal, { sdp: string }>) {
    this.run(async () => {
      if (s.kind === "answer") {
        if (s.n === this.n && this.pc.signalingState === "have-local-offer") await this.pc.setRemoteDescription({ type: "answer", sdp: s.sdp });
        return;
      }
      if (this.offers) return;
      await this.pc.setRemoteDescription({ type: "offer", sdp: s.sdp });
      this.pc.getTransceivers().forEach((t) => (t.direction = "sendrecv"));
      await this.fill();
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      await this.post("answer", s.n);
    });
  }

  private fill = () => Promise.all(this.pc.getTransceivers().map((t, i) => t.sender.replaceTrack(this.room.mine[i])));

  /** My devices changed: swap the tracks and tell the other side which lines are on. */
  async update() {
    await this.fill();
    this.tell();
  }
  private tell() {
    if (this.state.readyState === "open") this.state.send(JSON.stringify(this.room.mine.map(Boolean)));
  }

  private limit() {
    this.pc.getTransceivers().forEach((t, i) => {
      const p = t.sender.getParameters();
      if (!p.encodings?.length) return;
      p.encodings[0].maxBitrate = LINES[i].rate;
      void t.sender.setParameters(p).catch(() => {});
    });
  }

  allow(peer: Peer) {
    const was = this.peer;
    this.peer = peer;
    if (was.can_speak !== peer.can_speak || was.can_share !== peer.can_share) this.refresh();
  }

  private refresh() {
    this.who.show(this.tracks, allowed(this.on, this.peer));
    this.room.changed();
  }

  /** Sound level of this person's microphone right now. */
  loud() {
    const mic = this.pc.getTransceivers()[MIC]?.receiver;
    const src = this.who.trackPublications.has(MIC) ? mic?.getSynchronizationSources?.()[0] : undefined;
    return !!src && Date.now() - src.timestamp < 1000 && (src.audioLevel ?? 0) > 0.02;
  }

  close() {
    this.closed = true;
    this.pc.close();
  }
}

const open = new Set<PeerRoom>();

export class PeerRoom extends Emitter {
  localParticipant: LocalPeer;
  /** What I send now, by line. */
  mine: (MediaStreamTrack | null)[] = [null, null, null];
  private links = new Map<string, Link>();
  private closed = false;
  private beating: Promise<void> | null = null;
  private again = false;
  private ticker?: Worker;
  private talk = 0;

  /** `media` is what the waiting screen has open (or is opening): used as is, closing and reopening a camera can lose it. */
  constructor(private meetingId: string, public tok: MeetingToken, private media?: Promise<MediaStream | undefined>) {
    super();
    this.localParticipant = new LocalPeer(this, tok);
  }

  get remoteParticipants() {
    return new Map([...this.links].map(([id, l]) => [id, l.who]));
  }

  post<T = void>(path: string, body: object, init?: RequestInit) {
    return api<T>(`/meetings/${this.meetingId}/${path}`, { ...init, method: "POST", body: JSON.stringify({ session: this.tok.token, ...body }) });
  }

  async connect() {
    open.add(this);
    window.addEventListener(SIGNAL_EVENT, this.onSignal);
    window.addEventListener("pagehide", this.onHide);
    await this.beat();
    if (this.closed) return;
    // A worker's clock keeps running in a tab nobody looks at; the page's own slows to once a minute.
    this.ticker = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),4000)"], { type: "text/javascript" })));
    this.ticker.onmessage = () => {
      void this.beat().catch(() => {}); // offline for a moment: the next one tells
      this.links.forEach((l) => l.check());
    };
    this.talk = window.setInterval(() => {
      let any = false;
      this.links.forEach((l) => {
        const now = l.loud();
        any ||= now !== l.who.isSpeaking;
        l.who.isSpeaking = now;
      });
      if (any) this.changed();
    }, 500);
  }

  changed() {
    this.emit(RoomEvent.ActiveSpeakersChanged);
  }

  /** Tells the server I am here and brings the connections in line with who else is. One at a time. */
  private beat(): Promise<void> {
    if (this.beating) {
      this.again = true;
      return this.beating;
    }
    this.beating = (async () => {
      do {
        this.again = false;
        let r: Alive;
        try {
          r = await this.post<Alive>("alive", {});
        } catch (e) {
          if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return this.stop("removed");
          throw e;
        }
        if (this.closed) return;
        if (r.gone) return this.stop(r.gone);
        this.sync(r.peers);
      } while (this.again);
    })().finally(() => (this.beating = null));
    return this.beating;
  }

  private sync(peers: Peer[]) {
    const here = new Map(peers.map((p) => [p.identity, p]));
    const me = here.get(this.localParticipant.identity);
    here.delete(this.localParticipant.identity);
    if (me) this.permit(me);
    for (const [id, l] of this.links)
      if (here.get(id)?.session !== l.peer.session) {
        l.close();
        this.links.delete(id);
        this.emit(RoomEvent.ParticipantDisconnected);
      }
    for (const [id, p] of here) {
      const l = this.links.get(id);
      if (l) l.allow(p);
      else {
        this.links.set(id, new Link(this, p));
        this.emit(RoomEvent.ParticipantConnected);
      }
    }
  }

  private permit(me: Peer) {
    const p = this.localParticipant;
    const share = me.can_speak && me.can_share;
    const src = !me.can_speak ? [] : share ? [1, 2, 3] : [1, 2]; // LiveKit's TrackSource: camera, microphone, screen
    const same = p.permissions.canPublish === me.can_speak && p.permissions.canPublishSources.length === src.length;
    if (same) return;
    p.permissions = { canPublish: me.can_speak, canPublishSources: src };
    if (!me.can_speak) {
      for (const i of [MIC, CAM]) void this.send(i, false);
      this.drop();
    }
    if (!share) void this.send(SCREEN, false);
    this.emit(RoomEvent.ParticipantPermissionsChanged, undefined, p);
  }

  private onSignal = (e: Event) => {
    const s = (e as CustomEvent<Signal>).detail;
    if (s.meeting_id !== this.meetingId) return;
    if (s.kind === "mute") return void this.send(MIC, false);
    void (async () => {
      if (s.kind === "refresh" || !("from" in s) || this.links.get(s.from)?.peer.session !== s.from_session) await this.beat();
      if (!("from" in s) || s.to_session !== this.tok.token) return;
      const l = this.links.get(s.from);
      if (l?.peer.session === s.from_session) l.take(s);
    })().catch(() => {}); // the other side offers again
  };

  /** Turns one of my devices on or off for everyone. */
  async send(line: number, on: boolean) {
    if (on === !!this.mine[line]) return;
    if (on) {
      const p = this.localParticipant.permissions;
      if (!p.canPublish || (line === SCREEN && !p.canPublishSources.includes(3))) throw new Error("not allowed");
      const t = (await this.ready(line)) ?? (await capture(line));
      if (this.closed || this.mine[line]) return t.stop();
      t.onended = () => void this.lost(line, t);
      this.mine[line] = t;
    } else {
      this.mine[line]?.stop();
      this.mine[line] = null;
    }
    this.localParticipant.show(this.mine, this.mine.map(Boolean) as On);
    this.emit(on ? RoomEvent.LocalTrackPublished : RoomEvent.LocalTrackUnpublished, { source: LINES[line].source }, this.localParticipant);
    await Promise.all([...this.links.values()].map((l) => l.update()));
  }

  private async ready(line: number) {
    if (line === SCREEN) return;
    const s = await this.media;
    const t = (line === MIC ? s?.getAudioTracks() : s?.getVideoTracks())?.find((x) => x.readyState === "live");
    if (t) s?.removeTrack(t);
    return t;
  }
  /** Lets go of what the waiting screen opened and the room has not used. */
  private drop() {
    void this.media?.then((s) => s?.getTracks().forEach((t) => t.stop()));
  }

  /** A device stopped by itself. "Stop sharing" is meant; a camera or mic gets another try, a laptop waking up needs it. */
  private async lost(line: number, t: MediaStreamTrack) {
    if (this.mine[line] !== t) return;
    await this.send(line, false);
    if (line === SCREEN) return;
    await new Promise((done) => setTimeout(done, 1000));
    if (!this.closed) await this.send(line, true).catch(() => {}); // the button shows it is off
  }

  private stop(why: Exclude<Alive["gone"], "">) {
    this.close();
    const reason = { removed: DisconnectReason.PARTICIPANT_REMOVED, ended: DisconnectReason.ROOM_DELETED, replaced: DisconnectReason.DUPLICATE_IDENTITY }[why];
    this.emit(RoomEvent.Disconnected, reason);
  }

  private close() {
    this.closed = true;
    open.delete(this);
    window.removeEventListener(SIGNAL_EVENT, this.onSignal);
    window.removeEventListener("pagehide", this.onHide);
    this.ticker?.terminate();
    window.clearInterval(this.talk);
    this.links.forEach((l) => l.close());
    this.links.clear();
    this.mine.forEach((t) => t?.stop());
    this.mine = [null, null, null];
    this.drop();
  }

  private onHide = () => void this.post("leave", {}, { keepalive: true }).catch(() => {});

  async disconnect() {
    if (this.closed) return;
    this.close();
    // React's development mode opens the room twice with one session: the second one keeps it.
    setTimeout(() => ![...open].some((r) => r.tok.token === this.tok.token) && this.onHide(), 100);
  }
}
