// The role-based home page: one request, every block already scoped by the owning module.

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type HomeItem = { id: string; title: string; sub?: string; at?: string; due?: string; flag?: string; join?: string };
export type HomeBlock = { count: number; items: HomeItem[] };

export type Home = {
  date: string;
  role: { admin: boolean; head: boolean; hr: boolean };
  attendance?: { last_kind?: "in" | "out"; last_at?: string; auto_open: boolean; due?: "" | "in" | "out"; shift: { name: string; start_min: number; end_min: number } | null };
  attendance_review?: HomeBlock;
  exceptions?: { scope: "all" | "team"; month: string; totals: { people: number; outside_zone: number; pending: number; rejected: number } };
  away?: { user_id: string; name: string; from: string; to: string; in_team: boolean }[];
  events?: HomeBlock;
  tasks?: { count: number; overdue: number; items: HomeItem[] };
  requests?: HomeBlock;
  customers?: HomeBlock & { overdue: number };
  approvals?: HomeBlock;
  notices?: HomeBlock;
};

// Live refresh: chatSocket invalidates ["home", ws] on every "changed" topic.
export function useHome() {
  const { id: ws } = useActiveWorkspace();
  return useQuery({
    queryKey: ["home", ws],
    queryFn: () => api<Home>("/home"),
    enabled: !!ws,
    refetchInterval: 120_000,
  });
}
