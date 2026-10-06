const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000';

const ACCESS_TOKEN_KEY = 'lubriparqueo:access-token';
const REFRESH_TOKEN_KEY = 'lubriparqueo:refresh-token';
const ACCESS_EXPIRES_AT_KEY = 'lubriparqueo:access-expires-at';
const AUTH_PATH = '/api/v1/auth';

export const SESSION_EXPIRED_EVENT = 'lubriparqueo:session-expired';

type ApiTokens = { accessToken: string; refreshToken: string; expiresIn?: number };
type RefreshResponse = ApiTokens & {
  tokenType: string;
  expiresIn: number;
  refreshExpiresIn: number;
};

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getAccessToken() {
  return sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken() {
  return sessionStorage.getItem(REFRESH_TOKEN_KEY);
}

export function getAccessTokenExpiresAt() {
  return sessionStorage.getItem(ACCESS_EXPIRES_AT_KEY);
}

export function saveApiTokens(tokens: ApiTokens) {
  sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
  sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
  if (typeof tokens.expiresIn === 'number') {
    sessionStorage.setItem(
      ACCESS_EXPIRES_AT_KEY,
      new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
    );
  }
}

export function clearApiTokens() {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(ACCESS_EXPIRES_AT_KEY);
}

function errorMessage(status: number, payload: unknown) {
  const serverMessage = typeof payload === 'object' && payload !== null &&
    'message' in payload && typeof payload.message === 'string'
    ? payload.message
    : '';
  if (status === 403) return 'No tienes permiso para realizar esta accion.';
  if (status === 401) return 'La sesion no es valida.';
  return serverMessage || 'No se pudo completar la solicitud. Intenta de nuevo.';
}

async function parseError(response: Response) {
  try { return errorMessage(response.status, await response.json()); }
  catch { return errorMessage(response.status, null); }
}

async function renewAccessToken() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  const response = await fetch(`${API_BASE_URL.replace(/\/$/, '')}${AUTH_PATH}/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!response.ok) {
    clearApiTokens();
    return false;
  }
  saveApiTokens(await response.json() as RefreshResponse);
  return true;
}

async function execute(path: string, options: RequestInit | undefined, signal: AbortSignal) {
  const headers = new Headers(options?.headers);
  if (options?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const accessToken = getAccessToken();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(`${API_BASE_URL.replace(/\/$/, '')}${path}`, {
    ...options,
    headers,
    credentials: 'include',
    signal,
  });
}

export async function apiRequest<TResponse>(
  path: string,
  options?: RequestInit,
): Promise<TResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  try {
    let response = await execute(path, options, signal);
    const isAuthAction = path === `${AUTH_PATH}/login` || path === `${AUTH_PATH}/refresh`;
    if (response.status === 401 && !isAuthAction && await renewAccessToken()) {
      response = await execute(path, options, signal);
    }
    if (!response.ok) {
      if (response.status === 401 && !isAuthAction) {
        clearApiTokens();
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      throw new ApiError(response.status, await parseError(response));
    }
    if (response.status === 204) return undefined as TResponse;
    return await response.json() as TResponse;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error('No pudimos conectar con el servidor. Revisa tu conexion e intenta de nuevo.');
  } finally {
    window.clearTimeout(timeout);
  }
}
