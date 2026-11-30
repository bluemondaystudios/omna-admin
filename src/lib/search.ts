/**
 * Turns what someone typed in the patient search into lower-case words to match against
 * patients.search_text. Every word must match. Phone numbers lose spaces and dashes,
 * and +27 / 27 becomes 0, because phones are stored as typed but searched as digits.
 */
export function searchTerms(input: string): string[] {
  const normalised = input
    .toLowerCase()
    .replace(/\+?27\s*(\d)/g, (_m, d: string) => `0${d}`) // +27 82 → 082
    .replace(/(\d)[\s-]+(?=\d)/g, '$1'); // 082 000 0001 → 0820000001
  return normalised
    .split(/\s+/)
    .map((t) => t.replace(/[%*,()"\\]/g, '').trim()) // characters that would break the filter
    .filter((t) => t.length > 0)
    .slice(0, 5);
}
