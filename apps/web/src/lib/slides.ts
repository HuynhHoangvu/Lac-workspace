import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type SlideLayout =
  | "title_slide"
  | "bullets"
  | "two_columns"
  | "metric_highlight"
  | "quote"
  | "blank";

export type SlideBackground = {
  type: "color" | "gradient" | "image";
  value: string;
  text_color?: string;
};

export type SlideContent = {
  presenter?: string;
  date?: string;
  bullets?: string[];
  col1_title?: string;
  col1_text?: string;
  col2_title?: string;
  col2_text?: string;
  metric?: string;
  metric_label?: string;
  detail?: string;
  quote?: string;
  author?: string;
  image_url?: string;
  [key: string]: unknown;
};

export type Slide = {
  id: string;
  tenant_id: string;
  deck_id: string;
  slide_order: number;
  layout: SlideLayout;
  title: string;
  subtitle: string;
  content: SlideContent;
  notes: string;
  background: SlideBackground;
  attachments: string[];
  created_at: string;
  updated_at: string;
};

export type SlideDeck = {
  id: string;
  tenant_id: string;
  space_id?: string;
  title: string;
  description: string;
  theme: "light" | "dark" | "minimal" | "slate";
  aspect_ratio: "16:9" | "4:3";
  visibility: "workspace" | "private";
  created_by: string;
  creator_name: string;
  slide_count: number;
  slides?: Slide[];
  created_at: string;
  updated_at: string;
};

export type CreateDeckInput = {
  space_id?: string;
  title: string;
  description?: string;
  theme?: "light" | "dark" | "minimal" | "slate";
  aspect_ratio?: "16:9" | "4:3";
  visibility?: "workspace" | "private";
};

export type UpdateDeckInput = {
  title?: string;
  description?: string;
  theme?: "light" | "dark" | "minimal" | "slate";
  aspect_ratio?: "16:9" | "4:3";
  visibility?: "workspace" | "private";
};

export type CreateSlideInput = {
  layout?: SlideLayout;
  title?: string;
  subtitle?: string;
  content?: SlideContent;
  notes?: string;
  background?: SlideBackground;
};

export type UpdateSlideInput = {
  layout?: SlideLayout;
  title?: string;
  subtitle?: string;
  content?: SlideContent;
  notes?: string;
  background?: SlideBackground;
  attachments?: string[];
};

export function useSlideDecks(search?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  const qp = search ? `?q=${encodeURIComponent(search)}` : "";
  return useQuery<SlideDeck[]>({
    queryKey: ["slide-decks", wsId, search],
    queryFn: () => api<SlideDeck[]>(`/slides/decks${qp}`),
    enabled: !!wsId,
  });
}

export function useSlideDeck(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<SlideDeck>({
    queryKey: ["slide-deck", wsId, id],
    queryFn: () => api<SlideDeck>(`/slides/decks/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateSlideDeck() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateDeckInput) =>
      api<SlideDeck>("/slides/decks", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
    },
  });
}

export function useUpdateSlideDeck() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateDeckInput & { id: string }) =>
      api<SlideDeck>(`/slides/decks/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.id] });
    },
  });
}

export function useDeleteSlideDeck() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) => api<void>(`/slides/decks/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
    },
  });
}

export function useCreateSlide() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ deckId, ...body }: CreateSlideInput & { deckId: string }) =>
      api<Slide>(`/slides/decks/${deckId}/slides`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.deckId] });
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
    },
  });
}

export function useUpdateSlide() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ slideId, deckId: _deckId, ...body }: UpdateSlideInput & { slideId: string; deckId: string }) =>
      api<Slide>(`/slides/slides/${slideId}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.deckId] });
    },
  });
}

export function useDeleteSlide() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ slideId, deckId: _deckId }: { slideId: string; deckId: string }) =>
      api<void>(`/slides/slides/${slideId}`, { method: "DELETE" }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.deckId] });
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
    },
  });
}

export function useDuplicateSlide() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ slideId, deckId: _deckId }: { slideId: string; deckId: string }) =>
      api<Slide>(`/slides/slides/${slideId}/duplicate`, { method: "POST" }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.deckId] });
      void qc.invalidateQueries({ queryKey: ["slide-decks", wsId] });
    },
  });
}

export function useReorderSlides() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ deckId, slideIds }: { deckId: string; slideIds: string[] }) =>
      api<void>(`/slides/decks/${deckId}/reorder`, {
        method: "POST",
        body: JSON.stringify({ slide_ids: slideIds }),
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["slide-deck", wsId, vars.deckId] });
    },
  });
}
