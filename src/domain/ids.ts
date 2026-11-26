const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * Time-sortable random id: 9 chars of base36 milliseconds + 12 random chars.
 * Sortable ids keep B-tree inserts append-mostly in SQLite and IndexedDB.
 */
export function newId(now = Date.now()): string {
  const time = now.toString(36).padStart(9, "0");
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let rand = "";
  for (const b of bytes) rand += ALPHABET[b % 36];
  return time + rand;
}
