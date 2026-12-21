import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type FormFieldType =
  | "text"
  | "textarea"
  | "single_choice"
  | "multiple_choice"
  | "number"
  | "date"
  | "rating";

export type FormField = {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
};

export type FormSettings = {
  is_public: boolean;
  allow_multiple: boolean;
  require_login: boolean;
  notify_on_submit: boolean;
  submit_button?: string;
  /** Base table every new response is copied into; changed only through useLinkFormBase. */
  base_table_id?: string;
};

export type Form = {
  id: string;
  tenant_id: string;
  creator_id: string;
  creator_name?: string;
  title: string;
  description: string;
  schema: FormField[];
  settings: FormSettings;
  status: "draft" | "published" | "closed";
  response_count: number;
  created_at: string;
  updated_at: string;
};

export type FormResponse = {
  id: string;
  tenant_id: string;
  form_id: string;
  respondent_id?: string;
  respondent_name: string;
  respondent_email: string;
  answers: Record<string, unknown>;
  created_at: string;
};

export type FieldStat = {
  field_id: string;
  label: string;
  type: string;
  option_counts?: Record<string, number>;
  average?: number;
  total_answers: number;
};

export type FormStats = {
  total_responses: number;
  fields: FieldStat[];
};

export type CreateFormInput = {
  title: string;
  description?: string;
  schema?: FormField[];
  settings?: Partial<FormSettings>;
  status?: "draft" | "published" | "closed";
};

export type UpdateFormInput = {
  title?: string;
  description?: string;
  schema?: FormField[];
  settings?: Partial<FormSettings>;
  status?: "draft" | "published" | "closed";
};

export type SubmitResponseInput = {
  respondent_name?: string;
  respondent_email?: string;
  answers: Record<string, unknown>;
};

const useWs = () => useActiveWorkspace().id;

export function useForms(status?: string) {
  const ws = useWs();
  const q = status ? `?status=${encodeURIComponent(status)}` : "";
  return useQuery({
    queryKey: ["forms", ws, "list", status ?? ""],
    queryFn: async () => (await api<Form[]>(`/forms${q}`)) ?? [],
    enabled: !!ws,
  });
}

export function useForm(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: ["forms", ws, "detail", id],
    queryFn: () => api<Form>(`/forms/${id}`),
    enabled: !!ws && !!id,
  });
}

export function useCreateForm() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateFormInput) =>
      api<Form>("/forms", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", ws] });
    },
  });
}

export function useUpdateForm() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: UpdateFormInput & { id: string }) =>
      api<Form>(`/forms/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["forms", ws] });
      qc.invalidateQueries({ queryKey: ["forms", ws, "detail", vars.id] });
    },
  });
}

export function useDeleteForm() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/forms/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", ws] });
    },
  });
}

export function useFormResponses(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: ["forms", ws, "responses", id],
    queryFn: () => api<FormResponse[]>(`/forms/${id}/responses`),
    enabled: !!ws && !!id,
  });
}

export function useFormStats(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: ["forms", ws, "stats", id],
    queryFn: () => api<FormStats>(`/forms/${id}/stats`),
    enabled: !!ws && !!id,
  });
}

export function useSubmitFormResponse() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ formId, ...body }: SubmitResponseInput & { formId: string }) =>
      api<FormResponse>(`/forms/${formId}/responses`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["forms", ws, "detail", vars.formId] });
      qc.invalidateQueries({ queryKey: ["forms", ws, "responses", vars.formId] });
      qc.invalidateQueries({ queryKey: ["forms", ws, "stats", vars.formId] });
      qc.invalidateQueries({ queryKey: ["forms", ws, "list"] });
    },
  });
}

/** Sends each new response into a Base table (adding the columns it lacks); "" unlinks. */
export function useLinkFormBase(formId: string) {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tableId: string) =>
      api<Form>(`/forms/${formId}/base-table`, { method: "PUT", body: JSON.stringify({ table_id: tableId }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["forms", ws] }),
  });
}
