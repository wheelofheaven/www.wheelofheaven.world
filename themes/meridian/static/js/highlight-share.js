(function() {
    const popup = document.getElementById('highlightShare');
    if (!popup) return;

    // Content areas where highlight-share is enabled
    const contentSelectors = '.wiki__content, .article__content, .library__content, .info-page__content, article';
    const contentAreas = document.querySelectorAll(contentSelectors);

    if (contentAreas.length === 0) return;

    let selectedText = '';
    let isVisible = false;

    // Get page info for attribution
    const pageTitle = document.title.split(' | ')[0] || document.title;
    const pageUrl = window.location.href;

    function showPopup(x, y) {
        const popupWidth = 120;
        const popupHeight = 44;
        const padding = 10;

        // Position above the selection
        let left = x - popupWidth / 2;
        let top = y - popupHeight - padding;

        // Keep within viewport horizontally
        if (left < padding) left = padding;
        if (left + popupWidth > window.innerWidth - padding) {
            left = window.innerWidth - popupWidth - padding;
        }

        // If too close to top, show below
        if (top < padding) {
            top = y + padding;
            popup.classList.add('highlight-share--below');
        } else {
            popup.classList.remove('highlight-share--below');
        }

        popup.style.left = `${left}px`;
        popup.style.top = `${top + window.scrollY}px`;
        popup.classList.add('highlight-share--visible');
        popup.setAttribute('aria-hidden', 'false');
        isVisible = true;
    }

    function hidePopup() {
        popup.classList.remove('highlight-share--visible');
        popup.setAttribute('aria-hidden', 'true');
        popup.classList.remove('highlight-share--copied');
        isVisible = false;
    }

    function getSelectedText() {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return '';

        const text = selection.toString().trim();
        if (!text || text.length < 5) return ''; // Minimum 5 chars

        // Check if selection is within our content areas
        const range = selection.getRangeAt(0);
        const container = range.commonAncestorContainer;
        const element = container.nodeType === 3 ? container.parentElement : container;

        let isInContent = false;
        contentAreas.forEach(area => {
            if (area.contains(element)) isInContent = true;
        });

        return isInContent ? text : '';
    }

    function formatQuote(text) {
        // Truncate if too long
        let quote = text;
        if (quote.length > 280) {
            quote = quote.substring(0, 277) + '...';
        }
        return `"${quote}"\n\n— ${pageTitle}\n${pageUrl}`;
    }

    // Handle text selection
    document.addEventListener('mouseup', (e) => {
        // Ignore if clicking on the popup itself
        if (popup.contains(e.target)) return;

        // Small delay to let selection complete
        setTimeout(() => {
            selectedText = getSelectedText();

            if (selectedText) {
                const selection = window.getSelection();
                const range = selection.getRangeAt(0);
                const rect = range.getBoundingClientRect();

                // Position at the center-top of selection
                const x = rect.left + rect.width / 2;
                const y = rect.top;

                showPopup(x, y);
            } else {
                hidePopup();
            }
        }, 10);
    });

    // Hide on click outside or new selection start
    document.addEventListener('mousedown', (e) => {
        if (!popup.contains(e.target) && isVisible) {
            hidePopup();
        }
    });

    // Hide on scroll
    let scrollTimeout;
    window.addEventListener('scroll', () => {
        if (isVisible) {
            clearTimeout(scrollTimeout);
            scrollTimeout = setTimeout(hidePopup, 100);
        }
    }, { passive: true });

    // Hide on escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isVisible) {
            hidePopup();
            window.getSelection()?.removeAllRanges();
        }
    });

    // Handle button clicks
    popup.addEventListener('click', async (e) => {
        const btn = e.target.closest('.highlight-share__btn');
        if (!btn) return;

        const action = btn.dataset.action;
        const quote = formatQuote(selectedText);
        const shortQuote = selectedText.length > 200
            ? selectedText.substring(0, 197) + '...'
            : selectedText;

        switch (action) {
            case 'copy':
                try {
                    await navigator.clipboard.writeText(quote);
                    popup.classList.add('highlight-share--copied');
                    setTimeout(() => {
                        popup.classList.remove('highlight-share--copied');
                    }, 1500);
                } catch (err) {
                    // Fallback
                    const textarea = document.createElement('textarea');
                    textarea.value = quote;
                    textarea.style.position = 'fixed';
                    textarea.style.opacity = '0';
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textarea);
                    popup.classList.add('highlight-share--copied');
                    setTimeout(() => {
                        popup.classList.remove('highlight-share--copied');
                    }, 1500);
                }
                break;

            case 'twitter':
                const tweetText = `"${shortQuote}"\n\n— ${pageTitle}`;
                window.open(
                    `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(pageUrl)}`,
                    '_blank',
                    'width=550,height=420'
                );
                hidePopup();
                break;

            case 'reddit':
                const redditTitle = `"${shortQuote}" — ${pageTitle}`;
                window.open(
                    `https://www.reddit.com/submit?url=${encodeURIComponent(pageUrl)}&title=${encodeURIComponent(redditTitle)}`,
                    '_blank',
                    'width=550,height=420'
                );
                hidePopup();
                break;
        }
    });
})();
