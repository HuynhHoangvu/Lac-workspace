import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type BillingOrderStatus = "pending_payment" | "paid" | "cancelled";

export type BillingOrder = {
  id: string;
  seats: number;
  amount_vnd: number;
  status: BillingOrderStatus;
  created_at: string;
};

export type BillingSummary = {
  plan_code: string;
  price_per_seat_vnd: number;
  seats_used: number;
  seats_purchased: number;
  storage_used_bytes: number;
  storage_limit_bytes: number;
  orders: BillingOrder[];
};

export type CreateBillingOrderInput = {
  seats: number;
};

export function useBilling() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<BillingSummary>({
    queryKey: ["billing", wsId],
    queryFn: () => api<BillingSummary>("/billing"),
    enabled: !!wsId,
    retry: (failureCount, error) => {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403 || error.status === 404)
      ) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

export function useCreateBillingOrder() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateBillingOrderInput) =>
      api<BillingOrder>("/billing/orders", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["billing", wsId] });
    },
  });
}

export function useCancelBillingOrder() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<BillingOrder>(`/billing/orders/${id}/cancel`, {
        method: "POST",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["billing", wsId] });
    },
  });
}
