import { expect, test, type Page } from '@playwright/test';

type ApiRole = 'ADMINISTRATOR' | 'MANAGEMENT' | 'GUARDIAN_AUTHORIZED' | 'FINANCE';
type TestUser = { id: string; username: string; fullName: string; roles: ApiRole[] };

const manager: TestUser = {
  id: 'manager', username: 'gerencia', fullName: 'Gerencia', roles: ['ADMINISTRATOR'],
};

async function mockAuth(page: Page, options: {
  user?: TestUser;
  expiresIn?: number;
  badLogin?: boolean;
  badLogout?: boolean;
  offline?: boolean;
} = {}) {
  let authenticated = !!options.user;
  const expiresIn = (options.expiresIn ?? 600000) / 1000;
  if (options.user) {
    await page.addInitScript(({ expiry }) => {
      sessionStorage.setItem('lubriparqueo:access-token', 'access-test');
      sessionStorage.setItem('lubriparqueo:refresh-token', 'refresh-test');
      sessionStorage.setItem('lubriparqueo:access-expires-at', new Date(Date.now() + expiry).toISOString());
    }, { expiry: options.expiresIn ?? 600000 });
  }
  await page.route('http://localhost:8000/**', async route => {
    if (options.offline) { await route.abort('failed'); return; }
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/login') {
      if (options.badLogin) { await route.fulfill({ status: 401, json: {} }); return; }
      authenticated = true;
      await route.fulfill({ status: 201, json: {
        accessToken: 'access-test', refreshToken: 'refresh-test', tokenType: 'Bearer',
        expiresIn, refreshExpiresIn: 2592000, user: options.user ?? manager,
      } });
      return;
    }
    if (path === '/api/v1/auth/logout') {
      if (options.badLogout) { await route.fulfill({ status: 500, json: {} }); return; }
      authenticated = false;
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }
    if (path === '/api/v1/auth/refresh') {
      await route.fulfill({ status: authenticated ? 200 : 401, json: authenticated ? {
        accessToken: 'access-renewed', refreshToken: 'refresh-renewed', tokenType: 'Bearer',
        expiresIn: 900, refreshExpiresIn: 2592000, user: options.user ?? manager,
      } : {} });
      return;
    }
    await route.fulfill({ status: authenticated ? 200 : 401,
      json: authenticated ? { ...(options.user ?? manager), email: null, status: 'ACTIVE' } : {} });
  });
}

test('acceso, restauracion de sesion y cierre', async ({ page }) => {
  await mockAuth(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Iniciar sesion' })).toBeVisible();
  await page.getByLabel('Usuario o correo').fill('gerencia');
  await page.getByLabel('Contrasena', { exact: true }).fill('contrasena-de-prueba');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesion' }).click();
  await expect(page.getByRole('heading', { name: 'Iniciar sesion' })).toBeVisible();
});

test('credenciales incorrectas conservan formulario y muestran error', async ({ page }) => {
  await mockAuth(page, { badLogin: true }); await page.goto('/');
  await page.getByLabel('Usuario o correo').fill('incorrecto');
  await page.getByLabel('Contrasena', { exact: true }).fill('incorrecta');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Usuario, correo o contrasena incorrectos.');
  await expect(page.getByRole('button', { name: 'Ingresar', exact: true })).toBeEnabled();
});

test('usuario financiero no tiene acciones administrativas', async ({ page }) => {
  await mockAuth(page, { user: { id: 'finance', username: 'finance', fullName: 'Finanzas', roles: ['FINANCE'] } });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Inquilinos', exact: false })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Parqueo Espacios y vehiculos' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cerrar sesion' })).toBeEnabled();
});

test('Billy ve sus secciones operativas sin informacion consolidada', async ({ page }) => {
  await mockAuth(page, { user: { id: 'billy', username: 'billy', fullName: 'Billy', roles: ['GUARDIAN_AUTHORIZED'] } });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Lino', exact: true })).toHaveCount(0);
  await expect(page.getByText('Edgar Esquivel', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Dashboard/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pagos Cobros y abonos' }).click();
  await expect(page.getByText('Edgar Esquivel', { exact: true })).toHaveCount(0);
});

test('sesion expirada regresa al acceso', async ({ page }) => {
  await mockAuth(page, { user: manager, expiresIn: 2500 }); await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Iniciar sesion' })).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('alert')).toHaveText('Tu sesion vencio. Inicia sesion nuevamente.');
});

test('fallo de red muestra error recuperable', async ({ page }) => {
  await mockAuth(page, { user: manager, offline: true }); await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('No pudimos conectar');
  await expect(page.getByRole('button', { name: 'Reintentar conexion' })).toBeVisible();
});

test('fallo de logout no simula cierre exitoso', async ({ page }) => {
  await mockAuth(page, { user: manager, badLogout: true }); await page.goto('/');
  await page.getByRole('button', { name: 'Cerrar sesion' }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo completar');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
});

test('login legible en desktop y mobile', async ({ page }, testInfo) => {
  await mockAuth(page);
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size); await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Iniciar sesion' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`login-${size.width}.png`), fullPage: true });
  }
});
