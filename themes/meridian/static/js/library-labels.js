/**
 * Labels of the reader's own tools (notes, bookmarks, connections).
 *
 * The scripts are written in English and the English words are the keys.
 * On a translated page templates/library-book.html prints the table of that
 * language, from data/reader-labels.json, before the scripts; a word that is
 * not in it stays English.
 */
window.wohLabel = function (text, n) {
    const label = (window.__readerLabels && window.__readerLabels[text]) || text;
    return n === undefined ? label : label.replace('{n}', n);
};
