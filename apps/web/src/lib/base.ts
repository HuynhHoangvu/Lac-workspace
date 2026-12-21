import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Base = { id: string; name: string; icon: string | null };
export type Table = { id: string; base_id: string; name: string; position: number };

export type FieldType =
  | "TEXT" | "LONG_TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "DATETIME"
  | "SINGLE_SELECT" | "MULTI_SELECT" | "USER" | "USERS" | "URL" | "EMAIL" | "PHONE";

export type SelectOption = { id: string; name: string; color?: string };
export type FieldConfig = { options?: SelectOption[]; [k: string]: unknown };
export type Field = {
  id: string;
  table_id: string;
  name: string;
  type: FieldType;
  config: FieldConfig;
  position: number;
  is_primary: boolean;
};

export type ViewFilter = { field_id: string; op: string; value: unknown };
export type ViewSort = { field_id: string; direction: "asc" | "desc" };
export type ViewConfig = {
  filters?: ViewFilter[];
  sorts?: ViewSort[];
  group_by_field_id?: string;
  hidden_field_ids?: string[];
};
export type View = {
  id: string;
  table_id: string;
  name: string;
  type: "GRID" | "KANBAN";
  config: ViewConfig;
  position: number;
};

export type BaseRecord = { id: string; data: Record<string, unknown>; position: number };

export function useBases(ws: string) {
  return useQuery<Base[]>({ queryKey: ["bases", ws], queryFn: () => api<Base[]>("/bases"), enabled: !!ws });
}
export function useCreateBase(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<Base>("/bases", { method: "POST", body: JSON.stringify({ name }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bases", ws] }),
  });
}

export function useTables(baseId: string) {
  return useQuery<Table[]>({
    queryKey: ["tables", baseId],
    queryFn: () => api<Table[]>(`/bases/${baseId}/tables`),
    enabled: !!baseId,
  });
}
export function useCreateTable(baseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      api<{ table: Table }>(`/bases/${baseId}/tables`, { method: "POST", body: JSON.stringify({ name }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tables", baseId] }),
  });
}

export function useFields(tableId: string) {
  return useQuery<Field[]>({
    queryKey: ["fields", tableId],
    queryFn: () => api<Field[]>(`/tables/${tableId}/fields`),
    enabled: !!tableId,
  });
}
export function useCreateField(tableId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; type: FieldType; config?: object }) =>
      api<Field>(`/tables/${tableId}/fields`, { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["fields", tableId] }),
  });
}

export function useViews(tableId: string) {
  return useQuery<View[]>({
    queryKey: ["views", tableId],
    queryFn: () => api<View[]>(`/tables/${tableId}/views`),
    enabled: !!tableId,
  });
}
export function useCreateView(tableId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; type: "GRID" | "KANBAN"; config?: ViewConfig }) =>
      api<View>(`/tables/${tableId}/views`, { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["views", tableId] }),
  });
}
export function useUpdateView(tableId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { viewId: string; name: string; config: ViewConfig }) =>
      api<View>(`/views/${input.viewId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: input.name, config: input.config }),
      }),
    onSuccess: (_v, input) => {
      void qc.invalidateQueries({ queryKey: ["views", tableId] });
      void qc.invalidateQueries({ queryKey: ["records", input.viewId] });
    },
  });
}

const RECORD_PAGE = 100;

/** A view's records with its filters and sorts applied, fetched a page at a time. */
export function useViewRecords(viewId: string) {
  return useInfiniteQuery({
    queryKey: ["records", viewId],
    queryFn: ({ pageParam }) => api<BaseRecord[]>(`/views/${viewId}/records?limit=${RECORD_PAGE}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === RECORD_PAGE ? pages.length * RECORD_PAGE : undefined),
    enabled: !!viewId,
  });
}
export function useCreateRecord(viewId: string, tableId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: object) =>
      api<BaseRecord>(`/tables/${tableId}/records`, { method: "POST", body: JSON.stringify({ data }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["records", viewId] }),
  });
}
export function useUpdateRecord(viewId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { recordId: string; data: object }) =>
      api<BaseRecord>(`/records/${input.recordId}`, { method: "PATCH", body: JSON.stringify({ data: input.data }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["records", viewId] }),
  });
}
export function useDeleteRecord(viewId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (recordId: string) => api(`/records/${recordId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["records", viewId] }),
  });
}
