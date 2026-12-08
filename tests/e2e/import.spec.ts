import { expect, test, type Page } from '@playwright/test'

const unique = () => `e2e-imp-${Date.now()}-${Math.floor(Math.random() * 1e5)}@finanzapp.test`

async function register(page: Page) {
  await page.goto('/registro')
  await page.getByLabel('Nombre').fill('Importador')
  await page.getByLabel('Correo electrónico').fill(unique())
  await page.getByLabel('Contraseña').fill('clave-segura-123')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('heading', { name: /Hola, Importador/ })).toBeVisible()
}

const CSV = [
  'Categoría;Concepto;Octubre;Noviembre',
  'Vivienda;Arriendo;1.500.000;1.600.000',
  ';Administración;200.000;210.000',
  'Mascotas;Comida perro;80.000;95.000',
  ';Total;1.780.000;1.905.000',
].join('\n')

test('importar hoja como movimientos y presupuesto (opción por defecto)', async ({ page }) => {
  await register(page)
  await page.goto('/importar')
  await page.getByRole('tab', { name: /Hoja de cálculo/ }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
  await expect(page.getByLabel('Importar como')).toHaveValue('both')
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page.getByText(/Importados 3 gastos y presupuesto de/)).toBeVisible()
  await page.goto('/presupuestos')
  await expect(page.getByText('Vivienda').first()).toBeVisible()
  await expect(page.getByText(/1\.810\.000/).first()).toBeVisible()
  await page.goto('/movimientos')
  await expect(page.getByText('Arriendo')).toBeVisible()
})

test('importar hoja (última columna) como gastos y empezar de cero', async ({ page }) => {
  await register(page)
  await page.goto('/importar')
  await page.getByRole('tab', { name: /Hoja de cálculo/ }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
  await expect(page.getByLabel('Columna (mes)')).toHaveValue('3')
  await expect(page.getByText('Arriendo')).toBeVisible()
  await expect(page.getByText('Total', { exact: true })).toHaveCount(0)
  await page.getByLabel('Importar como').selectOption('expenses')
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page.getByText(/Importados 3 gastos/)).toBeVisible()

  // Reimportar no duplica
  await page.goto('/importar')
  await page.getByRole('tab', { name: /Hoja de cálculo/ }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
  await page.getByLabel('Importar como').selectOption('expenses')
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page.getByText(/Importados 0 gastos \(3 ya existían\)/)).toBeVisible()

  await page.goto('/movimientos')
  await expect(page.getByText('Comida perro')).toBeVisible()

  // Empezar de cero
  await page.goto('/ajustes')
  await page.getByRole('button', { name: /Borrar todos mis datos/ }).click()
  const borrar = page.getByRole('button', { name: 'Borrar todo' })
  await expect(borrar).toBeDisabled()
  await page.getByLabel('Escribe BORRAR para confirmar').fill('BORRAR')
  await borrar.click()
  await expect(page.getByText('Listo, empezaste de cero')).toBeVisible()
  await page.goto('/movimientos')
  await expect(page.getByText('Comida perro')).toHaveCount(0)
})
