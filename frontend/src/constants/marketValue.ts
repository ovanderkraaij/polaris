/** Max calculated score without strategic pin (5×5×5×4). */
export const MARKET_VALUE_BASE_MAX = 500;

/** Bonus when strategic pin is applied — ranks above any unpinned initiative. */
export const STRATEGIC_PIN_OVERRIDE = 1000;

/** Legacy pin bonus (saved roadmaps before override was reduced). */
export const STRATEGIC_PIN_OVERRIDE_LEGACY = 10000;

export function hasStrategicPinTotal(total: number): boolean {
    const v = Number(total) || 0;
    return v > MARKET_VALUE_BASE_MAX;
}

/** Base score to show in the ★ pill (total minus pin bonus). */
export function strategicPinDisplayScore(total: number): number {
    const v = Number(total) || 0;
    if (
        v >= STRATEGIC_PIN_OVERRIDE_LEGACY &&
        v <= STRATEGIC_PIN_OVERRIDE_LEGACY + MARKET_VALUE_BASE_MAX
    ) {
        return v - STRATEGIC_PIN_OVERRIDE_LEGACY;
    }
    if (v >= STRATEGIC_PIN_OVERRIDE && v <= STRATEGIC_PIN_OVERRIDE + MARKET_VALUE_BASE_MAX) {
        return v - STRATEGIC_PIN_OVERRIDE;
    }
    return v;
}
