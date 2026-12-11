// Hand-drawn pencil doodles used as decoration. Each path is drawn in on load
// (stroke-dashoffset with pathLength="1", see .doodle in css/app.css) and gets a
// slightly rough graphite edge from the #pencil SVG filter in index.html.

const P = (d, extra = '') => `<path pathLength="1" d="${d}" ${extra}/>`;

const SHAPES = {
  bulb: {
    box: '0 0 80 100',
    body: P('M40 12c-15 0-25 11-24 25 1 9 6 14 10 19 3 4 4 8 4 12h20c0-4 1-8 4-12 4-5 9-10 10-19 1-14-9-25-24-25z')
      + P('M31 74h18M32 81h16M35 88h10', 'class="soft"')
      + P('M40 2v-2M10 14l-5-5M70 14l5-5M2 38h-4M78 38h4', 'class="soft"')
      + P('M34 46c2-6 10-6 12 0', 'class="soft"'),
  },
  atom: {
    box: '0 0 120 120',
    body: P('M60 22c30 0 50 17 50 38s-20 38-50 38S10 81 10 60 30 22 60 22z', 'transform="rotate(30 60 60)"')
      + P('M60 22c30 0 50 17 50 38s-20 38-50 38S10 81 10 60 30 22 60 22z', 'transform="rotate(-30 60 60)"')
      + P('M60 24c27 0 46 16 46 36s-19 36-46 36S14 80 14 60s19-36 46-36z', 'transform="rotate(90 60 60)" class="soft"')
      + P('M55 58a5 5 0 1 0 10 0a5 5 0 1 0-10 0'),
  },
  triangle: {
    box: '0 0 130 110',
    body: P('M12 96L112 96L14 14Z') + P('M14 82h14v14', 'class="soft"')
      + P('M60 106c2-4 6-4 8 0M2 56c4 0 4-4 0-6M66 46c4 2 6-2 4-5', 'class="soft"'),
  },
  star: {
    box: '0 0 60 60',
    body: P('M30 4l7 17 19 2-15 12 5 19-16-10-16 10 5-19L4 23l19-2z'),
  },
  arrow: {
    box: '0 0 140 70',
    body: P('M6 52C26 14 58 8 74 30s34 26 56 4') + P('M116 30l15 4-5 15', 'class="soft"'),
  },
  spiral: {
    box: '0 0 80 80',
    body: P('M43.0 40.0 L43.4 40.3 L43.8 40.8 L44.1 41.3 L44.3 41.9 L44.5 42.5 L44.6 43.2 L44.5 43.9 L44.4 44.7 L44.2 45.5 L43.8 46.2 L43.3 47.0 L42.8 47.7 L42.1 48.3 L41.3 48.9 L40.4 49.4 L39.4 49.8 L38.3 50.2 L37.2 50.3 L36.0 50.4 L34.7 50.3 L33.5 50.1 L32.2 49.7 L31.0 49.2 L29.8 48.5 L28.6 47.6 L27.5 46.6 L26.5 45.5 L25.6 44.2 L24.8 42.8 L24.2 41.2 L23.7 39.6 L23.4 37.9 L23.3 36.1 L23.4 34.3 L23.6 32.5 L24.1 30.6 L24.8 28.8 L25.7 27.0 L26.8 25.3 L28.2 23.7 L29.7 22.2 L31.4 20.9 L33.2 19.7 L35.2 18.7 L37.4 17.9 L39.6 17.3 L42.0 16.9 L44.4 16.8 L46.9 17.0 L49.4 17.4 L51.8 18.1 L54.2 19.1 L56.6 20.3 L58.8 21.8 L60.9 23.5 L62.8 25.5 L64.5 27.7 L66.1 30.1 L67.4 32.7 L68.4 35.5 L69.1 38.4 L69.6 41.4 L69.7 44.5 L69.5 47.6 L69.0 50.7 L68.1 53.8 L66.9 56.8 L65.4 59.7 L63.6 62.5 L61.4 65.1 L59.0 67.5 L56.3 69.7 L53.4 71.6 L50.2 73.2 L46.9 74.5 L43.3 75.4 L39.7 76.0 L36.0 76.2 L32.2 76.1 L28.5 75.5 L24.7 74.5 L21.1 73.2 L17.6 71.4 L14.2 69.3 L11.0 66.8 L8.1 63.9 L5.5 60.8 L3.1 57.3 L1.2 53.6 L-0.4 49.7 L-1.6 45.6 L-2.4 41.3 L-2.8 37.0 L-2.7 32.6 L-2.1 28.1 L-1.1 23.7 L0.4 19.4 L2.4 15.3 L4.8 11.3 L7.6 7.6 L10.8 4.1 L14.3 0.9 L18.3 -1.9 L22.5 -4.3 L27.0 -6.2 L31.7 -7.7 L36.5 -8.8 L41.5 -9.3 L46.6 -9.3 L51.7 -8.8 L56.8 -7.7 L61.7 -6.2 L66.5 -4.1 L71.2 -1.5 L75.5 1.6 L79.6 5.1 L83.3 9.1 L86.6 13.4 L89.4 18.2 L91.8 23.2 L93.7 28.4 L95.0 33.9 L95.7 39.6 L95.9 45.3 L95.5 51.0 L94.5 56.8 L92.9 62.4 L90.7 67.9 L88.0 73.2 L84.7 78.2 L80.8 82.8 L76.5 87.1 L71.8 90.9 L66.6 94.3 L61.1 97.1 L55.2 99.4 L49.2 101.1 L42.9 102.1 L36.6 102.5 L30.1 102.3 L23.7 101.3 L17.4 99.8 L11.2 97.5 L5.3 94.7 L-0.4 91.2 L-5.7 87.1 L-10.6 82.5 L-15.0 77.4 L-18.9 71.8 L-22.2 65.8 L-24.9 59.4 L-27.0 52.8 L-28.4 45.9 L-29.0 38.9 L-29.0 31.8 L-28.2 24.8 L-26.7 17.7 L-24.5 10.9 L-21.6 4.2'),
  },
  pencil: {
    box: '0 0 120 40',
    body: P('M10 20l14-10h86v20H24z') + P('M24 10v20M98 10v20', 'class="soft"') + P('M10 20l7 0', 'class="soft"'),
  },
  book: {
    box: '0 0 120 80',
    body: P('M60 18c-14-10-34-12-52-8v58c18-4 38-2 52 8 14-10 34-12 52-8V10c-18-4-38-2-52 8z') + P('M60 18v58', 'class="soft"')
      + P('M18 26c10-2 22-1 32 3M18 38c10-2 22-1 32 3M70 29c10-4 22-5 32-3', 'class="soft"'),
  },
  wave: {
    box: '0 0 160 50',
    body: P('M4 25c12-24 24-24 36 0s24 24 36 0 24-24 36 0 24 24 36 0'),
  },
};

// <svg> markup for one doodle. style: CSS for size/position, delay: draw-in delay in seconds.
export function doodle(name, { style = '', delay = 0.2, cls = '' } = {}) {
  const s = SHAPES[name];
  if (!s) return '';
  return `<svg class="doodle ${cls}" viewBox="${s.box}" style="--d:${delay}s;${style}" aria-hidden="true" focusable="false">${s.body}</svg>`;
}

// A pencil underline for headings.
export function scribble() {
  return '<svg class="scribble" viewBox="0 0 260 18" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path pathLength="1" d="M3 11c40-6 80-8 120-5s90 5 134-2"/></svg>';
}
