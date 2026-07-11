import { ref } from 'vue';
import { STRATEGIC_PIN_OVERRIDE } from '@/constants/marketValue';

export interface MarketCriterion {
    name: string;
    weight: number;
    selected: number | null;
    options: Record<number, string>;
    tooltip: string
}

export const useMarketCriteria = () => {
    const criteria = ref<MarketCriterion[]>([
        {
            name: 'Evidence Importance',
            weight: 5,
            selected: null,
            options: {
                1: '1 source (1 customer/internal mention)',
                2: '2–3 signals',
                3: '4–6 signals',
                4: '7–10 signals',
                5: '10+ signals or cross-segment pattern',
            },
            tooltip: 'How many times have we seen it or what percentage experience it?'
        },
        {
            name: 'Product Impact',
            weight: 5,
            selected: null,
            options: {
                1: 'Minor inconvenience',
                2: 'Workaround required',
                3: 'Blocks effective feature use',
                4: 'Blocks core workflows',
                5: 'Leads to churn',
            },
            tooltip: 'How bad is it if not addressed?'
        },
        {
            name: 'Organization Importance',
            weight: 5,
            selected: null,
            options: {
                1: 'Rare or niche concern',
                2: 'Occasional request',
                3: 'Multiple internal stakeholders',
                4: 'Key accounts or roadmap impact',
                5: 'Sales/renewals blocker',
            },
            tooltip: 'How important is this for our organization?'
        },
        {
            name: 'Buying',
            weight: 1,
            selected: null,
            options: {
                0: 'Doesn’t help win new customers',
                1: 'Supports acquisition or demo value',
            },
            tooltip: 'Compelling to attract new customers'
        },
        {
            name: 'Using',
            weight: 1,
            selected: null,
            options: {
                0: 'Doesn’t deepen usage',
                1: 'Drives adoption or upsell',
            },
            tooltip: 'Customers inclined to expand use or upgrade'
        },
        {
            name: 'Vision',
            weight: 1,
            selected: null,
            options: {
                0: 'Not aligned with vision',
                1: 'Key to long-term strategy',
            },
            tooltip: 'Executes toward long-term strategic vision'
        },
        {
            name: 'Competition',
            weight: 1,
            selected: null,
            options: {
                0: 'No competitive edge',
                1: 'Differentiates or meets parity',
            },
            tooltip: 'Makes the competition irrelevant'
        },
        {
            name: 'Strategic Pin (override)',
            weight: 0,
            selected: null,
            options: {
                0: 'No override',
                1: `Apply strategic pin (+${STRATEGIC_PIN_OVERRIDE.toLocaleString()})`,
            },
            tooltip:
                `Adds +${STRATEGIC_PIN_OVERRIDE.toLocaleString()} to the calculated score so this initiative ranks above unpinned backlog (max unpinned score is 500). Does not replace the criteria — set those too when possible.`
        },
    ]);

    const getCriterionLabel = (name: string, value: number) => {
        const criterion = criteria.value.find(c => c.name === name);
        return criterion?.options?.[value] ?? '';
    };

    const normalizeKey = (name: string) =>
        name.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_+$/, '');

    return {
        criteria,
        getCriterionLabel,
        normalizeKey
    };
};