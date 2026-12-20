import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type CopilotRole = "user" | "assistant";

export type CopilotSource = {
  id: string;
  title: string;
};

export type CopilotStatus = {
  available: boolean;
};

export type CopilotChatPayloadMessage = {
  role: CopilotRole;
  content: string;
};

export type CopilotChatResponse = {
  reply: string;
  sources: CopilotSource[];
  tool_calls: number;
};

export type CopilotMessage = {
  id: string;
  role: CopilotRole;
  content: string;
  createdAt: string;
  /** true while the assistant reply for this turn is still being generated */
  pending?: boolean;
  sources?: CopilotSource[];
  toolCalls?: number;
  error?: string;
  canRetry?: boolean;
};

export type CopilotErrorInfo = {
  message: string;
  canRetry: boolean;
  status?: number;
};

export type UseCopilotChatOptions = {
  onError?: (info: CopilotErrorInfo) => void;
};

export const COPILOT_MAX_MESSAGES = 20;
export const COPILOT_MAX_MESSAGE_RUNES = 4000;
const COPILOT_MAX_TOTAL_RUNES = 20000;

const TRIGGER_PATTERNS = [/@Lạc\b/i, /(^|\s)\/ai\b/i];

export function isAssistantTrigger(text: string): boolean {
  return TRIGGER_PATTERNS.some((re) => re.test(text));
}

function makeId(): string {
  return `copilot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function runeLength(text: string): number {
  return Array.from(text).length;
}

function truncateRunes(text: string, maxRunes: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxRunes) return text;
  return chars.slice(0, maxRunes).join("");
}

/** Map API / network errors to Vietnamese user-facing messages and retryability. */
export function getCopilotErrorInfo(err: unknown): CopilotErrorInfo {
  if (err instanceof ApiError) {
    if (err.status === 501) {
      return {
        message: "Trợ lý AI chưa được bật trên máy chủ này, liên hệ quản trị viên",
        canRetry: false,
        status: 501,
      };
    }
    if (err.status === 429) {
      return {
        message: "Bạn hỏi quá nhanh, thử lại sau ít phút",
        canRetry: false,
        status: 429,
      };
    }
    return {
      message: "Không trả lời được, thử lại",
      canRetry: true,
      status: err.status,
    };
  }
  return {
    message: "Không trả lời được, thử lại",
    canRetry: true,
  };
}

/**
 * Build a server-compliant message list:
 * - only user/assistant roles, 1-4000 characters each
 * - drops failed/pending turns (and unanswered user turns preceding an error)
 * - keeps at most the 20 most recent messages (and <= 20,000 total characters)
 * - guarantees the final message is from the user
 */
function buildChatPayload(
  history: CopilotMessage[],
  nextUserContent?: string,
): CopilotChatPayloadMessage[] {
  const cleaned: CopilotChatPayloadMessage[] = [];

  for (let i = 0; i < history.length; i++) {
    const m = history[i];
    if (m.role !== "user" && m.role !== "assistant") continue;
    if (m.pending || m.error) continue;

    // Skip an unanswered user turn if its paired assistant turn failed/pending.
    if (m.role === "user") {
      const next = history[i + 1];
      if (next && next.role === "assistant" && (next.pending || next.error)) {
        continue;
      }
    }

    const content = truncateRunes(m.content.trim(), COPILOT_MAX_MESSAGE_RUNES);
    if (!content) continue;
    cleaned.push({ role: m.role, content });
  }

  if (nextUserContent !== undefined) {
    const clipped = truncateRunes(nextUserContent.trim(), COPILOT_MAX_MESSAGE_RUNES);
    if (clipped) {
      cleaned.push({ role: "user", content: clipped });
    }
  }

  // Ensure last message is from user
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].role !== "user") {
    cleaned.pop();
  }

  const sliced = cleaned.slice(-COPILOT_MAX_MESSAGES);

  // Enforce server total rune cap by dropping oldest turns while preserving the latest user turn.
  let totalRunes = sliced.reduce((sum, m) => sum + runeLength(m.content), 0);
  while (sliced.length > 1 && totalRunes > COPILOT_MAX_TOTAL_RUNES) {
    const removed = sliced.shift();
    if (removed) totalRunes -= runeLength(removed.content);
  }

  return sliced;
}

export type SafeTextSegment = {
  type: "text" | "bold" | "code";
  value: string;
};

/**
 * Tokenize untrusted assistant text into plain text, **bold**, and `code` spans
 * without parsing or emitting any raw HTML.
 */
export function parseSafeInlineMarkdown(text: string): SafeTextSegment[] {
  if (!text) return [];
  const pattern = /(\*\*[^*\n]+?\*\*|`[^`\n]+?`)/g;
  const segments: SafeTextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, idx) });
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      segments.push({ type: "bold", value: token.slice(2, -2) });
    } else if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      segments.push({ type: "code", value: token.slice(1, -1) });
    } else {
      segments.push({ type: "text", value: token });
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }

  return segments;
}

// ── Hooks ───────────────────────────────────────────────────────────────────

export function useCopilotStatus() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<CopilotStatus>({
    queryKey: ["copilot-status", wsId],
    queryFn: () => api<CopilotStatus>("/copilot/status"),
    enabled: !!wsId,
    staleTime: 60_000,
    retry: 1,
  });
}

type SendMutationVars = {
  payload: CopilotChatPayloadMessage[];
  pendingId: string;
  epoch: number;
};

export function useCopilotChat(options?: UseCopilotChatOptions) {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const messagesRef = useRef<CopilotMessage[]>(messages);
  messagesRef.current = messages;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const sessionEpochRef = useRef(0);
  const prevWsRef = useRef<string | null>(wsId);

  useEffect(() => {
    if (prevWsRef.current !== wsId) {
      prevWsRef.current = wsId;
      sessionEpochRef.current += 1;
      setMessages([]);
    }
  }, [wsId]);

  const mutation = useMutation({
    mutationFn: (vars: SendMutationVars) =>
      api<CopilotChatResponse>("/copilot/chat", {
        method: "POST",
        body: JSON.stringify({ messages: vars.payload }),
      }),
    onSuccess: (data, vars) => {
      if (vars.epoch !== sessionEpochRef.current) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === vars.pendingId
            ? {
                ...m,
                content: data.reply,
                sources: Array.isArray(data.sources) ? data.sources : [],
                toolCalls: typeof data.tool_calls === "number" ? data.tool_calls : 0,
                pending: false,
                error: undefined,
                canRetry: false,
              }
            : m,
        ),
      );
    },
    onError: (err, vars) => {
      if (vars.epoch !== sessionEpochRef.current) return;
      const info = getCopilotErrorInfo(err);
      if (info.status === 501) {
        void qc.invalidateQueries({ queryKey: ["copilot-status", wsId] });
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === vars.pendingId
            ? {
                ...m,
                content: "",
                pending: false,
                error: info.message,
                canRetry: info.canRetry,
              }
            : m,
        ),
      );
      optionsRef.current?.onError?.(info);
    },
  });

  const sendMessage = useCallback(
    (text: string) => {
      if (mutation.isPending) return;
      const trimmed = truncateRunes(text.trim(), COPILOT_MAX_MESSAGE_RUNES);
      if (!trimmed) return;

      const payload = buildChatPayload(messagesRef.current, trimmed);
      if (payload.length === 0) return;

      const now = new Date().toISOString();
      const userMsg: CopilotMessage = {
        id: makeId(),
        role: "user",
        content: trimmed,
        createdAt: now,
      };
      const pendingId = makeId();
      const pendingMsg: CopilotMessage = {
        id: pendingId,
        role: "assistant",
        content: "",
        createdAt: now,
        pending: true,
      };

      setMessages((prev) => [...prev, userMsg, pendingMsg]);
      mutation.mutate({
        payload,
        pendingId,
        epoch: sessionEpochRef.current,
      });
    },
    [mutation],
  );

  const retryMessage = useCallback(
    (assistantMessageId: string) => {
      if (mutation.isPending) return;
      const current = messagesRef.current;
      const idx = current.findIndex(
        (m) => m.id === assistantMessageId && m.role === "assistant" && !!m.error,
      );
      if (idx <= 0) return;

      const historyBefore = current.slice(0, idx);
      const payload = buildChatPayload(historyBefore);
      if (payload.length === 0) return;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMessageId
            ? {
                ...m,
                content: "",
                pending: true,
                error: undefined,
                canRetry: false,
                sources: undefined,
                toolCalls: undefined,
              }
            : m,
        ),
      );

      mutation.mutate({
        payload,
        pendingId: assistantMessageId,
        epoch: sessionEpochRef.current,
      });
    },
    [mutation],
  );

  const clear = useCallback(() => {
    sessionEpochRef.current += 1;
    setMessages([]);
  }, []);

  return {
    messages,
    sendMessage,
    retryMessage,
    isSending: mutation.isPending,
    clear,
  };
}
