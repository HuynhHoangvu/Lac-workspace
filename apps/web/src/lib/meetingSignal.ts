/** What the server pushes to a tab in a built-in video room. Kept apart so the app does not load video code early. */
export type Signal =
  | { kind: "mute" | "refresh"; meeting_id: string }
  | { kind: "offer" | "answer"; meeting_id: string; from: string; from_session: string; to_session: string; n: number; sdp: string };

export const SIGNAL_EVENT = "lac:meeting-signal";
