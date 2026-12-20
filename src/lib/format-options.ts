/**
 * Einheitlicher Parser & Formatter fuer `OrderItem.selectedOptions`.
 *
 * `selectedOptions` kann in der DB oder im Client in unterschiedlichen Formen
 * vorliegen:
 *  - JSON-String eines String-Arrays: `["2x Ketchup", "Mayo"]`
 *  - JSON-String eines Objekt-Arrays: `[{"name":"Ketchup","quantity":2}]`
 *  - Bereits geparstes Array
 *  - Einfacher Text / komma-getrennte Liste
 *
 * Verhindert, dass irgendwo in KDS, Kellner-Historie, POS oder Gast-Ansicht
 * jemals rohes JSON (`["Ketchup"]`) angezeigt wird.
 */

export function parseSelectedOptions(raw: unknown): string[] {
  if (!raw) return [];

  if (Array.isArray(raw)) {
    return raw
      .map((entry) => formatOptionEntry(entry))
      .filter((s): s is string => Boolean(s));
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((entry) => formatOptionEntry(entry))
            .filter((s): s is string => Boolean(s));
        }
        const single = formatOptionEntry(parsed);
        return single ? [single] : [];
      } catch {
        // Fallback auf Klartext
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return [];
}

function formatOptionEntry(entry: unknown): string | null {
  if (typeof entry === 'string') {
    const clean = entry.trim();
    return clean || null;
  }
  if (entry && typeof entry === 'object') {
    const obj = entry as { name?: unknown; label?: unknown; quantity?: unknown; qty?: unknown };
    const name = typeof obj.name === 'string' ? obj.name.trim() : typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!name) return null;
    const qty = Number(obj.quantity ?? obj.qty ?? 1);
    if (Number.isFinite(qty) && qty > 1) {
      return `${qty}× ${name}`;
    }
    return name;
  }
  return null;
}

export function formatSelectedOptions(raw: unknown, separator = ', '): string {
  return parseSelectedOptions(raw).join(separator);
}
