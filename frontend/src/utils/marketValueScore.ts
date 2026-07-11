import { STRATEGIC_PIN_OVERRIDE } from '@/constants/marketValue';

export interface MarketCriterionLike {
    name: string;
    selected: number | null;
}

export function keyifyMarketCriterionName(name: string): string {
    return name.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_+$/, '');
}

export function computeMarketValueTotal(criteria: MarketCriterionLike[]): number {
    let evidence: number | null = null;
    let productImpact: number | null = null;
    let orgImportance: number | null = null;
    let multiplier = 0;
    let hasStrategicPin = false;

    for (const c of criteria) {
        const selected = typeof c.selected === 'number' ? c.selected : null;

        if (c.name.includes('Evidence Importance')) {
            evidence = selected;
        } else if (c.name.includes('Product Impact')) {
            productImpact = selected;
        } else if (c.name.includes('Organization Importance')) {
            orgImportance = selected;
        } else if (
            ['Buying', 'Using', 'Vision', 'Competition'].some((k) => c.name.includes(k))
        ) {
            multiplier += selected ?? 0;
        } else if (c.name.includes('Strategic Pin')) {
            hasStrategicPin = selected === 1;
        }
    }

    if (evidence == null || productImpact == null || orgImportance == null) {
        return hasStrategicPin ? STRATEGIC_PIN_OVERRIDE : 0;
    }

    const base = evidence * productImpact * orgImportance;
    const total = base * multiplier;
    const override = hasStrategicPin ? STRATEGIC_PIN_OVERRIDE : 0;

    return total + override;
}

export function buildMarketValueBreakdown(
    criteria: MarketCriterionLike[]
): Record<string, number> {
    const breakdown: Record<string, number> = {};
    for (const c of criteria) {
        breakdown[keyifyMarketCriterionName(c.name)] = c.selected ?? 0;
    }
    return breakdown;
}
