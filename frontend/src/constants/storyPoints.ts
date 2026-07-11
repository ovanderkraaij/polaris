export const STORY_POINT_VALUES = [0, 1, 2, 3, 5, 8, 13, 21] as const;

export type StoryPointValue = (typeof STORY_POINT_VALUES)[number];

export function normalizeStoryPoints(raw: unknown): StoryPointValue {
    if (raw == null || raw === '') return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return (STORY_POINT_VALUES as readonly number[]).includes(n)
        ? (n as StoryPointValue)
        : 0;
}
