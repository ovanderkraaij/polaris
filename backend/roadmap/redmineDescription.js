/**
 * Easy Redmine stores issue descriptions as HTML (not Textile/Markdown).
 * Authoring JSON may use *emphasis* shorthand; import converts to <strong>.
 */

/**
 * @param {string} s
 * @returns {string}
 */
function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/**
 * @param {string} text
 * @returns {string}
 */
function proseToRedmineHtml(text) {
    if (!text || typeof text !== 'string') return text;
    const paragraphs = text.trim().split(/\n\n+/);
    return paragraphs
        .map((para) => {
            let s = escapeHtml(para.trim());
            s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
            s = s.replace(/\*([^*]+)\*/g, '<strong>$1</strong>');
            s = s.replace(/\n/g, '<br>');
            return `<p>${s}</p>`;
        })
        .join('');
}

module.exports = { proseToRedmineHtml, escapeHtml };
