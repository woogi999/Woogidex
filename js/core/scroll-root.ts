// The app shell is locked to the viewport (css/tokens.css): the document never
// scrolls, #main-content does. Everything that used window.scrollY,
// window.scrollTo or a window 'scroll' listener for the page goes through here.

export function scrollRoot(): HTMLElement {
    return document.getElementById('main-content') || (document.scrollingElement as HTMLElement) || document.documentElement;
}

export const scrollTopOf = (): number => scrollRoot().scrollTop || 0;

export function scrollPageTo(top: number, behavior: ScrollBehavior = 'auto') {
    scrollRoot().scrollTo({ top, behavior });
}

// IntersectionObserver root for an element on the page: with the default
// (viewport) root, a rootMargin cannot reach past #main-content's clip, so
// "load a bit before it shows" would only fire once it shows
export function pageRootFor(el: Element): Element | null {
    const root = document.getElementById('main-content');
    return root && root.contains(el) ? root : null;
}
