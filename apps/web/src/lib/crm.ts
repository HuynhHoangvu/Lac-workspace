// Khách hàng (CRM): types, queries and the optimistic board move. The server decides what each
// person sees and may do; `useMe` only tells the screens which buttons to show.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";
import { useFeatures } from "./admin";
import { moved, type ImportRow } from "./crmLogic";

export type StageColor = "slate" | "blue" | "indigo" | "violet" | "cyan" | "won";
export type Stage = { id: string; name: string; color: StageColor; kind: "open" | "won" };
export type Task = { id: string; deal_id: string; title: string; assignee_id: string | null; due_on: string; due_time: string };
export type Person = { id: string; name: string; role: string };
export type Role = "owner" | "admin" | "lead" | "seller" | "viewer" | "";

export type Me = {
  role: Role;
  see: "own" | "dept" | "all";
  leads: boolean;
  sells: boolean;
  export: boolean;
  delete: boolean;
  stages: boolean;
  configure: boolean;
  idle_days: number;
  require_next: boolean;
  stage_list: Stage[];
  people: Person[];
  lost_reasons: string[];
};

export type Deal = {
  id: string;
  customer_id: string;
  customer: string;
  phone: string;
  contact: string;
  title: string;
  stage_id: string;
  value: number;
  owner_id: string | null;
  owner_name: string;
  expected_close: string;
  version: number;
  idle_days: number;
  stage_days: number;
  won_at: string | null;
  lost_at: string | null;
  lost_reason: string;
  last_note: string;
  created_at: string;
  next: Task | null;
  can_edit: boolean;
};

export type Customer = {
  id: string;
  kind: "company" | "person";
  name: string;
  phone: string;
  email: string;
  tax_code: string;
  address: string;
  source: string;
  owner_id: string | null;
  owner_name: string;
  version: number;
  created_at: string;
  can_edit: boolean;
};
export type Contact = { id: string; name: string; title: string; phone: string; email: string };
export type Activity = {
  id: string;
  actor_id: string | null;
  actor_name: string;
  kind: "note" | "call" | "event" | "file";
  body: string;
  file_id: string | null;
  created_at: string;
};
export type DealPage = { deal: Deal; customer: Customer; contacts: Contact[]; tasks: Task[]; others: Deal[]; activities: Activity[] };

export type PersonSum = {
  id: string;
  name: string;
  open: number;
  open_value: number;
  won: number;
  won_count: number;
  target: number;
  overdue: number;
  due_today: number;
};
export type Summary = {
  month: string;
  won: number;
  won_count: number;
  won_before: number;
  won_today: number;
  recent_won: Deal[];
  target: number;
  open: number;
  open_value: number;
  idle: number;
  idle_value: number;
  unassigned: number;
  lost: number;
  stages: { stage_id: string; count: number; value: number }[];
  people: PersonSum[];
  reasons: { reason: string; count: number; value: number }[];
  big_lost: Deal[];
  stuck: Deal[];
};

export type Policy = {
  see: "own" | "dept" | "all";
  lead_export: boolean;
  lead_delete: boolean;
  mask_phone: boolean;
  admin_sees: boolean;
  require_next: boolean;
  idle_days: number;
  remind_hour: number;
};
export type RoleRow = {
  user_id: string;
  name: string;
  email: string;
  ws_role: string;
  department: string;
  role: Role;
  customers: number;
  target: number;
};

// Same order as StageColors in internal/crm/settings.go. White text on each passes 4.5:1.
export const STAGE_HEX: Record<StageColor, string> = {
  slate: "#475569",
  blue: "#2563eb",
  indigo: "#4f46e5",
  violet: "#9333ea",
  cyan: "#0e7490",
  won: "#047857",
};

const useWs = () => useActiveWorkspace((s) => s.id);
const send = <T>(path: string, body: unknown, method = "POST") => api<T>(`/crm${path}`, { method, body: JSON.stringify(body) });

function useCrmQuery<T>(key: unknown[], path: string, enabled = true) {
  const ws = useWs();
  return useQuery({ queryKey: ["crm", ws, ...key], queryFn: () => api<T>(`/crm${path}`), enabled: !!ws && enabled });
}

/** Undefined while loading, when the CRM is off, and for people without a role `role` is "". */
export function useMe() {
  const { data: features } = useFeatures();
  return useCrmQuery<Me>(["me"], "/me", !!features && features.products.crm !== false);
}
export const useDeals = (enabled = true) => useCrmQuery<Deal[]>(["deals"], "/deals", enabled);
export const useDeal = (id: string | undefined) => useCrmQuery<DealPage>(["deal", id], `/deals/${id}`, !!id);
export const useSummary = (enabled = true, month = "") => useCrmQuery<Summary>(["summary", month], `/summary?month=${month}`, enabled);
export const useCrmSearch = (q: string, enabled: boolean) =>
  useCrmQuery<Deal[]>(["search", q], `/search?q=${encodeURIComponent(q)}`, enabled && q.length > 1);
/** Colleagues who may open this deal, so can be named in a note on it. */
export const useReaders = (id: string, enabled: boolean) => useCrmQuery<{ id: string; name: string }[]>(["readers", id], `/deals/${id}/readers`, enabled);
export const usePolicy = () => useCrmQuery<Policy>(["policy"], "/policy");
export const useRoles = (enabled = true) => useCrmQuery<RoleRow[]>(["roles"], "/roles", enabled);
export const useTrash = (enabled: boolean) =>
  useCrmQuery<{ id: string; name: string; owner_name: string; deleted_at: string }[]>(["trash"], "/trash", enabled);
export const useExplain = (id: string) =>
  useCrmQuery<{ what: string; allowed: boolean; detail: string; why: string }[]>(["explain", id], `/explain/${id}`, !!id);
export const useCrmLog = () =>
  useCrmQuery<{ id: string; action: string; actor_name: string; metadata: { before?: string; after?: string; count?: number; name?: string; to?: string } | null; created_at: string }[]>(
    ["log"],
    "/log",
  );
export type PhoneCheck = { found: boolean; owner_name: string; name?: string; deal_id?: string };
export const usePhoneCheck = (digits: string) =>
  useCrmQuery<PhoneCheck>(["phone", digits], `/phone?number=${encodeURIComponent(digits)}`, digits.length >= 8);

/** Every CRM change: runs, puts a returned deal page on screen, then reloads what the CRM shows. */
export function useCrmAction<V, R>(fn: (v: V) => Promise<R>, options?: { silent?: boolean }) {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["crm"],
    mutationFn: fn,
    meta: { silent: options?.silent },
    onSuccess: (r) => {
      const page = r as unknown as DealPage | undefined;
      if (page?.deal?.id && page.activities) qc.setQueryData(["crm", ws, "deal", page.deal.id], page);
    },
    onSettled: () => {
      // The last of several running changes reloads, so a reload never shows a half-finished move.
      if (qc.isMutating({ mutationKey: ["crm"] }) > 1) return;
      void qc.invalidateQueries({ queryKey: ["crm", ws] });
    },
  });
}

export type NewCustomer = {
  name: string;
  phone: string;
  contact?: string;
  email?: string;
  address?: string;
  source?: string;
  value?: number;
  stage_id?: string;
  owner_id?: string;
  force?: boolean;
};
export type TaskInput = { title: string; due_on: string; due_time: string; assignee_id?: string; replace?: string };
export type ImportResult = { rows: { status: "new" | "duplicate" | "error"; note: string }[]; created: number };

export const crm = {
  create: (b: NewCustomer) => send<Deal>("/customers", b),
  updateCustomer: (c: Pick<Customer, "id" | "version" | "kind" | "name" | "phone" | "email" | "tax_code" | "address" | "source">) => send(`/customers/${c.id}`, c, "PUT"),
  removeCustomer: (id: string) => api(`/crm/customers/${id}`, { method: "DELETE" }),
  restore: (id: string) => send(`/customers/${id}/restore`, {}),
  addDeal: (b: { customer: string; title: string; value: number }) => send<Deal>(`/customers/${b.customer}/deals`, b),
  addContact: (b: { customer: string } & Omit<Contact, "id">) => send(`/customers/${b.customer}/contacts`, b),
  removeContact: (b: { customer: string; id: string }) => api(`/crm/customers/${b.customer}/contacts/${b.id}`, { method: "DELETE" }),
  assign: (b: { customer_ids: string[]; owner_id: string }) => send<{ moved: number }>("/assign", b),
  handOver: (b: { from: string; to: string }) => send<{ moved: number }>("/tasks/hand-over", b),
  updateDeal: ({ id, ...b }: { id: string; version: number; title?: string; value?: number; expected_close?: string }) => send<Deal>(`/deals/${id}`, b, "PATCH"),
  lose: ({ id, ...b }: { id: string; version: number; reason: string; follow_up: string }) => send<Deal>(`/deals/${id}/lose`, b),
  reopen: ({ id, version }: { id: string; version: number }) => send<Deal>(`/deals/${id}/reopen`, { version }),
  note: ({ id, ...b }: { id: string; body: string; mentions: string[] }) => send<DealPage>(`/deals/${id}/notes`, b),
  call: ({ id, ...b }: { id: string; result: "talked" | "no_answer" | "callback"; note: string; next?: TaskInput }) => send<DealPage>(`/deals/${id}/calls`, b),
  task: ({ id, ...b }: { id: string } & TaskInput) => send<DealPage>(`/deals/${id}/tasks`, b),
  meet: ({ id, ...b }: { id: string; title: string; location: string; on: string; at: string; minutes: number }) => send<DealPage>(`/deals/${id}/meetings`, b),
  done: (taskId: string) => send<DealPage>(`/tasks/${taskId}/done`, {}),
  attach: ({ id, file_id }: { id: string; file_id: string }) => send<DealPage>(`/deals/${id}/files`, { file_id }),
  fileUrl: (id: string, file: string) => api<{ url: string }>(`/crm/deals/${id}/files/${file}`),
  import: (b: { rows: ImportRow[]; owner_id: string; dry_run: boolean }) => send<ImportResult>("/import", b),
  savePolicy: (b: { policy: Policy; dry_run: boolean }) => send<{ policy: Policy; impact: string[] }>("/policy", b, "PUT"),
  saveStages: (stages: Stage[]) => send<Stage[]>("/stages", { stages }, "PUT"),
  useTemplate: (template: "goods" | "service") => send<Stage[]>("/stages/template", { template }),
  removeStage: ({ id, to }: { id: string; to: string }) => api<Stage[]>(`/crm/stages/${id}?move_to=${encodeURIComponent(to)}`, { method: "DELETE" }),
  setRole: ({ id, role }: { id: string; role: string }) => send(`/roles/${id}`, { role }, "PUT"),
  setTarget: ({ id, ...b }: { id: string; month: string; amount: number }) => send(`/targets/${id}`, b, "PUT"),
};

export type MoveVars = { id: string; stage: Stage; before?: string; top?: boolean };

/**
 * Moves a card at once and tells the server after. Moves run one after another, each with the
 * version the one before it left behind, so dragging fast never clashes with itself.
 */
export function useMove() {
  const ws = useWs();
  const qc = useQueryClient();
  const deals = ["crm", ws, "deals"];
  const page = (id: string) => ["crm", ws, "deal", id];
  return useMutation({
    mutationKey: ["crm"],
    scope: { id: "crm-move" },
    mutationFn: ({ id, stage, before = "", top = false }: MoveVars) => {
      const d = qc.getQueryData<Deal[]>(deals)?.find((x) => x.id === id) ?? qc.getQueryData<DealPage>(page(id))?.deal;
      return send<Deal>(`/deals/${id}/move`, { version: d?.version ?? 0, stage_id: stage.id, before_id: before, top });
    },
    onMutate: async ({ id, stage, before = "", top }) => {
      await qc.cancelQueries({ queryKey: ["crm", ws] });
      qc.setQueryData<Deal[]>(deals, (all) => all && moved(all, id, stage, before, top));
      qc.setQueryData<DealPage>(page(id), (p) => p && { ...p, deal: moved([p.deal], id, stage, "")[0] });
    },
    onSuccess: (d) => {
      const fresh = (x: Deal): Deal => (x.id === d.id ? { ...x, version: d.version, owner_id: d.owner_id, owner_name: d.owner_name } : x);
      qc.setQueryData<Deal[]>(deals, (all) => all?.map(fresh));
      qc.setQueryData<DealPage>(page(d.id), (p) => p && { ...p, deal: fresh(p.deal) });
    },
    onError: (e, v) => {
      if (e instanceof ApiError && e.fields?.next) {
        const d = qc.getQueryData<Deal[]>(deals)?.find((x) => x.id === v.id) ?? qc.getQueryData<DealPage>(page(v.id))?.deal;
        if (d) openCrm({ kind: "task", deal: d });
      }
    },
    // A refused move is put right by reloading, which is also what a 409 needs.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["crm"] }) > 1) return;
      void qc.invalidateQueries({ queryKey: ["crm", ws] });
    },
  });
}

/** Moves a deal and offers six seconds to take it back. */
export function useMoveWithUndo() {
  const move = useMove();
  return (d: Deal, to: Stage, from: Stage | undefined, place: { before?: string; top?: boolean }, oldBefore: string) => {
    move.mutate(
      { id: d.id, stage: to, ...place },
      {
        onSuccess: () => {
          if (!from || from.id === to.id) return;
          toast(to.kind === "won" ? `Chúc mừng! ${d.customer} đã thắng` : `Đã chuyển ${d.customer} sang ${to.name}`, {
            id: "crm-move",
            duration: 6000,
            action: { label: "Hoàn tác", onClick: () => move.mutate({ id: d.id, stage: from, before: oldBefore }) },
          });
        },
      },
    );
  };
}

// The dialogs are opened from the board, the home page and the deal page alike.
export type CrmDialog =
  | { kind: "new"; stage?: string }
  | { kind: "import" }
  | { kind: "trash" }
  | { kind: "call" | "task" | "move" | "lose" | "edit"; deal: Deal }
  | { kind: "assign"; deals: Deal[] }
  | { kind: "handover"; from: { id: string; name: string } };

export const useCrmDialog = create<{ open: CrmDialog | null }>(() => ({ open: null }));
export const openCrm = (open: CrmDialog | null) => useCrmDialog.setState({ open });

export async function downloadCustomers() {
  const base = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080";
  const res = await fetch(`${base}/api/v1/crm/export`, {
    credentials: "include",
    headers: { "X-Workspace-Id": useActiveWorkspace.getState().id ?? "" },
  });
  if (!res.ok) throw new Error("Chưa xuất được danh sách khách. Hãy thử lại.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = "khach-hang.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
