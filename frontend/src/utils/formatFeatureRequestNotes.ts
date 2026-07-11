function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/**
 * Turn plain-text AI coaching into readable HTML lists when applicable.
 */
export function formatFeatureRequestNotes(notes: string): string {
    const raw = notes.trim();
    if (!raw) return '';

    if (/<ul[\s>]/i.test(raw) || /<li[\s>]/i.test(raw)) {
        return raw;
    }

    const colonIdx = raw.indexOf(':');
    if (colonIdx > 0 && /\d+\)/.test(raw)) {
        const intro = raw.slice(0, colonIdx).trim();
        const after = raw.slice(colonIdx + 1).trim();
        const items = after
            .split(/;\s*(?=\d+\))/)
            .map((s) => s.replace(/^\d+\)\s*/, '').trim())
            .filter(Boolean);
        if (items.length >= 2) {
            return `<p>${escapeHtml(intro)}:</p><ul>${items
                .map((item) => `<li>${escapeHtml(item)}</li>`)
                .join('')}</ul>`;
        }
    }

    if (/^[-*•]\s/m.test(raw)) {
        const lines = raw
            .split(/\n/)
            .map((line) => line.replace(/^[-*•]\s*/, '').trim())
            .filter(Boolean);
        if (lines.length >= 2) {
            return `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;
        }
    }

    return `<p>${escapeHtml(raw)}</p>`;
}
