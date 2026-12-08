# Genera tests/fixtures/movimientos.xlsx (datos sintéticos) con el formato de "plantilla presupuesto":
# pestaña "Movimientos" (extracto) + pestaña "Hoja 1" (presupuesto). Uso: python3 tests/fixtures/make_movimientos.py
import datetime, pathlib
from openpyxl import Workbook

wb = Workbook()
ws = wb.active
ws.title = 'Movimientos'
ws.append(['Fecha', 'Movimiento', 'Valor', 'Llave destino', 'Nombre de quien recibe', 'Entidad destino', 'Categoría', 'Descripción', 'Por revisar'])
rows = [
    ('2026-12-07', 'Agua', 223535, '', ''),
    ('2026-12-06', 'Compra TEATRO BOLETAS', -45000, 'Otros', 'Tickets'),
    ('2026-12-05', 'Compra DROGUERIA SALUDABLE', -14600, 'Salud', 'Farmacia'),
    ('2026-12-03', 'Compra DROGUERIA SALUDABLE', -15500, 'Por clasificar', ''),
    ('2026-12-02', 'Compra TIENDA D1 CENTRO', -28180, 'Alimentacion', 'Mercado'),
    ('2026-11-30', 'Rendimientos financieros', 14.89, 'Ingresos', 'Rendimientos'),
    ('2026-11-26', 'Pago a Inmobiliaria XYZ', -1827900, 'Gastos Fijos', 'Arriendo'),
]
for date, mov, val, cat, desc in rows:
    ws.append([datetime.datetime.fromisoformat(date), mov, val, '', '', '', cat, desc, ''])
    ws.cell(ws.max_row, 1).number_format = 'dd/mm/yyyy'
    ws.cell(ws.max_row, 3).number_format = '"$"#,##0.00;-"$"#,##0.00'

b = wb.create_sheet('Hoja 1')
b.append(['Categoría', 'Descripción', 'Presupuesto', 'Presupuesto'])
for row in [
    ('Gastos Fijos', 'Arriendo', 1635900, 1635900),
    ('Gastos Fijos', 'Administracion', 192000, 192000),
    ('Servicios', 'Agua', 223535, 223535),
    ('Alimentacion', 'Mercado', 700000, 700000),
]:
    b.append(list(row))
wb.save(pathlib.Path(__file__).with_name('movimientos.xlsx'))
