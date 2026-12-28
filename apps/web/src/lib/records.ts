import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type SecurityLevel = "public" | "internal" | "confidential";
export type RetentionPeriod = "1_year" | "5_years" | "10_years" | "permanent";
export type RecordCategory =
  | "phap_ly"
  | "hop_dong"
  | "nhan_su"
  | "tai_chinh"
  | "du_an";

export type OfficeRecord = {
  id: string;
  record_code: string;
  title: string;
  category: RecordCategory;
  department: string;
  security_level: SecurityLevel;
  retention_period: RetentionPeriod;
  file_name: string;
  file_id?: string | null;
  has_digital_signature: boolean;
  signed_by?: string | null;
  signed_at?: string | null;
  box_number?: string | null;
  description: string;
  created_by: string;
  created_at: string;
  expires_at?: string | null;
};

export type CreateRecordInput = {
  title: string;
  category: RecordCategory;
  department: string;
  security_level: SecurityLevel;
  retention_period: RetentionPeriod;
  file_name: string;
  file_id?: string;
  box_number?: string;
  description: string;
};

export type RecordsFilter = {
  category?: string;
  security_level?: string;
  q?: string;
};

// ── Hooks ───────────────────────────────────────────────────────────────────

export function useRecords(filter?: RecordsFilter) {
  const wsId = useActiveWorkspace((s) => s.id);
  const params = new URLSearchParams();
  params.set("category", filter?.category ?? "");
  params.set("security_level", filter?.security_level ?? "");
  params.set("q", filter?.q ?? "");
  const qStr = `?${params.toString()}`;

  return useQuery<OfficeRecord[]>({
    queryKey: [
      "archives",
      wsId,
      filter?.category ?? "",
      filter?.security_level ?? "",
      filter?.q ?? "",
    ],
    queryFn: () => api<OfficeRecord[]>(`/archives${qStr}`),
    enabled: !!wsId,
  });
}

export function useRecord(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<OfficeRecord>({
    queryKey: ["archive", wsId, id],
    queryFn: () => api<OfficeRecord>(`/archives/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateRecord() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateRecordInput) =>
      api<OfficeRecord>("/archives", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["archives", wsId] });
    },
  });
}

export function useSignRecord() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<OfficeRecord>(`/archives/${id}/sign`, { method: "POST" }),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: ["archives", wsId] });
      void qc.invalidateQueries({ queryKey: ["archive", wsId, id] });
    },
  });
}

export function useDeleteRecord() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<{ status: string }>(`/archives/${id}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: ["archives", wsId] });
      void qc.removeQueries({ queryKey: ["archive", wsId, id] });
    },
  });
}
