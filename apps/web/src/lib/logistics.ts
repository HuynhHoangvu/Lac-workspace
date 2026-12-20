import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type ShipmentStatus =
  | "pending_pickup"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "incident";

export type TrackingEvent = {
  id: string;
  status: ShipmentStatus;
  location: string;
  note: string;
  timestamp: string;
};

export type Shipment = {
  id: string;
  tracking_code: string;
  origin: string;
  destination: string;
  sender_name: string;
  receiver_name: string;
  receiver_phone: string;
  package_type: string;
  weight_kg: number;
  cod_amount: number;
  status: ShipmentStatus;
  current_hub: string;
  eta?: string | null;
  driver_name: string;
  driver_phone: string;
  created_at: string;
  history?: TrackingEvent[];
};

export type CreateShipmentInput = {
  origin: string;
  destination: string;
  sender_name: string;
  receiver_name: string;
  receiver_phone: string;
  package_type: string;
  weight_kg: number;
  cod_amount: number;
  current_hub: string;
  eta?: string | null;
  driver_name: string;
  driver_phone: string;
};

export type ShipmentsFilter = {
  status?: string;
  q?: string;
};

export type AddShipmentEventInput = {
  id: string;
  status: ShipmentStatus;
  location: string;
  note: string;
};

export type VehicleStatus = "active" | "available" | "maintenance";

export type Vehicle = {
  id: string;
  plate_number: string;
  vehicle_type: string;
  capacity_tons: number;
  driver_name: string;
  driver_phone: string;
  current_route: string;
  status: VehicleStatus;
  fuel_percent: number;
  last_check_in: string;
};

export type CreateVehicleInput = {
  plate_number: string;
  vehicle_type: string;
  capacity_tons: number;
  driver_name: string;
  driver_phone: string;
  current_route: string;
  status: VehicleStatus;
  fuel_percent: number;
};

export type UpdateVehicleInput = {
  id: string;
  status?: VehicleStatus;
  fuel_percent?: number;
  current_route?: string;
};

export type WarehouseHub = {
  id: string;
  name: string;
  code: string;
  province: string;
  address: string;
  area_sqm: number;
  capacity_pallets: number;
  used_pallets: number;
  manager_name: string;
  phone: string;
  active_trucks: number;
};

export type CreateHubInput = {
  name: string;
  code: string;
  province: string;
  address: string;
  area_sqm: number;
  capacity_pallets: number;
  manager_name: string;
  phone: string;
};

export type UpdateHubInput = {
  id: string;
  used_pallets?: number;
  active_trucks?: number;
};

export type IssueType =
  | "hu_hong"
  | "that_lac"
  | "khach_tu_choi"
  | "cham_giao_thoi_tiet";

export type IncidentStatus = "pending_approval" | "approved" | "resolved";

export type IncidentReport = {
  id: string;
  shipment_id?: string | null;
  tracking_code: string;
  issue_type: IssueType;
  description: string;
  compensation_vnd: number;
  status: IncidentStatus;
  reported_at: string;
};

export type CreateIncidentInput = {
  tracking_code: string;
  issue_type: IssueType;
  description: string;
  compensation_vnd: number;
};

// ── Shipments Hooks ──────────────────────────────────────────────────────────

export function useShipments(filter?: ShipmentsFilter) {
  const wsId = useActiveWorkspace((s) => s.id);
  const params = new URLSearchParams();
  params.set("status", filter?.status ?? "");
  params.set("q", filter?.q ?? "");
  const qStr = `?${params.toString()}`;

  return useQuery<Shipment[]>({
    queryKey: [
      "logistics",
      "shipments",
      wsId,
      filter?.status ?? "",
      filter?.q ?? "",
    ],
    queryFn: () => api<Shipment[]>(`/logistics/shipments${qStr}`),
    enabled: !!wsId,
  });
}

export function useShipment(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Shipment>({
    queryKey: ["logistics", "shipment", wsId, id],
    queryFn: () => api<Shipment>(`/logistics/shipments/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateShipment() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateShipmentInput) =>
      api<Shipment>("/logistics/shipments", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "shipments", wsId] });
    },
  });
}

export function useAddShipmentEvent() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: AddShipmentEventInput) =>
      api<Shipment>(`/logistics/shipments/${id}/events`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["logistics", "shipments", wsId] });
      void qc.invalidateQueries({
        queryKey: ["logistics", "shipment", wsId, vars.id],
      });
    },
  });
}

// ── Vehicles Hooks ───────────────────────────────────────────────────────────

export function useVehicles() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Vehicle[]>({
    queryKey: ["logistics", "vehicles", wsId],
    queryFn: () => api<Vehicle[]>("/logistics/vehicles"),
    enabled: !!wsId,
  });
}

export function useCreateVehicle() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateVehicleInput) =>
      api<Vehicle>("/logistics/vehicles", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "vehicles", wsId] });
    },
  });
}

export function useUpdateVehicle() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateVehicleInput) =>
      api<Vehicle>(`/logistics/vehicles/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "vehicles", wsId] });
    },
  });
}

// ── Hubs Hooks ───────────────────────────────────────────────────────────────

export function useHubs() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<WarehouseHub[]>({
    queryKey: ["logistics", "hubs", wsId],
    queryFn: () => api<WarehouseHub[]>("/logistics/hubs"),
    enabled: !!wsId,
  });
}

export function useCreateHub() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateHubInput) =>
      api<WarehouseHub>("/logistics/hubs", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "hubs", wsId] });
    },
  });
}

export function useUpdateHub() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateHubInput) =>
      api<WarehouseHub>(`/logistics/hubs/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "hubs", wsId] });
    },
  });
}

// ── Incidents Hooks ──────────────────────────────────────────────────────────

export function useIncidents() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<IncidentReport[]>({
    queryKey: ["logistics", "incidents", wsId],
    queryFn: () => api<IncidentReport[]>("/logistics/incidents"),
    enabled: !!wsId,
  });
}

export function useCreateIncident() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateIncidentInput) =>
      api<IncidentReport>("/logistics/incidents", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "incidents", wsId] });
    },
  });
}

export function useApproveIncident() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<IncidentReport>(`/logistics/incidents/${id}/approve`, {
        method: "POST",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "incidents", wsId] });
    },
  });
}

export function useResolveIncident() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<IncidentReport>(`/logistics/incidents/${id}/resolve`, {
        method: "POST",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["logistics", "incidents", wsId] });
    },
  });
}
