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
    if (path === '/api/v1/billing/monthly-control') {
      const period = new URL(route.request().url()).searchParams.get('period');
      const hasCharge = period === '2026-10';
      await route.fulfill({ json: { period, items: [{
        customerId: billyCustomer.id, customerName: billyCustomer.legalName,
        guardianName: null, paymentSchedule: 'ADVANCE',
        expectedAmount: hasCharge ? '500.00' : '0.00',
        paidAmount: hasCharge ? '250.00' : '0.00',
        balance: hasCharge ? '250.00' : '0.00',
        dueDate: hasCharge ? '2026-10-05' : null, status: hasCharge ? 'PARTIAL' : 'NO_CHARGE',
      }] } });
      return;
    }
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
    if (path === '/api/v1/lease-contracts') {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON();
        await route.fulfill({ status: 201, json: {
          ...input, id: '80000000-0000-4000-8000-000000000002', endDate: null,
          currencyCode: 'GTQ', status: 'DRAFT', notes: null,
        } });
        return;
      }
      await route.fulfill({ status: 200, json: {
        items: [{
          id: '80000000-0000-4000-8000-000000000001', contractNumber: 'CONTR-2026-001',
          customerId: billyCustomer.id, rentalUnitId: '90000000-0000-4000-8000-000000000001',
          startDate: '2026-01-01', endDate: null, paymentSchedule: 'ADVANCE', billingDay: 15,
          monthlyAmount: '1500.00', currencyCode: 'GTQ', status: 'ACTIVE', notes: 'Local principal',
          createdBy: manager.id, createdAt: '2026-01-01T12:00:00Z', updatedAt: '2026-01-01T12:00:00Z',
        }], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      } });
      return;
    }
    if (/^\/api\/v1\/lease-contracts\/[^/]+\/activate$/.test(path)) {
      await route.fulfill({ status: 200, json: {
        id: path.split('/')[4], status: 'ACTIVE',
      } });
      return;
    }
    if (/^\/api\/v1\/lease-contracts\/[^/]+$/.test(path) && route.request().method() === 'PATCH') {
      await route.fulfill({ status: 200, json: {
        ...route.request().postDataJSON(), id: path.split('/')[4], status: 'ACTIVE',
      } });
      return;
    }
    if (path === '/api/v1/rental-units') {
      await route.fulfill({ status: 200, json: {
        items: [{
          id: '90000000-0000-4000-8000-000000000001', code: 'LOCAL-01', name: 'Local principal',
          unitType: 'COMMERCIAL_UNIT', status: 'AVAILABLE', referenceMonthlyAmount: '1500.00', description: null,
        }], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      } });
      return;
    }
    if (path.endsWith('/billing-summary')) {
      await route.fulfill({ status: 200, json: {
        originalAmount: '1050.00', appliedAmount: '800.00', balance: '250.00',
        creditAvailable: '0.00', counts: { PARTIAL: 1 },
      } });
      return;
    }
    if (path.endsWith('/obligations')) {
      await route.fulfill({ status: 200, json: {
        items: [{
          id: '40000000-0000-4000-8000-000000000001', customerId: billyCustomer.id,
          billingPeriod: '2026-10-01', sourceType: 'LEASE',
          sourceId: '80000000-0000-4000-8000-000000000001', description: 'Alquiler octubre 2026',
          originalAmount: '1050.00', appliedAmount: '800.00', balance: '250.00',
          currencyCode: 'GTQ', dueDate: '2026-10-05', lifecycleStatus: 'ACTIVE',
          derivedStatus: 'PARTIAL', cancellationReason: null,
          createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z',
        }],
        pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      } });
      return;
    }
    if (path.endsWith('/payments/preview')) {
      const input = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: {
        totalAmount: input.totalAmount, totalApplied: input.totalAmount,
        unappliedAmount: '0.00', allocations: [{
          obligationId: '40000000-0000-4000-8000-000000000001', billingPeriod: '2026-10-01',
          balanceBefore: '250.00', appliedAmount: input.totalAmount, balanceAfter: '50.00',
        }],
      } });
      return;
    }
    if (path.endsWith('/payments') && route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: {
        payment: {
          id: '60000000-0000-4000-8000-000000000001', paymentNumber: '1001',
          customerId: billyCustomer.id, receivedAt: '2026-10-07T12:00:00Z',
          totalAmount: input.totalAmount, appliedAmount: input.totalAmount, unappliedAmount: '0.00',
          currencyCode: 'GTQ', paymentMethod: input.paymentMethod, externalReference: null,
          notes: input.notes ?? null, sourceChannel: 'WEB', status: 'CONFIRMED', receivedBy: manager.id,
        },
        allocations: [], totalApplied: input.totalAmount, unappliedAmount: '0.00',
      } });
      return;
    }
    if (path.endsWith('/payments') && route.request().method() === 'GET') {
      await route.fulfill({ status: 200, json: {
        items: [{
          id: '60000000-0000-4000-8000-000000000001', paymentNumber: '1001',
          customerId: billyCustomer.id, receivedAt: '2026-10-07T12:00:00Z',
          totalAmount: '200.00', appliedAmount: '200.00', unappliedAmount: '0.00',
          currencyCode: 'GTQ', paymentMethod: 'CASH', externalReference: null,
          notes: null, sourceChannel: 'WEB', status: 'CONFIRMED', receivedBy: manager.id,
        }],
        pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      } });
      return;
    }
    if (path.startsWith('/api/v1/customer-payments/') && route.request().method() === 'GET') {
      await route.fulfill({ status: 200, json: {
        payment: {
          id: '60000000-0000-4000-8000-000000000001', paymentNumber: '1001',
          customerId: billyCustomer.id, receivedAt: '2026-10-07T12:00:00Z',
          totalAmount: '200.00', appliedAmount: '200.00', unappliedAmount: '0.00',
          currencyCode: 'GTQ', paymentMethod: 'CASH', externalReference: 'REC-1001',
          notes: 'Pago de prueba', sourceChannel: 'WEB', status: 'CONFIRMED', receivedBy: manager.id,
        },
        allocations: [{
          id: '70000000-0000-4000-8000-000000000001',
          paymentId: '60000000-0000-4000-8000-000000000001',
          obligationId: '40000000-0000-4000-8000-000000000001',
          billingPeriod: '2026-10-01', originalAmount: '250.00', appliedAmount: '200.00', status: 'ACTIVE',
        }],
        totalApplied: '200.00', unappliedAmount: '0.00',
      } });
      return;
    }
    if (path.endsWith('/void') && route.request().method() === 'POST') {
      await route.fulfill({ status: 200, json: {
        payment: {
          id: '60000000-0000-4000-8000-000000000001', paymentNumber: '1001',
          customerId: billyCustomer.id, receivedAt: '2026-10-07T12:00:00Z',
          totalAmount: '200.00', appliedAmount: '0.00', unappliedAmount: '0.00',
          currencyCode: 'GTQ', paymentMethod: 'CASH', externalReference: 'REC-1001',
          notes: 'Pago de prueba', sourceChannel: 'WEB', status: 'VOIDED', receivedBy: manager.id,
          voidReason: route.request().postDataJSON().reason,
        },
        allocationsReversed: true,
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
  await expect(page.locator('.monthly-control-table').getByRole('columnheader', { name: 'Plan' })).toBeVisible();
  await expect(page.locator('.monthly-control-table').getByText('Anticipado', { exact: true })).toBeVisible();
  await expect(page.getByText('Edgar Esquivel', { exact: true })).toHaveCount(0);
});

test('cobro cruzado conserva la clave al reintentar una confirmacion', async ({ page }) => {
  await mockAuth(page, { user: { id: 'billy', username: 'billy', fullName: 'Billy', roles: ['GUARDIAN_AUTHORIZED'] } });
  const id = '10000000-0000-4000-8000-000000000002';
  const keys: string[] = [];
  await page.route(`**/billing/cross-collection/${id}`, route =>
    route.fulfill({ json: { customerId: id, customerName: 'Cliente Lino' } }));
  await page.route(`**/customers/${id}/payments/preview`, route =>
    route.fulfill({ json: { totalAmount: '12.00', totalApplied: '10.00', unappliedAmount: '2.00', allocations: [] } }));
  await page.route(`**/customers/${id}/payments`, route => {
    expect(route.request().postDataJSON()).toMatchObject({ crossCollection: true, totalAmount: '12' });
    keys.push(route.request().headers()['idempotency-key']);
    return keys.length === 1 ? route.abort() : route.fulfill({ status: 201, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pagos Cobros y abonos' }).click();
  await page.getByRole('tab', { name: 'Cobro cruzado' }).click();
  await page.getByLabel('Referencia del inquilino').fill(id);
  await page.getByLabel('Monto', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'Previsualizar cobro' }).click();
  await expect(page.getByText('Saldo a favor Q 2.00')).toBeVisible();
  const confirm = page.getByRole('button', { name: 'Confirmar cobro' });
  await confirm.click();
  await expect(page.getByText(/No pudimos conectar/)).toBeVisible();
  await confirm.click();
  await expect(page.getByText('Cobro cruzado registrado.')).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0], keys[0]]);
});

test('pagos calcula la aplicacion antes de registrar', async ({ page }) => {
  await mockAuth(page, { user: manager });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pagos Cobros y abonos' }).click();
  await expect(page.getByRole('heading', { name: 'Control mensual de inquilinos' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Control mensual' })).toHaveAttribute('aria-selected', 'true');
  const monthlyTable = page.locator('.monthly-control-table');
  await page.getByLabel('Mes del control').fill('2026-10');
  await expect(monthlyTable.getByText('Cliente Billy', { exact: true })).toBeVisible();
  await expect(monthlyTable.locator('td.pending')).toHaveText('Q 250.00');
  await expect(monthlyTable.getByText('Parcial', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Encargado')).toBeVisible();
  await expect(monthlyTable.getByRole('button', { name: 'Inquilino' })).toBeVisible();
  await expect(monthlyTable.getByRole('button', { name: 'Pendiente' })).toBeVisible();
  await page.getByLabel('Encargado').selectOption({ label: 'Sin encargado' });
  await expect(monthlyTable.getByText('Cliente Billy', { exact: true })).toBeVisible();
  await page.getByLabel('Mes del control').fill('2026-11');
  await expect(monthlyTable.getByText('Sin cargo', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Cuenta individual' }).click();
  await expect(page.getByRole('tab', { name: 'Cuenta individual' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Obligaciones', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historial de pagos' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1001', exact: true })).toBeVisible();
  await expect(page.getByText('Confirmado', { exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Crédito a favor' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver pago 1001' }).click();
  await expect(page.getByRole('dialog').getByText('REC-1001')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Pago de prueba')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Ver pago 1001' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Anular pago' }).click();
  await page.getByLabel('Motivo de anulación').fill('Pago registrado por error');
  await page.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(page.getByText('Pago No. 1001 anulado correctamente.', { exact: true })).toBeVisible();
  await page.getByLabel('Filtrar por estado').selectOption('VOIDED');
  await expect(page.getByRole('heading', { name: 'Sin pagos para estos filtros' })).toBeVisible();
  await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
  await expect(page.getByText('0 de 1', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: /Seleccionar octubre de 2026/i }).check();
  await expect(page.getByText('1 de 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Deuda seleccionada').locator('..').getByText('Q 250.00')).toBeVisible();
  await page.getByRole('button', { name: 'Preparar cobro' }).click();
  await expect(page.getByLabel('Monto pagado')).toHaveValue('250.00');
  await page.getByLabel('Monto pagado').fill('200.00');
  await page.getByRole('button', { name: 'Ver aplicación del pago' }).click();
  const previewDialog = page.getByRole('dialog');
  await expect(previewDialog.getByRole('heading', { name: 'Distribución del pago' })).toBeVisible();
  await expect(previewDialog.getByText('Quedará pendiente').locator('..').getByText('Q 50.00')).toBeVisible();
  await previewDialog.getByRole('button', { name: 'Confirmar y registrar pago' }).click();
  await expect(page.getByText('Pago No. 1001 registrado correctamente.', { exact: true })).toBeVisible();
});

test('administracion crea, edita y desactiva un inquilino', async ({ page }) => {
  await mockAuth(page, { user: manager }); await page.goto('/');
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await page.getByRole('button', { name: 'Nuevo inquilino' }).click();
  await page.getByLabel('Nombre completo o razon social').fill('Nuevo Cliente');
  await page.getByLabel('Responsable').selectOption({ label: 'Billy' });
  await page.getByLabel('Telefono').fill('5555-0202');
  await page.getByLabel('Mensualidad').fill('750');
  await page.getByLabel('Espacio o local').selectOption({ label: 'LOCAL-01 - Local principal' });
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Nuevo Cliente', { exact: true })).toBeVisible();
  await expect(page.getByText('Billy', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Editar Nuevo Cliente' }).click();
  await page.getByLabel('Nombre completo o razon social').fill('Cliente Editado');
  await page.getByLabel('Telefono').fill('');
  await expect(page.getByLabel('Mensualidad')).toBeDisabled();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cliente Editado', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Inquilinos', exact: false }).click();
  await page.getByRole('button', { name: 'Editar Cliente Editado' }).click();
  await expect(page.getByLabel('Telefono')).toHaveValue('');
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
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
