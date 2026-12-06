// Lectura de archivos en el navegador (el archivo nunca sale del dispositivo; solo se envían los movimientos elegidos).
import type { TextItem } from '../../shared/statement'
import type { Cell } from '../../shared/sheet'
import { parseCsv } from '../../shared/csv'

/** Extrae los fragmentos de texto con posición de cada página de un PDF. */
export async function readPdfItems(file: File): Promise<TextItem[][]> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const pages: TextItem[][] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    pages.push(
      content.items
        .filter((it): it is Extract<typeof it, { str: string }> => 'str' in it)
        .map((it) => ({ str: it.str, x: Math.round(it.transform[4]), y: Math.round(it.transform[5]), w: Math.round(it.width) })),
    )
  }
  return pages
}

export interface WorkbookSheet {
  name: string
  rows: Cell[][]
}

/** Lee un .xlsx (todas las hojas) o un .csv. */
export async function readWorkbook(file: Blob, name = ''): Promise<WorkbookSheet[]> {
  if (/\.csv$/i.test(name) || file.type === 'text/csv') return [{ name: name || 'CSV', rows: parseCsv(await file.text()) }]
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  const sheets = await readXlsxFile(file)
  return sheets.map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }))
}

