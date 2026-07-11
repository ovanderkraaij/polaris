/**
 * Portfolio Feature Request template (HTML, bold section headers only).
 * Single source for AI prompts, validation, and Tools UI.
 */

const MAX_FEATURE_REQUEST_INPUT_CHARS = 12000;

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
    'evidence',
];

/** Bold markers that must appear in submitted HTML descriptions. */
const FR_HTML_SECTION_MARKERS = [
    '<strong>Use case / problem</strong>',
    '<strong>How frequent is this needed, how often does it happen?</strong>',
    '<strong>Requester / source</strong>',
    '<strong>Current situation</strong>',
    '<strong>Expected outcome</strong>',
    '<strong>Urgency / dependency</strong>',
    '<strong>Evidence</strong>',
];

const FR_HTML_TEMPLATE_EXAMPLE = `<p><strong>Use case / problem</strong></p>
<ul>
<li><strong>Who needs this:</strong> …</li>
<li><strong>What problem are they trying to solve?</strong> …</li>
<li><strong>In what workflow/context, when does it happen?</strong> …</li>
</ul>
<p><strong>How frequent is this needed, how often does it happen?</strong></p>
<p>…</p>
<p><strong>Requester / source</strong></p>
<p>…</p>
<p><strong>Current situation</strong></p>
<ul>
<li><strong>How is it handled today, if at all?</strong> …</li>
<li><strong>What is the workaround or pain?</strong> …</li>
</ul>
<p><strong>Expected outcome</strong></p>
<p>…</p>
<p>Please provide the technical solution, just the desired result.</p>
<p><strong>Urgency / dependency</strong></p>
<p>…</p>
<p><strong>Evidence</strong></p>
<p>…</p>`;

function isFilled(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

function stripHtml(html) {
    return String(html || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Reject placeholder / hand-wavy section bodies that look filled but are not. */
function isWeakSectionContent(text) {
    const t = String(text || '').trim().toLowerCase();
    if (t.length < 12) return true;
    return /\b(tbd|to be (added|determined|provided|confirmed|collected)|not (yet )?(provided|available|known|confirmed)|placeholder|unknown|n\/a|pending|no evidence|lacks? evidence|insufficient|unclear)\b/.test(
        t
    );
}

function sectionBodyAfterMarker(html, marker) {
    const text = String(html || '');
    const idx = text.toLowerCase().indexOf(marker.toLowerCase());
    if (idx < 0) return '';
    const after = text.slice(idx + marker.length);
    const nextMarkerIdx = FR_HTML_SECTION_MARKERS.find((m) => {
        if (m === marker) return false;
        const pos = after.toLowerCase().indexOf(m.toLowerCase());
        return pos >= 0;
    });
    let chunk = after;
    if (nextMarkerIdx) {
        const cut = after.toLowerCase().indexOf(nextMarkerIdx.toLowerCase());
        if (cut >= 0) chunk = after.slice(0, cut);
    }
    return stripHtml(chunk);
}

/**
 * @param {string} descriptionHtml
 * @returns {{ ok: boolean, missing: string[], errors: string[] }}
 */
function validateFrDescriptionHtml(descriptionHtml) {
    const html = String(descriptionHtml || '');
    const missing = [];
    const errors = [];

    if (!html.trim()) {
        return { ok: false, missing: ['description'], errors: ['Description is required.'] };
    }

    if (/^##\s/m.test(html) || /\n##\s/.test(html)) {
        errors.push('Use HTML bold section headers, not Markdown ## headings.');
    }

    for (const marker of FR_HTML_SECTION_MARKERS) {
        if (!html.toLowerCase().includes(marker.toLowerCase())) {
            missing.push(marker.replace(/<\/?strong>/gi, ''));
        }
    }

    const evidenceBody = sectionBodyAfterMarker(html, '<strong>Evidence</strong>');
    if (isWeakSectionContent(evidenceBody)) {
        errors.push('Evidence section must include concrete supporting detail (not empty or placeholder).');
    }

    const freqBody = sectionBodyAfterMarker(
        html,
        '<strong>How frequent is this needed, how often does it happen?</strong>'
    );
    if (freqBody.length < 8) {
        errors.push('Frequency section must describe how often this is needed.');
    }

    const outcomeBody = sectionBodyAfterMarker(html, '<strong>Expected outcome</strong>');
    const outcomeBoilerplate = 'please provide the technical solution, just the desired result.';
    const outcomeText = stripHtml(outcomeBody).toLowerCase().replace(outcomeBoilerplate, '').trim();
    if (outcomeText.length < 12) {
        errors.push('Expected outcome must describe what should become possible (not a technical design).');
    }

    const ok = missing.length === 0 && errors.length === 0;
    return { ok, missing, errors };
}

/**
 * @param {{ subject?: string, descriptionHtml?: string }} payload
 */
function validateFeatureRequestSubmit(payload) {
    const errors = [];
    const subject = String(payload?.subject || '').trim();
    if (!subject) errors.push('Subject is required.');

    const desc = validateFrDescriptionHtml(payload?.descriptionHtml || '');
    if (!desc.ok) {
        errors.push(...desc.errors);
        if (desc.missing.length) {
            errors.push(`Missing sections: ${desc.missing.join(', ')}`);
        }
    }

    return {
        ok: errors.length === 0,
        errors,
        missingSections: desc.missing,
        validation: desc,
    };
}

module.exports = {
    MAX_FEATURE_REQUEST_INPUT_CHARS,
    FR_CRITERIA_KEYS,
    FR_HTML_SECTION_MARKERS,
    FR_HTML_TEMPLATE_EXAMPLE,
    validateFrDescriptionHtml,
    validateFeatureRequestSubmit,
    stripHtml,
};
