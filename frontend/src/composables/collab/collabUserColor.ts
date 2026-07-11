/** Curated avatar colors — distinct hues, readable with white initials. */
export const COLLAB_USER_COLORS = [
    '#EF4444',
    '#F59E0B',
    '#10B981',
    '#3B82F6',
    '#8B5CF6',
    '#EC4899',
    '#14B8A6',
    '#F97316',
    '#6366F1',
    '#84CC16',
    '#E11D48',
    '#0EA5E9',
] as const;

/** FNV-1a — better spread than char-shift hash for short usernames. */
function hashUsername(username: string): number {
    let hash = 2166136261;
    const key = String(username || '').toLowerCase();
    for (let i = 0; i < key.length; i++) {
        hash ^= key.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

export function collabUserColor(username: string): string {
    return COLLAB_USER_COLORS[hashUsername(username) % COLLAB_USER_COLORS.length];
}
