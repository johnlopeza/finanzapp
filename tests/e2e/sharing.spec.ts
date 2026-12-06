import { expect, test, type Browser, type Page } from '@playwright/test'

async function newUser(browser: Browser, name: string) {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const email = `${name.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e5)}@finanzapp.test`
  await page.goto('/registro')
  await page.getByLabel('Nombre').fill(name)
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña').fill('clave-segura-123')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('heading', { name: new RegExp(`Hola, ${name}`) })).toBeVisible()
  return { page, email }
}

async function addExpense(page: Page, amount: string, category: string, desc: string) {
  await page.getByRole('button', { name: /Registrar gasto|Nuevo gasto/ }).first().click()
  await page.getByLabel('Monto').fill(amount)
  await page.getByRole('radio', { name: new RegExp(category) }).click()
  await page.getByLabel('Descripción').fill(desc)
  await page.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

test('compartir finanzas con la pareja: ella ve y edita, se ve quién registró', async ({ browser }) => {
  const john = await newUser(browser, 'John')
  const ana = await newUser(browser, 'Ana')

  // John comparte con Ana desde Ajustes
  await john.page.getByRole('link', { name: 'Ajustes' }).click()
  await john.page.getByLabel('Correo de la persona').fill(ana.email)
  await john.page.getByRole('button', { name: 'Compartir' }).click()
  await expect(john.page.getByTestId('share-members')).toContainText('Ana')
  await john.page.getByRole('link', { name: 'Inicio' }).click()
  await addExpense(john.page, '100000', 'Vivienda', 'Gas')

  // Ana recarga, ve el selector y cambia a las finanzas de John
  await ana.page.reload()
  const selector = ana.page.getByLabel('Finanzas de')
  await expect(selector).toBeVisible()
  await selector.selectOption({ label: 'John' })
  await expect(ana.page.getByRole('heading', { name: 'Finanzas de John' })).toBeVisible()
  await expect(ana.page.getByTestId('spent-total')).toContainText('100.000')

  // Ana registra un gasto en las finanzas de John
  await addExpense(ana.page, '25000', 'Alimentación', 'Pan y leche')
  await expect(ana.page.getByTestId('spent-total')).toContainText('125.000')

  // John lo ve, marcado como registrado por Ana
  await john.page.reload()
  await expect(john.page.getByTestId('spent-total')).toContainText('125.000')
  await expect(john.page.getByTestId('expense-row').filter({ hasText: 'Pan y leche' })).toContainText('por Ana')

  // Las finanzas propias de Ana siguen vacías
  await ana.page.getByLabel('Finanzas de').selectOption({ index: 0 })
  await expect(ana.page.getByTestId('spent-total')).toContainText('$ 0')

  // John quita el acceso; Ana deja de ver el selector
  await john.page.getByRole('link', { name: 'Ajustes' }).click()
  john.page.once('dialog', (d) => d.accept())
  await john.page.getByRole('button', { name: 'Quitar' }).click()
  await expect(john.page.getByTestId('share-members')).toHaveCount(0)
  await ana.page.reload()
  await expect(ana.page.getByLabel('Finanzas de')).toHaveCount(0)
})
