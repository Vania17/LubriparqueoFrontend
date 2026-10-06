import { expect, test, type Page } from '@playwright/test';

type ApiRole = 'ADMINISTRATOR' | 'MANAGEMENT' | 'GUARDIAN_AUTHORIZED' | 'FINANCE';
type TestUser = { id: string; username: string; fullName: string; roles: ApiRole[] };

const manager: TestUser = {
  id: 'manager', username: 'gerencia', fullName: 'Gerencia', roles: ['ADMINISTRATOR'],
};

const billyCustomer = {
  id: '10000000-0000-4000-8000-000000000001', customerType: 'PERSON',
  legalName: 'Cliente Billy', tradeName: null, taxId: 'CF', phone: '5555-0101',
  email: null, address: null, notes: 'Cliente asignado', isActive: true,
  createdBy: 'manager', createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z',
};

const billyGuardian = {
  id: '20000000-0000-4000-8000-000000000001', username: 'billy',
  fullName: 'Billy', status: 'ACTIVE', roles: ['GUARDIAN_AUTHORIZED'],
};

async function mockAuth(page: Page, options: {
  user?: TestUser;
  expiresIn?: number;
  badLogin?: boolean;
  badLogout?: boolean;
  offline?: boolean;
} = {}) {
  let authenticated = !!options.user;
  let customers = [billyCustomer];
  let currentAssignment: Record<string, Record<string, unknown> | null> = {};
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
    if (path === '/api/v1/users') {
      await route.fulfill({ status: 200, json: {
        items: [billyGuardian], page: 1, pageSize: 100, total: 1, totalPages: 1,
      } });
      return;
    }
    if (path === '/api/v1/customers') {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON();
        const created = { ...billyCustomer, ...input, id: '10000000-0000-4000-8000-000000000002' };
        customers = [...customers, created];
        await route.fulfill({ status: 201, json: created }); return;
      }
      await route.fulfill({ status: 200, json: {
        items: customers, pagination: { page: 1, pageSize: 100, total: customers.length, totalPages: 1 },
      } });
      return;
    }
    if (path.startsWith('/api/v1/customers/')) {
      const id = path.split('/')[4];
      if (path.endsWith('/assignments') && route.request().method() === 'GET') {
        await route.fulfill({ status: 200, json: currentAssignment[id] ? [currentAssignment[id]] : [] });
        return;
      }
      if (path.endsWith('/assignments') || path.endsWith('/assignments/reassign')) {
        const input = route.request().postDataJSON();
        const assignment = {
          id: '30000000-0000-4000-8000-000000000001', customerId: id,
          assignedUserId: input.assignedUserId, assignedUsername: 'billy',
          assignedUserFullName: 'Billy', assignedBy: manager.id,
          assignedByUsername: manager.username, validFrom: '2026-10-06', validTo: null,
          status: 'ACTIVE', notes: null,
        };
        currentAssignment = { ...currentAssignment, [id]: assignment };
        await route.fulfill({ status: path.endsWith('/reassign') ? 200 : 201, json: assignment });
        return;
      }
      if (route.request().method() === 'GET') {
        const customer = customers.find(item => item.id === id);
        await route.fulfill({ status: 200, json: {
          ...customer, currentAssignment: currentAssignment[id] ?? null,
        } });
        return;
      }
      const input = route.request().postDataJSON();
      const isStatus = path.endsWith('/status');
      customers = customers.map(customer => customer.id === id
        ? { ...customer, ...(isStatus ? { isActive: input.isActive } : input) }
        : customer);
      await route.fulfill({ status: 200, json: customers.find(customer => customer.id === id) });
      return;
    }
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
  await expect(page.getByText('Cliente Billy', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nuevo inquilino' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Dashboard/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pagos Cobros y abonos' }).click();
  await expect(page.getByText('Edgar Esquivel', { exact: true })).toHaveCount(0);
});

test('administracion crea, edita y desactiva un inquilino', async ({ page }) => {
  await mockAuth(page, { user: manager }); await page.goto('/');
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await page.getByRole('button', { name: 'Nuevo inquilino' }).click();
  await page.getByLabel('Nombre completo o razon social').fill('Nuevo Cliente');
  await page.getByLabel('Responsable').selectOption({ label: 'Billy' });
  await page.getByLabel('Telefono').fill('5555-0202');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Nuevo Cliente', { exact: true })).toBeVisible();
  await expect(page.getByText('Billy', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Editar Nuevo Cliente' }).click();
  await page.getByLabel('Nombre completo o razon social').fill('Cliente Editado');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cliente Editado', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Desactivar Cliente Editado' }).click();
  await page.getByRole('button', { name: 'Desactivar', exact: true }).click();
  await expect(page.getByText('Inactivo', { exact: true })).toBeVisible();
});

test('administracion asigna un inquilino a Billy', async ({ page }) => {
  await mockAuth(page, { user: manager }); await page.goto('/');
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await page.getByRole('button', { name: 'Editar Cliente Billy' }).click();
  await page.getByRole('button', { name: 'Asignar encargado' }).click();
  await page.getByRole('dialog', { name: 'Asignar encargado' }).locator('select').selectOption({ label: 'Billy' });
  await page.getByRole('button', { name: 'Guardar asignacion' }).click();
  await expect(page.getByText('Billy', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Billy', exact: true })).toBeVisible();
});

test('detalle muestra el historial de asignaciones', async ({ page }) => {
  await mockAuth(page, { user: manager }); await page.goto('/');
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await page.getByRole('button', { name: 'Editar Cliente Billy' }).click();
  await page.getByRole('button', { name: 'Asignar encargado' }).click();
  await page.getByRole('dialog', { name: 'Asignar encargado' }).locator('select').selectOption({ label: 'Billy' });
  await page.getByRole('button', { name: 'Guardar asignacion' }).click();
  await page.getByRole('button', { name: 'Ver detalle de Cliente Billy' }).click();
  await expect(page.getByText('Historial de asignaciones')).toBeVisible();
  await expect(page.getByText('Activa', { exact: true })).toBeVisible();
});

test('listado de inquilinos no se sobrepone en pantalla estrecha', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  await mockAuth(page, { user: manager }); await page.goto('/');
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await expect(page.getByText('Cliente Billy', { exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Telefono' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
