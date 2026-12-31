import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, SESSION_EVENT } from "./api";
import { dropCurtain } from "./curtain";

/** Set once the login page has played its opening, so moving between sign-in pages does not repeat it. */
export const INTRO_KEY = "lac.intro";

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

/** Puts a newly signed-in person in place. They may follow someone else on this computer, so drop
 * what the last one loaded. */
function useSignedIn() {
  const qc = useQueryClient();
  return (me: Me) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
    qc.setQueryData(meKey, me);
  };
}

/** Second factor after Google or Facebook. */
export function useOAuthOtp() {
  return useMutation({
    mutationFn: (input: { ticket: string; otp: string }) =>
      api<Me>("/auth/oauth/otp", { method: "POST", body: JSON.stringify(input) }),
    meta: { silent: true },
    onSuccess: useSignedIn(),
  });
}

export function useLogin() {
  return useMutation({
    mutationFn: (input: { email: string; password: string; otp?: string; captcha?: string; remember?: boolean }) =>
      api<Me>("/auth/login", { method: "POST", body: JSON.stringify(input) }),
    meta: { silent: true },
    onSuccess: useSignedIn(),
  });
}

export type DemoRole = "seller" | "lead" | "hr" | "owner";

export function useEnterDemo() {
  return useMutation({
    mutationFn: (role: DemoRole) => api<Me>("/auth/demo", { method: "POST", body: JSON.stringify({ role }) }),
    meta: { silent: true },
    // A full load: someone else may be signed in already, and nothing of theirs may stay.
    onSuccess: async () => {
      await dropCurtain();
      window.location.assign("/");
    },
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (input: { email: string; password: string; name: string; captcha?: string }) =>
      api<Me>("/auth/register", { method: "POST", body: JSON.stringify(input) }),
    meta: { silent: true },
  });
}

export function useProviders() {
  return useQuery({
    queryKey: ["auth-providers"],
    queryFn: () => api<{ google: boolean; facebook: boolean; turnstile_site_key: string; demo?: boolean }>("/auth/providers"),
    staleTime: 5 * 60_000,
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    // A full load, so nothing of this person stays in memory for the next one.
    onSuccess: async () => {
      sessionStorage.removeItem(INTRO_KEY); // the login page opens from the same black cover
      await dropCurtain();
      window.location.assign("/login");
    },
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
