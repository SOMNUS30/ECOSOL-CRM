import { Lote } from '../types/database';

/**
 * Orden oficial de manzanas para la exportación de Inventario de Lotes (ECOSOL).
 * Etapa 1: A -> C..I -> K -> J -> L -> L'..U'
 * Etapa 2: B -> M..V -> A'..K'
 */
export const OFFICIAL_MANZANA_ORDER: readonly string[] = [
  'A', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'K', 'J', 'L',
  "L'", "M'", "N'", "O'", "P'", "Q'", "R'", "S'", "T'", "U'",
  'B', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V',
  "A'", "B'", "C'", "D'", "E'", "F'", "G'", "H'", "I'", "J'", "K'"
];

const MANZANA_RANK = new Map<string, number>(
  OFFICIAL_MANZANA_ORDER.map((mz, idx) => [mz, idx])
);

/**
 * Normaliza el nombre de la manzana únicamente para el ordenamiento:
 * - Limpia espacios y pasa a mayúsculas (ej. "i" -> "I", "l" -> "L").
 * - Unifica variantes de apóstrofe o sufijo numérico prima (ej. "L1" -> "L'", "R1" -> "R'", "T’" -> "T'").
 */
export function normalizeManzanaForSort(manzana?: string | null): string {
  if (!manzana) return '';
  let clean = String(manzana)
    .toUpperCase()
    .replace(/^MZ\.?\s*/i, '')
    .replace(/^MANZANA\s*/i, '')
    .replace(/[’´`]/g, "'")
    .trim();

  // Mapear variantes históricas como L1, Q1, R1, S1, T1, U1 a su prima oficial (L', Q', R', ...)
  if (/^[A-Z]1$/.test(clean)) {
    clean = `${clean[0]}'`;
  }

  return clean;
}

export function getManzanaSortRank(manzana?: string | null): number {
  const norm = normalizeManzanaForSort(manzana);
  const rank = MANZANA_RANK.get(norm);
  return rank !== undefined ? rank : OFFICIAL_MANZANA_ORDER.length;
}

/**
 * Compara dos lotes siguiendo el orden oficial de manzanas y luego el número de lote ascendente.
 */
export function compareLotesOfficial(a: Lote, b: Lote): number {
  const rankA = getManzanaSortRank(a.manzana);
  const rankB = getManzanaSortRank(b.manzana);
  if (rankA !== rankB) return rankA - rankB;

  // Si ninguna de las dos manzanas está en el orden oficial, ordenar por etapa y nombre de manzana
  if (rankA === OFFICIAL_MANZANA_ORDER.length) {
    const etapaDiff = Number(a.etapa || 0) - Number(b.etapa || 0);
    if (etapaDiff !== 0) return etapaDiff;

    const mzCmp = normalizeManzanaForSort(a.manzana).localeCompare(
      normalizeManzanaForSort(b.manzana),
      undefined,
      { numeric: true }
    );
    if (mzCmp !== 0) return mzCmp;
  }

  // Orden numérico ascendente del número de lote dentro de la misma manzana
  const numA = parseInt(String(a.numero_lote || '').replace(/\D/g, ''), 10);
  const numB = parseInt(String(b.numero_lote || '').replace(/\D/g, ''), 10);

  if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
    return numA - numB;
  }

  return String(a.numero_lote || '').localeCompare(String(b.numero_lote || ''), undefined, { numeric: true });
}

export function sortLotesOfficial<T extends Lote>(lotes: T[]): T[] {
  return [...lotes].sort(compareLotesOfficial);
}
