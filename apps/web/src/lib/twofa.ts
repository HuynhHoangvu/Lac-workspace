import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type TwoFAStatus = {
  enabled: boolean;
  available: boolean;
};

export type TwoFASetup = {
  secret: string;
  otpauth_url: string;
};

export type TwoFAEnableResult = {
  recovery_codes: string[];
};

const twofaKey = ["auth", "2fa"] as const;

export function useTwoFAStatus() {
  return useQuery<TwoFAStatus>({
    queryKey: twofaKey,
    queryFn: () => api<TwoFAStatus>("/auth/2fa"),
  });
}

export function useSetupTwoFA() {
  return useMutation({
    mutationFn: () => api<TwoFASetup>("/auth/2fa/setup", { method: "POST" }),
  });
}

export function useEnableTwoFA() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api<TwoFAEnableResult>("/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: twofaKey }),
  });
}

export function useDisableTwoFA() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { password: string; code: string }) =>
      api<void>("/auth/2fa/disable", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: twofaKey }),
  });
}

/** Format a Base32 secret into 4-character groups for manual authenticator entry. */
export function formatSecretGroups(secret: string): string {
  const clean = secret.replace(/\s+/g, "").toUpperCase();
  return clean.match(/.{1,4}/g)?.join(" ") ?? clean;
}
