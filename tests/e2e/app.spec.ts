import { expect, test, type Page } from '@playwright/test'

const unique = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e5)}@finanzapp.test`

async function register(page: Page) {
  await page.goto('/registro')
  await page.getByLabel('Nombre').fill('Prueba E2E')
  await page.getByLabel('Correo electrónico').fill(unique())
  await page.getByLabel('Contraseña').fill('clave-segura-123')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('heading', { name: /Hola, Prueba/ })).toBeVisible()
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

test('rutas privadas redirigen al login', async ({ page }) => {
  await page.goto('/presupuestos')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
  await noHorizontalOverflow(page)
})

test('flujo completo: registro, gasto rápido, presupuesto con semáforo, historial y analítica', async ({ page }) => {
  await register(page)
  await noHorizontalOverflow(page)

  // Registro rápido de gasto desde el botón +
  await page.getByRole('button', { name: /Registrar gasto|Nuevo gasto/ }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo gasto' })
  await expect(sheet.getByLabel('Monto')).toHaveAttribute('inputmode', 'decimal')
  await sheet.getByLabel('Monto').fill('45.000')
  await sheet.getByRole('radio', { name: /Alimentación/ }).click()
  await sheet.getByLabel('Descripción').fill('Mercado semanal')
  await sheet.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('spent-total')).toContainText('45.000')
  await expect(page.getByText('Mercado semanal')).toBeVisible()

  // Presupuesto: límite de 50.000 → 90 % → amarillo
  await page.getByRole('link', { name: 'Presupuesto' }).click()
  await page.getByRole('button', { name: /Alimentación/ }).first().click()
  await page.getByLabel('Límite mensual').fill('50000')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const row = page.getByTestId('budget-row').filter({ hasText: 'Alimentación' })
  await expect(row).toContainText('Cerca del límite')
  await expect(row).toContainText('Quedan')
  await noHorizontalOverflow(page)

  // Otro gasto lo pasa a rojo
  await page.getByRole('button', { name: /Registrar gasto|Nuevo gasto/ }).first().click()
  await page.getByLabel('Monto').fill('10000')
  await page.getByRole('radio', { name: /Alimentación/ }).click()
  await page.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(row).toContainText('Excedido')

  // Inicio muestra el presupuesto total y el disponible
  await page.getByRole('link', { name: 'Inicio' }).click()
  await expect(page.getByTestId('budget-total')).toHaveText(/50/)
  await expect(page.getByText('Presupuesto total')).toBeVisible()
  await noHorizontalOverflow(page)

  // Historial filtrable
  await page.getByRole('link', { name: 'Movimientos' }).click()
  await expect(page.getByTestId('expense-row')).toHaveCount(2)
  await page.getByLabel('Buscar').fill('mercado')
  await expect(page.getByTestId('expense-row')).toHaveCount(1)
  await noHorizontalOverflow(page)

  // Analítica
  await page.getByRole('link', { name: 'Análisis' }).click()
  await expect(page.getByRole('heading', { name: '¿En qué se va tu dinero?' })).toBeVisible()
  await expect(page.getByText('superó su presupuesto')).toBeVisible()
  await noHorizontalOverflow(page)
  await page.screenshot({ path: `test-results/analitica-${test.info().project.name}.png`, fullPage: true })

  // La sesión persiste al recargar (SPA)
  await page.reload()
  await expect(page.getByRole('heading', { name: '¿En qué se va tu dinero?' })).toBeVisible()
})

test('navegación inferior en móvil y lateral en escritorio', async ({ page }, info) => {
  await register(page)
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  const box = (await nav.boundingBox())!
  const vp = page.viewportSize()!
  if (info.project.name === 'movil') {
    expect(box.y + box.height).toBeGreaterThanOrEqual(vp.height - 2)
    expect(box.width).toBeGreaterThanOrEqual(vp.width - 2)
  } else {
    expect(box.x).toBe(0)
    expect(box.width).toBeLessThan(300)
  }
  await page.screenshot({ path: `test-results/inicio-${info.project.name}.png` })
})
