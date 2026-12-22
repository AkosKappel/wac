import {
  AmbulanceDepartmentsApi,
  AmbulanceDeviceListApi,
  AmbulanceDeviceLogListApi,
  AmbulanceFaultsApi,
  AmbulanceMaintenanceApi,
  AmbulanceStatsApi,
  Configuration,
  ResponseError,
} from '../api/ambulance-wl';
import { t } from './i18n';

/** The generated API clients for a base path such as "/api". */
export function apiClients(basePath: string) {
  const configuration = new Configuration({ basePath });
  return {
    devices: new AmbulanceDeviceListApi(configuration),
    logs: new AmbulanceDeviceLogListApi(configuration),
    faults: new AmbulanceFaultsApi(configuration),
    departments: new AmbulanceDepartmentsApi(configuration),
    maintenance: new AmbulanceMaintenanceApi(configuration),
    stats: new AmbulanceStatsApi(configuration),
  };
}

export interface ApiError {
  /** HTTP status; undefined when the server was not reached */
  status?: number;
  message: string;
}

/** The status and message of a failed call; the API answers errors with { status, message }. */
export async function apiError(err: any): Promise<ApiError> {
  if (err instanceof ResponseError) {
    const body = await err.response.json().catch(() => undefined);
    return { status: err.response.status, message: body?.message || err.response.statusText };
  }
  // fetch failures (offline, DNS) come wrapped with the original error as the cause
  return { message: err?.cause?.message || err?.message || t().common.unknownError };
}

/** What the error page shows when a page could not load: `summary`, then the reason. */
export async function loadError(summary: string, err: any): Promise<ApiError> {
  const { status, message } = await apiError(err);
  return { status, message: `${summary}: ${message}` };
}
