/**
 * Roadmap copy: validate criteria in JSON, render prose for Redmine.
 * Template fields stay in data; descriptions read like normal language.
 */

const FR_CRITERIA_KEYS = [
    'who',
    'problem',
    'context',
    'frequency',
    'requester',
    'currentToday',
    'workaround',
    'pain',
    'outcome',
    'urgency',
];

/**
 * @param {string} value
 */
function isFilled(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

/**
 * @param {{ description?: string, summary?: string }} epic
 */
function validateEpic(epic) {
    const errors = [];
    if (!isFilled(epic?.subject)) errors.push('subject is required');
    if (!isFilled(epic?.description) && !isFilled(epic?.copy?.summary)) {
        errors.push('description (or copy.summary) is required');
    }
    if (!isFilled(epic?.roadmap?.theme)) {
        errors.push('roadmap.theme is required (commercial theme for Redmine Epic)');
    }
    return { ok: errors.length === 0, errors };
}

/**
 * @param {{ type?: string, text?: string } | string} item
 */
function evidenceText(item) {
    if (typeof item === 'string') return item.trim();
    return String(item?.text || '').trim();
}

/**
 * @param {{ criteria?: Record<string, unknown>, evidence?: unknown[], description?: string, subject?: string }} fr
 */
function validateFeatureRequest(fr) {
    const errors = [];
    if (!isFilled(fr?.subject)) errors.push('subject is required');
    if (!isFilled(fr?.parentEpicSlug)) errors.push('parentEpicSlug is required');

    const c = fr.criteria || {};
    for (const key of FR_CRITERIA_KEYS) {
        if (!isFilled(c[key])) errors.push(`criteria.${key} is required`);
    }

    const evidenceList = Array.isArray(fr.evidence)
        ? fr.evidence
        : Array.isArray(c.evidence)
          ? c.evidence
          : [];
    if (!evidenceList.length || !evidenceList.some((e) => evidenceText(e))) {
        errors.push('at least one evidence entry is required (evidence[] or criteria.evidence[])');
    }

    if (!isFilled(fr?.description)) {
        errors.push('description is required (prose for Redmine — do not rely on template labels in UI)');
    }

    const templateNoise = [
        '**Who needs this:**',
        '## Use case / problem',
        '## Requester / source',
        'What problem are they trying to solve',
    ];
    const desc = fr.description || '';
    for (const noise of templateNoise) {
        if (desc.includes(noise)) {
            errors.push(`description should not contain template label: ${noise}`);
            break;
        }
    }
    if (/<[a-z][\s\S]*>/i.test(desc)) {
        errors.push(
            'description should not contain HTML; use *emphasis* shorthand (converted on Redmine import)',
        );
    }
    if (/\bv1\b/i.test(desc) || /\bv1\b/i.test(JSON.stringify(fr.criteria || {}))) {
        errors.push('avoid "v1" phrasing; state scope in plain language instead');
    }

    return { ok: errors.length === 0, errors, readyForReview: errors.length === 0 };
}

/**
 * Render epic description from copy block (optional helper).
 * Prefer setting `description` directly on the JSON file.
 * @param {{ description?: string, copy?: { summary?: string, scope?: string[] } }} epic
 */
function renderEpicDescription(epic) {
    if (isFilled(epic?.description)) return epic.description.trim();
    const parts = [];
    if (isFilled(epic?.copy?.summary)) parts.push(epic.copy.summary.trim());
    if (Array.isArray(epic?.copy?.scope) && epic.copy.scope.length) {
        parts.push(epic.copy.scope.map((s) => `- ${String(s).trim()}`).join('\n'));
    }
    return parts.join('\n\n').trim();
}

/**
 * Build FR description from criteria (prose). Prefer authoring `description` directly.
 * @param {{ description?: string, criteria?: Record<string, string>, evidence?: unknown[] }} fr
 */
function renderFeatureRequestDescription(fr) {
    if (isFilled(fr?.description)) return fr.description.trim();

    const c = fr.criteria || {};
    const evidenceList = Array.isArray(fr.evidence)
        ? fr.evidence
        : Array.isArray(c.evidence)
          ? c.evidence
          : [];

    const paragraphs = [];

    const opener = [c.who, c.problem, c.context]
        .filter(isFilled)
        .map((s) => s.trim().replace(/\.$/, ''));
    if (opener.length) {
        let lead = opener.join('. ');
        if (!lead.endsWith('.')) lead += '.';
        paragraphs.push(lead);
    }

    if (isFilled(c.frequency)) paragraphs.push(c.frequency.trim());

    const situation = [];
    if (isFilled(c.currentToday)) situation.push(c.currentToday.trim());
    if (isFilled(c.workaround) || isFilled(c.pain)) {
        const painPart = [c.workaround, c.pain].filter(isFilled).join(' ').trim();
        if (painPart) situation.push(painPart);
    }
    if (situation.length) paragraphs.push(situation.join(' '));

    if (isFilled(c.outcome)) paragraphs.push(c.outcome.trim());

    if (isFilled(c.urgency)) {
        const u = c.urgency.trim();
        paragraphs.push(u.startsWith('**') ? u : `**Urgency:** ${u}`);
    }

    if (isFilled(c.requester)) {
        const r = c.requester.trim();
        if (!paragraphs.some((p) => p.includes(r))) {
            paragraphs.push(r.startsWith('**') ? r : `**Source:** ${r}`);
        }
    }

    const evTexts = evidenceList.map(evidenceText).filter(Boolean);
    if (evTexts.length) {
        paragraphs.push(`**Evidence:** ${evTexts.join('; ')}.`);
    }

    return paragraphs.join('\n\n').trim();
}

module.exports = {
    FR_CRITERIA_KEYS,
    validateEpic,
    validateFeatureRequest,
    renderEpicDescription,
    renderFeatureRequestDescription,
};
