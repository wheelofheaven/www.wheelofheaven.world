// Shared by the reading list and library exports. Bifrost records often
// carry just a reference. A line number alone cannot identify a tablet
// column. The verse template also publishes irregular references as HTML IDs.
function bookFragment(anchor, chapter, paragraph, refId) {
    if (typeof anchor === 'string' && /^c\d+p[\w′″-]+$/u.test(anchor)) return '#' + anchor;
    if (typeof refId === 'string') {
        const numeric = refId.match(/^.+-(\d+):(\d+)$/);
        if (numeric) return '#c' + numeric[1] + 'p' + numeric[2];
        if (/^[\w.'′″:-]+$/u.test(refId)) return '#' + encodeURIComponent(refId).replace(/'/g, '%27');
    }
    return /^\d+$/.test(chapter) && /^\d+$/.test(paragraph) ? '#c' + chapter + 'p' + paragraph : '';
}
