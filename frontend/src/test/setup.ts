import "@testing-library/jest-dom/vitest"

if (typeof window !== "undefined") {
  window.matchMedia = (query: string) => {
    const minMatch = query.match(/min-width:\s*(\d+)px/)
    const maxMatch = query.match(/max-width:\s*(\d+)px/)
    const w = window.innerWidth || 1024
    let matches = false
    if (minMatch) matches = w >= Number(minMatch[1])
    else if (maxMatch) matches = w <= Number(maxMatch[1])
    return {
      matches,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList
  }
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}

if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.getBoundingClientRect = function () {
    const slot = this.getAttribute("data-slot")
    if (slot === "resizable-handle") {
      return {
        x: 960,
        y: 0,
        left: 960,
        top: 0,
        right: 964,
        bottom: 600,
        width: 4,
        height: 600,
        toJSON: () => ({}),
      } as DOMRect
    }
    if (slot === "resizable-panel-group") {
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 1280,
        bottom: 600,
        width: 1280,
        height: 600,
        toJSON: () => ({}),
      } as DOMRect
    }
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 600,
      bottom: 400,
      width: 600,
      height: 400,
      toJSON: () => ({}),
    } as DOMRect
  }
}
