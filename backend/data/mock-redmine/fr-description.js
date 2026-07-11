/**
 * Standard Feature Request description sections (Easy Redmine / Portfolio).
 * Used by mock seed data and validation.
 */

/** Empty skeleton for new tickets (copy into Redmine). */
const FR_DESCRIPTION_TEMPLATE = `## Use case / problem

- **Who needs this:** (which users/personas in the organization?)
- **What problem are they trying to solve?**
- **In what workflow/context, when does it happen?**

**How frequent is this needed, how often does it happen?**

(describe frequency)

## Requester / source

- (Customer, project, internal team, sales, support, etc.)

## Current situation

- **How is it handled today, if at all?**
- **What is the workaround or pain?**

## Expected outcome

- **Desired result (not technical design):** (what should become possible?)

Please provide the technical solution, just the desired result.

## Urgency / dependency

- (Project deadline, contract, go-live, escalation, or blocker?)

## Evidence

- (Screenshot, customer quote, example, ticket link, meeting note, requirement text.)`;

const SECTION_MARKERS = [
    '## Use case / problem',
    '**How frequent is this needed, how often does it happen?**',
    '## Requester / source',
    '## Current situation',
    '## Expected outcome',
    '## Urgency / dependency',
    '## Evidence',
];

/** @param {string} description */
function validateFrDescription(description) {
    const text = description || '';
    const missing = SECTION_MARKERS.filter((marker) => !text.includes(marker));
    return { ok: missing.length === 0, missing };
}

/**
 * Fully worked example (mock FR #8011 — fleet battery health dashboard).
 * @returns {string}
 */
function referenceDescriptionImportExport() {
    return `## Use case / problem

- **Who needs this:** Fleet managers and after-sales analysts monitoring EV vans and service vehicles.
- **What problem are they trying to solve:** Battery degradation and range anomalies are spotted too late because telematics data lives in disconnected dealer exports.
- **In what workflow/context, when does it happen:** Weekly fleet reviews, warranty investigations, and winter range planning.

**How frequent is this needed, how often does it happen?**

Weekly for active fleets; daily during extreme weather operations.

## Requester / source

- **Source:** Connected services product line; fleet customer advisory board (mock).
- **Customer signal:** Battery reporting raised as top priority in mock fleet workshop.

## Current situation

- **How is it handled today, if at all:** Analysts merge CSV exports from telematics vendors and dealer systems by hand.
- **What is the workaround or pain:** Spreadsheet models break when firmware changes; roadside events are caught too late.

## Expected outcome

- **Desired result (not technical design):** Fleet managers see state-of-health trends, alerts, and vehicle drill-down in one dashboard fed by live telematics.

Please provide the technical solution, just the desired result.

## Urgency / dependency

- **Timing:** 2026 fleet contract renewals require proactive battery reporting.

## Evidence

- Polaris mock FR #8011 tied to epic “Connected EV platform”.
- Mock fleet operator workshop note.`;
}

/**
 * @param {{
 *   subject: string;
 *   oneLiner: string;
 *   epic?: { subject?: string; description?: string } | null;
 *   labels?: string[];
 *   businessValue?: number | null;
 *   status?: string;
 *   id?: number;
 * }} ctx
 * @returns {string}
 */
function buildFrDescription(ctx) {
    const {
        subject,
        oneLiner,
        epic = null,
        labels = [],
        businessValue = null,
        status = 'new',
        id,
    } = ctx;

    if (id === 8011) {
        return referenceDescriptionImportExport();
    }

    const epicLine = epic?.subject
        ? `Epic: ${epic.subject}${epic.description ? ` — ${epic.description}` : ''}`
        : 'Epic: (see parent in tracker)';

    const who = personasForLabels(labels, epic?.subject);
    const requester = requesterForLabels(labels);
    const frequency = frequencyForLabels(labels, status);
    const urgency = urgencyForLabels(labels, businessValue, status);
    const evidence = evidenceForIssue({ id, subject, labels, epicLine });

    return `## Use case / problem

- **Who needs this:** ${who}
- **What problem are they trying to solve:** ${oneLiner}
- **In what workflow/context, when does it happen:** As part of day-to-day work on “${subject}” within ${epicLine}.

**How frequent is this needed, how often does it happen?**

${frequency}

## Requester / source

${requester}

## Current situation

- **How is it handled today, if at all:** Partially via manual steps, spreadsheets, or one-off scripts outside the product.
- **What is the workaround or pain:** The workaround is brittle, does not scale across publications/brands, and creates rework or incident risk when ${subject.toLowerCase()} is needed under time pressure.

## Expected outcome

- **Desired result (not technical design):** ${outcomeFromOneLiner(oneLiner, subject)}

Please provide the technical solution, just the desired result.

## Urgency / dependency

${urgency}

## Evidence

${evidence}`;
}

function personasForLabels(labels, epicSubject = '') {
    const parts = [];
    if (labels.includes('connected-car') || labels.includes('ev') || /connected|ev\b|telematics|ota/i.test(epicSubject || '')) {
        parts.push('fleet managers, connected-services engineers, and vehicle software release leads');
    }
    if (labels.includes('infotainment') || /in-car|head unit|mirroring|voice/i.test(epicSubject || '')) {
        parts.push('drivers, dealer demo specialists, and in-cabin UX designers');
    }
    if (labels.includes('dealer') || /dealer|service advisor/i.test(epicSubject || '')) {
        parts.push('dealer service advisors and regional after-sales managers');
    }
    if (/platform|operations|monitoring|CI/i.test(epicSubject || '')) {
        parts.push('DevOps, SRE, and shared platform teams');
    }
    if (!parts.length) {
        parts.push('product owners and customer delivery teams');
    }
    return parts.join('; ');
}

function requesterForLabels(labels) {
    if (labels.includes('on-roadmap')) {
        return '- **Source:** Product management / portfolio planning (on roadmap).\n- **Customer signal:** Prioritized in PI planning and Polaris release mapping.';
    }
    return '- **Source:** Internal product team (connected vehicle / in-car experience programs).\n- **Customer signal:** Backlog grooming and dealer feedback — confirm with PM if customer-specific.';
}

function frequencyForLabels(labels, status) {
    if (labels.includes('connected-car') || labels.includes('infotainment')) {
        return 'Daily for active drivers and fleet operators; spikes during model-year launches and recall campaigns.';
    }
    if (status === 'approved') {
        return 'Regular use once delivered; already accepted for implementation.';
    }
    return 'Recurring need when the capability is used in standard delivery workflows (estimate with requester during refinement).';
}

function urgencyForLabels(labels, businessValue, status) {
    const bv =
        businessValue != null && !Number.isNaN(Number(businessValue))
            ? ` Business value score: ${businessValue}/10.`
            : '';
    const roadmap = labels.includes('on-roadmap')
        ? ' Listed on product roadmap — align with upcoming PI/release.'
        : '';
    const approved =
        status === 'approved' ? ' Status: approved for delivery.' : ' No hard external deadline captured in mock data — confirm contract/go-live with PM.';
    return `- ${approved}${bv}${roadmap}`;
}

function outcomeFromOneLiner(oneLiner, subject) {
    const cap = oneLiner.endsWith('.') ? oneLiner : `${oneLiner}.`;
    return `Teams can achieve “${subject}” as a reliable product capability: ${cap}`;
}

function evidenceForIssue({ id, subject, labels, epicLine }) {
    const lines = [
        `- Polaris mock FR #${id}: “${subject}”.`,
        `- ${epicLine}.`,
    ];
    if (labels.length) {
        lines.push(`- Labels: ${labels.join(', ')}.`);
    }
    lines.push(
        '- Replace with: customer quote, screenshot, support ticket link, or workshop note before submitting to production Redmine.'
    );
    return lines.join('\n');
}

module.exports = {
    FR_DESCRIPTION_TEMPLATE,
    SECTION_MARKERS,
    validateFrDescription,
    referenceDescriptionImportExport,
    buildFrDescription,
};
