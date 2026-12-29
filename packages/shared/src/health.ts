export type ServiceStatus = "up" | "down";

export interface HealthResponse {
  status: "ok" | "degraded";
  services: { postgres: ServiceStatus; redis: ServiceStatus };
}
