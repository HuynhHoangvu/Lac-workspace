import { useCallback, useState } from "react";

type PromptOptions = {
  title: string;
  placeholder?: string;
  defaultValue?: string;
  /** If provided, renders a <select> instead of a text <input>. */
  options?: { value: string; label: string }[];
  confirmLabel?: string;
};

type PromptState = PromptOptions & { resolve: (value: string | null) => void };

/**
 * In-page replacement for window.prompt(). Returns `ask(opts)` (a Promise
 * resolving to the entered value or null if cancelled) and `modal`, the JSX
 * to render once near the top of the page.
 */
export function usePrompt() {
  const [state, setState] = useState<PromptState | null>(null);
  const [value, setValue] = useState("");

  const ask = useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setValue(opts.defaultValue ?? opts.options?.[0]?.value ?? "");
      setState({ ...opts, resolve });
    });
  }, []);

  const close = (result: string | null) => {
    state?.resolve(result);
    setState(null);
  };

  const modal = state ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
      <div role="dialog" aria-modal="true" aria-label={state.title} className="reveal w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">{state.title}</h2>
        {state.options ? (
          <select
            autoFocus
            className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-400"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          >
            {state.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            autoFocus
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-400"
            placeholder={state.placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") close(value.trim() || null);
              if (e.key === "Escape") close(null);
            }}
          />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            className="press rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
            onClick={() => close(null)}
          >
            Hủy
          </button>
          <button
            className="press rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            onClick={() => close(value.trim() || null)}
          >
            {state.confirmLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { ask, modal };
}
