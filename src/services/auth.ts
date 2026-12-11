import {
  apiRequest,
  ApiError,
  clearApiTokens,
  getAccessToken,
  getAccessTokenExpiresAt,
  saveApiTokens,
} from './api';
import { parseSession, type AuthSession, type AuthUser, type UserRole } from '../types/auth';

export const demoAuth = import.meta.env.DEV && import.meta.env.VITE_AUTH_MODE === 'demo';
const demoStorageKey = 'lubriparqueo:demo-session';
const authPath = '/api/v1/auth';

type ApiUser = {
  id: string;
  username: string;
  email: string | null;
  fullName: string;
  status: string;
  roles: string[];
};

type LoginResponse = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  refreshExpiresIn: number;
  user: ApiUser;
};

function roleFromApi(roles: string[]): UserRole {
  if (roles.includes('ADMINISTRATOR')) return 'gerente';
  if (roles.includes('MANAGEMENT')) return 'encargada';
  if (roles.includes('GUARDIAN_AUTHORIZED')) return 'encargado';
  return 'consulta';
}

function userFromApi(user: ApiUser): AuthUser {
  const role = roleFromApi(user.roles);
  const identity = `${user.username} ${user.fullName}`.toLowerCase();
  const responsable = role !== 'encargado' ? null
    : identity.includes('billy') ? 'Billy'
      : identity.includes('lino') ? 'Lino'
        : null;
  return {
    id: user.id,
    name: user.fullName || user.username,
    role,
    responsable,
    sections: role === 'encargado'
      ? ['inquilinos', 'pagos', 'parqueo']
      : role === 'consulta'
        ? ['dashboard', 'reportes', ...(user.roles.includes('FINANCE') ? ['contabilidad' as const] : [])]
        : ['dashboard', 'inquilinos', 'pagos', 'parqueo', 'reportes', 'contabilidad'],
  };
}

function sessionFromLogin(response: LoginResponse): AuthSession {
  saveApiTokens(response);
  return parseSession({
    user: userFromApi(response.user),
    expiresAt: new Date(Date.now() + response.expiresIn * 1000).toISOString(),
  });
}

export async function restoreSession(): Promise<AuthSession | null> {
  if (demoAuth) {
    const saved = sessionStorage.getItem(demoStorageKey);
    if (!saved) return null;
    try { return parseSession(JSON.parse(saved)); }
    catch { sessionStorage.removeItem(demoStorageKey); return null; }
  }
  if (!getAccessToken()) return null;
  try {
    const user = await apiRequest<ApiUser>(`${authPath}/me`);
    return parseSession({
      user: userFromApi(user),
      expiresAt: getAccessTokenExpiresAt() ?? new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function signIn(identifier: string, password: string): Promise<AuthSession> {
  try {
    const response = await apiRequest<LoginResponse>(`${authPath}/login`, {
      method: 'POST', body: JSON.stringify({ identifier, password }),
    });
    return sessionFromLogin(response);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw new Error('Usuario, correo o contrasena incorrectos.');
    }
    throw error;
  }
}

export function createDemoSession(profile: string): AuthSession {
  if (!demoAuth) throw new Error('El acceso de prueba no esta habilitado.');
  const profiles: Record<string, { name: string; role: UserRole; responsable: 'Billy' | 'Lino' | null }> = {
    gerente: { name: 'Gerencia', role: 'gerente', responsable: null },
    encargada: { name: 'Administracion', role: 'encargada', responsable: null },
    billy: { name: 'Billy', role: 'encargado', responsable: 'Billy' },
    lino: { name: 'Lino', role: 'encargado', responsable: 'Lino' },
    consulta: { name: 'Usuario de consulta', role: 'consulta', responsable: null },
  };
  const selected = profiles[profile];
  if (!selected) throw new Error('Selecciona un perfil valido.');
  const session: AuthSession = {
    user: { id: `demo-${profile}`, ...selected,
      sections: selected.responsable ? ['inquilinos', 'pagos', 'parqueo']
        : ['dashboard', 'inquilinos', 'pagos', 'parqueo', 'reportes'] },
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  };
  sessionStorage.setItem(demoStorageKey, JSON.stringify(session));
  return session;
}

export function clearDemoSession() { sessionStorage.removeItem(demoStorageKey); }

export async function signOut() {
  if (demoAuth) { clearDemoSession(); return; }
  try { await apiRequest(`${authPath}/logout`, { method: 'POST' }); }
  catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error; }
  finally { clearApiTokens(); }
}
