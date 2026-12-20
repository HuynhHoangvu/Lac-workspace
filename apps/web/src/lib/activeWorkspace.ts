import { create } from "zustand";

const KEY = "lark.activeWorkspace";

function load(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

type State = {
  id: string | null;
  set: (id: string | null) => void;
};

export const useActiveWorkspace = create<State>((set) => ({
  id: load(),
  set: (id) => {
    try {
      if (id) localStorage.setItem(KEY, id);
      else localStorage.removeItem(KEY);
    } catch {
      /* ignore quota/private-mode errors */
    }
    set({ id });
  },
}));

// Non-hook accessor for the api layer.
export const getActiveWorkspaceId = () => useActiveWorkspace.getState().id;
