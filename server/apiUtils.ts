export function normalizeApiKey(raw?: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^(GEMINI_API_KEY(?:_\d+)?|GOOGLE_API_KEY|GROQ_API_KEY(?:_\d+)?|Groq_Api)\s*=\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (
    !cleaned ||
    cleaned === 'MY_GEMINI_API_KEY' ||
    cleaned === 'MY_GROQ_API_KEY' ||
    /^MY_[A-Z0-9_]+$/.test(cleaned)
  ) {
    return '';
  }
  return cleaned;
}

export function parseApiKeyList(...rawValues: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    if (!raw) continue;
    for (const part of raw.split(/[\r\n,;]+/)) {
      const normalizedPart = normalizeApiKey(part);
      if (!normalizedPart) continue;
      const subParts = /\s+(?:gsk_|AIza)/i.test(normalizedPart)
        ? normalizedPart.split(/\s+/)
        : [normalizedPart];
      for (const sub of subParts) {
        const cleaned = normalizeApiKey(sub);
        if (cleaned && !seen.has(cleaned)) {
          seen.add(cleaned);
          out.push(cleaned);
        }
      }
    }
  }
  return out;
}

export function schemaToCompactHint(schema: unknown): string {
  if (!schema || typeof schema !== 'object') return '';
  const s = schema as {
    type?: unknown;
    properties?: Record<string, unknown>;
    items?: unknown;
  };
  const typeStr = String(s.type || '').toUpperCase();
  if (typeStr === 'OBJECT' && s.properties) {
    const entries = Object.entries(s.properties).map(
      ([k, v]) => `"${k}": ${schemaToCompactHint(v) || '"string"'}`,
    );
    return `{ ${entries.join(', ')} }`;
  }
  if (typeStr === 'ARRAY') {
    return `[${schemaToCompactHint(s.items) || '"string"'}]`;
  }
  if (typeStr === 'NUMBER' || typeStr === 'INTEGER') return '0';
  if (typeStr === 'BOOLEAN') return 'true';
  return '"string"';
}
