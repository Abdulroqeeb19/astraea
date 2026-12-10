let renderFn = null;
export function setRender(fn) { renderFn = fn; }
export function getRender() { return renderFn; }
export function renderNow(opts) { if (renderFn) renderFn(opts); }
