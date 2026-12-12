const KEY = "trapstand:sync-pending";

// Jede lokale Aenderung schreibt eine neue Marke. Ein Sync merkt sich die Marke
// beim Start und loescht sie am Ende nur, wenn inzwischen keine weitere Aenderung
// dazugekommen ist. Sonst gingen Aenderungen waehrend eines laufenden Syncs verloren.
export function markPending(): void {
  localStorage.setItem(KEY, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
}

export function getPendingMarker(): string | null {
  return localStorage.getItem(KEY);
}

export function clearPending(marker?: string | null): void {
  if (marker !== undefined && localStorage.getItem(KEY) !== marker) {
    return;
  }
  localStorage.removeItem(KEY);
}

export function isPending(): boolean {
  return localStorage.getItem(KEY) !== null;
}
