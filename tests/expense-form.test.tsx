// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExpenseForm } from '../src/components/ExpenseForm'
import { parseAmount, todayISO } from '../src/lib/format'
import type { Category } from '../shared/types'

const categories: Category[] = [
  { id: 'c1', name: 'Alimentación', icon: '🛒', color: '#f47230', type: 'variable' },
  { id: 'c2', name: 'Transporte', icon: '🚌', color: '#00b894', type: 'variable' },
]

describe('parseAmount (montos escritos en formato colombiano)', () => {
  it.each([
    ['45000', 45000], ['45.000', 45000], ['1.250.000', 1250000], ['12500,5', 12500.5],
    ['1.234,56', 1234.56], ['$ 20.000', 20000], ['10.5', 10.5], ['', NaN],
  ])('%s → %s', (input, expected) => expect(parseAmount(input)).toBe(expected))
})

describe('ExpenseForm (registro rápido)', () => {
  it('usa teclado numérico y fecha de hoy por defecto', () => {
    render(<ExpenseForm categories={categories} onSubmit={vi.fn()} />)
    expect(screen.getByLabelText('Monto')).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByLabelText('Fecha')).toHaveValue(todayISO())
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })

  it('valida monto y categoría antes de enviar', async () => {
    const onSubmit = vi.fn()
    render(<ExpenseForm categories={categories} onSubmit={onSubmit} />)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }))
    expect(screen.getByRole('alert')).toHaveTextContent('monto')
    await userEvent.type(screen.getByLabelText('Monto'), '20.000')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }))
    expect(screen.getByRole('alert')).toHaveTextContent('categoría')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('envía los datos normalizados', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<ExpenseForm categories={categories} onSubmit={onSubmit} />)
    await userEvent.type(screen.getByLabelText('Monto'), '1.250.000')
    await userEvent.click(screen.getByRole('radio', { name: /Transporte/ }))
    await userEvent.click(screen.getByRole('button', { name: /Crédito/ }))
    await userEvent.type(screen.getByLabelText('Descripción'), '  Taxi aeropuerto ')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }))
    expect(onSubmit).toHaveBeenCalledWith({
      amount: 1_250_000, category_id: 'c2', date: todayISO(), description: 'Taxi aeropuerto', payment_method: 'credito',
    })
  })

  it('muestra el error del servidor', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('Sin conexión'))
    render(<ExpenseForm categories={categories} onSubmit={onSubmit} />)
    await userEvent.type(screen.getByLabelText('Monto'), '5000')
    await userEvent.click(screen.getByRole('radio', { name: /Alimentación/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')
  })
})
