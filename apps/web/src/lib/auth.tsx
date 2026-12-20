import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, SESSION_EVENT } from "./api";

export type Me = {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  email_verified: boolean;
};

const meKey = ["me"] as const;

function useMeQuery() {
  return useQuery<Me | null>({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return await api<Me>("/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });
}

type AuthValue = {
  me: Me | null | undefined;
  loading: boolean;
};

const AuthContext = createContext<AuthValue>({ me: undefined, loading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isLoading } = useMeQuery();
  const qc = useQueryClient();
  // Ask /me again instead of trusting one 401: if the session is really over, `me` becomes null and
  // RequireAuth sends the user to the login page.
  useEffect(() => {
    const check = () => void qc.invalidateQueries({ queryKey: meKey });
    window.addEventListener(SESSION_EVENT, check);
    return () => window.removeEventListener(SESSION_EVENT, check);
  }, [qc]);
  return (
    <AuthContext.Provider value={{ me: data, loading: isLoading }}>{children}</AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string; otp?: string }) =>
      api<Me>("/auth/login", { method: "POST", body: JSON.stringify(input) }),
    meta: { silent: true },
    onSuccess: (me) => {
      // Another person may be signing in after an expired session: drop what the last one loaded.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
      qc.setQueryData(meKey, me);
    },
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (input: { email: string; password: string; name: string }) =>
      api<Me>("/auth/register", { method: "POST", body: JSON.stringify(input) }),
    meta: { silent: true },
  });
}

export function useProviders() {
  return useQuery<{ google: boolean; facebook: boolean }>({
    queryKey: ["auth-providers"],
    queryFn: () => api<{ google: boolean; facebook: boolean }>("/auth/providers"),
    staleTime: 5 * 60_000,
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    // A full load, so nothing of this person stays in memory for the next one.
    onSuccess: () => window.location.assign("/login"),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; avatar_url: string | null }) =>
      api<Me>("/me", { method: "PATCH", body: JSON.stringify(input) }),
    onSuccess: (me) => qc.setQueryData(meKey, me),
  });
}

export type MobileSession = {
  id: string;
  device_label: string;
  access_expires_at: string;
  refresh_expires_at: string;
  revoked_at: string | null;
  created_at: string;
};

const mobileSessionsKey = ["auth", "mobile-sessions"] as const;

export function useMobileSessions() {
  return useQuery({
    queryKey: mobileSessionsKey,
    queryFn: () => api<MobileSession[]>("/auth/sessions"),
  });
}

export function useRevokeMobileSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/auth/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: mobileSessionsKey }),
  });
}
