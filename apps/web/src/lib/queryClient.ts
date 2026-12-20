import { MutationCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

// Every failed save is reported, so a page can not lose one silently. A hook whose failure the user
// need not see (read markers) or that shows it in its own form sets meta: { silent: true }.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) => {
      if (mutation.meta?.silent) return;
      const text = error instanceof Error && error.message ? error.message : "Đã xảy ra lỗi, hãy thử lại.";
      // Let the page report it first; do not repeat the same sentence.
      setTimeout(() => {
        if (!toast.getToasts().some((t) => "title" in t && t.title === text)) toast.error(text, { id: text });
      }, 50);
    },
  }),
});
