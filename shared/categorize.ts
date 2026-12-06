// Categorización automática de movimientos bancarios por palabras clave del comercio.
// Devuelve el NOMBRE de una categoría por defecto; la pantalla lo traduce al id de la categoría del usuario.
import type { PaymentMethod } from './types'

const RULES: { category: string; words: RegExp }[] = [
  { category: 'Vivienda', words: /INMOBIL|ARRIEND|ADMINISTRACI[OÓ]N|CONJUNTO|PROPIEDAD HORIZONTAL/ },
  { category: 'Servicios', words: /GASES DEL CARIBE|AIR-?E\b|TRIPLE A|ACUEDUCTO|ACUAVALLE|EPM|ENEL|CODENSA|VANTI|CLARO|MOVISTAR|TIGO|WOM\b|ETB\b|\bUNE\b|COMUNICACION CELULAR|ENERGIA|TELEFON/ },
  { category: 'Entretenimiento', words: /GOOGLE|YOUTUBE|NETFLIX|SPOTIFY|DISNEY|HBO|\bMAX\b(?! GORDOS)|PRIME VIDEO|AMAZON PRIME|APPLE\.COM|ITUNES|CINE|CINEMARK|PROCINAL|STEAM|PLAYSTATION|XBOX|DLOCAL/ },
  { category: 'Transporte', words: /\bEDS\b|TERPEL|PRIMAX|BIOMAX|TEXACO|ESSO|MOBIL|GASOLIN|COMBUSTIBLE|PEAJE|UBER|DIDI|CABIFY|INDRIVE|PARQUEADERO|PARKING|TRANSMILENIO|METRO\b|SOAT|TALLER|LAVAUTOS/ },
  { category: 'Salud', words: /DROGUER|FARMA|COLMEDICA|MEDIC|CLINICA|HOSPITAL|LABORATORIO|ODONTO|DENTAL|OPTICA|SALUD|EPS\b|DIAGNOS|STETIK/ },
  { category: 'Restaurantes', words: /RESTAUR|GESTIRESTAURANTES|BU[NÑ]UELO|GORDOS|POSTRES|PIZZ|BURGER|HAMBURG|MIMOS|CREPES|FRISBY|KFC|MC ?DONALD|JUAN VALDEZ|STARBUCKS|DULCERNA|AMANGO|PANADER|CAFE|HELAD|SUSHI|WOK|CORRAL|EL CORRAL|DOMICILIOS|RAPPI|IFOOD/ },
  { category: 'Alimentación', words: /JUMBO|\bD1\b|TIENDAS? ARA|\bARA\b|OLIMPICA|\bSTO \d+|EXITO|ÉXITO|CARULLA|CARNES|CARNICER|OXXO|MAKRO|PRICESMART|FRUVER|SURTIMAX|SUPERMERCADO|MERCADO|ALKOSTO|COLSUBSIDIO|CAMACHOS|ISIMO|JUSTO Y BUENO|SAO\b/ },
  { category: 'Deudas', words: /FIDUCIARIA|FIDEICOMISO|CREDITO|CRÉDITO|CUOTA|TARJETA|PRESTAMO|PRÉSTAMO|BANCO|GOU PAYMENTS|LEASING|FINANCIER/ },
]

export interface CategorizeResult {
  category: string
  payment_method: PaymentMethod
}

export function categorize(description: string, office = ''): CategorizeResult {
  const d = description.toUpperCase()
  const o = office.toUpperCase()
  let payment_method: PaymentMethod = 'debito'
  if (/RETIRO|CAJERO/.test(d)) payment_method = 'efectivo'
  else if (/TRANSFERENCIA|BRE-?B|LLAVE|PSE|NEQUI|DAVIPLATA/.test(d + ' ' + o)) payment_method = 'transferencia'
  else if (/CREDIT|CR[EÉ]DITO/.test(o)) payment_method = 'credito'

  if (/RETIRO|CAJERO/.test(d)) return { category: 'Otros', payment_method }
  for (const r of RULES) if (r.words.test(d)) return { category: r.category, payment_method }
  return { category: 'Otros', payment_method }
}

/** Normaliza un texto para comparar nombres (sin tildes, minúsculas, sin espacios extra). */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}
