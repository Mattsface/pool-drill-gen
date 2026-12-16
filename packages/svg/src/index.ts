// Public exports for @pool-drill-gen/svg.
//
// Platform-neutral by rule, exactly as core is: no fs, no process, no
// node:* imports, no DOM, no JSX. The renderer returns SVG as a string —
// never a DOM node, Canvas object, or component — so it runs unchanged in
// Node, a browser, and a Cloudflare Worker.
export { renderDrillSvg } from './render.js';
