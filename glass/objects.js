// The objects you click through. To add one: paste any closed SVG path as `path` (any size, it gets
// centred and fitted) and pick its colours.
//   size    longest side, in scene units (the arrow is 8.73)
//   lean    degrees, clockwise from upright
//   turn    degrees turned away from the camera
//   fade    which way the colour runs through the glass: 90 is bottom to top, 0 is left to right
//   glass   colours of the glass along that fade, evenly spaced
//   dense   how deep that colour goes: lower is clearer
//   shadow  colours it throws on the floor, along the same fade
//   deep    darkest colour in the rim, at the bottom left
//   rim     optional: rim colours clockwise from the right-hand side, instead of ones made from the glass
//   lamp    tint of the light behind it (the one the cursor carries)
//   wash    tint of the glow on the right of the backdrop
//   frost   how much fine texture is in the glass
//   flecks  how many and how bright, and their colour

// polygon [[x, y, cornerRadius], ...] to an SVG path with rounded corners
function roundedPath(points) {
  const n = points.length;
  let d = '';
  points.forEach(([x, y, r], i) => {
    const [ax, ay] = points[(i + n - 1) % n], [bx, by] = points[(i + 1) % n];
    const la = Math.hypot(ax - x, ay - y), lb = Math.hypot(bx - x, by - y);
    const ua = [(ax - x) / la, (ay - y) / la], ub = [(bx - x) / lb, (by - y) / lb];
    const half = Math.acos(ua[0] * ub[0] + ua[1] * ub[1]) / 2;
    const t = r / Math.tan(half);
    const turn = ua[0] * ub[1] - ua[1] * ub[0] < 0 ? 1 : 0;
    d += `${i ? 'L' : 'M'}${x + ua[0] * t} ${y + ua[1] * t}A${r} ${r} 0 0 ${turn} ${x + ub[0] * t} ${y + ub[1] * t}`;
  });
  return d + 'Z';
}

// corners of a regular hexagon standing on a point
const HEXAGON = Array.from({ length: 6 }, (_, i) => {
  const a = (i * 60 - 90) * Math.PI / 180;
  return [501 * Math.cos(a), 501 * Math.sin(a), 116];
});

const OBJECTS = [
  {
    name: 'arrow',
    path: 'M94.43 194.23 L416.82 857.33 A105 105 0 0 1 281.93 1000.14 L15.03 888.68 A39 39 0 0 0 -15.03 888.68 L-281.93 1000.14 A105 105 0 0 1 -416.82 857.33 L-94.43 194.23 A105 105 0 0 1 94.43 194.23 Z',
    size: 8.7306, lean: -26, turn: -24, fade: 90,
    glass: ['#C5925A', '#CD9F6B', '#DABB98', '#E3D0BC', '#E8E2DA', '#E9E9E8', '#E1E1DF'], dense: 0.68,
    shadow: ['#FF9E00', '#FFB722', '#FFD560', '#F8F4F2'],
    deep: '#870600', lamp: '#FFE7C8', wash: '#CEBFFF',
    frost: 0.6, flecks: 0.8, fleck: '#FFF7E7',
  },
  {
    name: 'hexagon',
    path: roundedPath(HEXAGON),
    size: 8.1, lean: 5.8, turn: -5, fade: 26,
    glass: ['#36A2F4', '#3E9CE2', '#4C93C4', '#6A93AB', '#8A9599', '#B4B8B8', '#DCDEDB'], dense: 0.95,
    shadow: ['#0090FF', '#36A2FF', '#8FB4D6', '#C4CACE'],
    deep: '#000FBE',
    rim: ['#B4B6AC', '#9B9A94', '#A4B0B2', '#B4CFE2', '#84BADF', '#2C82D1', '#0046D6', '#1014CC',
      '#00088D', '#0A1E80', '#6A9AD0', '#355F84', '#23283A', '#282828', '#5E5D59', '#7C7B74'],
    lamp: '#DDEBFF', wash: '#98A8FF',
    frost: 0.7, flecks: 0.95, fleck: '#F2F7FB',
  },
];
