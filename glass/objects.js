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

// a square turned onto its corner, 39.5 degrees clockwise
const DIAMOND = Array.from({ length: 4 }, (_, i) => {
  const a = (i * 90 - 135 + 39.5) * Math.PI / 180, r = 412.5 * Math.SQRT2;
  return [r * Math.cos(a), r * Math.sin(a), 104];
});

const PEBBLE = 'M446.6 0.0C431.8 58.5 407.4 110.6 379.4 157.2C351.5 203.8 319.3 245.1 283.6 283.6C247.9 322.1 208.1 358.0 161.6 390.2C115.1 422.4 61.4 451.9 0.0 469.1C-61.4 486.4 -131.1 487.7 -191.7 462.8C-252.3 437.8 -301.1 389.5 -337.6 337.6C-374.0 285.6 -400.1 229.9 -418.8 173.5C-437.4 117.0 -449.5 59.6 -455.5 0.0C-461.6 -59.6 -460.8 -121.9 -449.3 -186.1C-437.9 -250.3 -414.5 -317.7 -369.9 -369.9C-325.2 -422.0 -260.6 -455.0 -194.8 -470.2C-129.0 -485.4 -62.6 -486.0 0.0 -478.0C62.6 -470.0 121.9 -453.6 178.2 -430.2C234.5 -406.8 287.9 -375.6 335.0 -335.0C382.2 -294.5 423.2 -243.3 443.5 -183.7C463.8 -124.1 461.3 -58.5 446.6 0.0Z';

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
  {
    name: 'square',
    path: roundedPath(DIAMOND),
    size: 8.7, lean: 0, turn: -9, fade: 120,
    glass: ['#8A8883', '#A09B9F', '#B3A8BB', '#BDA6CF', '#BC9ED8', '#C2A6DC', '#BA93CE', '#9C60B4'], dense: 1.12,
    shadow: ['#B27CF0', '#B67EF4', '#AB68F2', '#9A45DE'],
    deep: '#13125D',
    rim: ['#BCB4BA', '#817F77', '#454535', '#1A1B18', '#4A4640', '#DAC1B4', '#B4787D', '#8A3A78',
      '#13125D', '#270D66', '#301268', '#5C4486', '#3A1A78', '#936CB2', '#A47FC1', '#BA9ECE'],
    lamp: '#F2E6FF', wash: '#FFBBDD',
    frost: 0.7, flecks: 0.95, fleck: '#F8F3FC',
  },
  {
    name: 'pebble',
    path: PEBBLE,
    size: 7.9, lean: 0, turn: -9, fade: 258,
    glass: ['#4B6E56', '#4E7558', '#547C5B', '#638868', '#7C9B81', '#9BACA0', '#B9BBB9', '#C9C7C8'], dense: 1.0,
    shadow: ['#2AA65C', '#45B870', '#5CC282', '#72CB90'],
    deep: '#0C2A12',
    rim: ['#458946', '#85B582', '#C0D4BA', '#D6DDCD', '#CBCBC2', '#AFB0A5', '#7C805D', '#96A28D',
      '#B9CBA2', '#8A9A20', '#1C2410', '#191819', '#232323', '#303131', '#353836', '#2A5A2E'],
    lamp: '#EEF7EC', wash: '#D5E8B4',
    frost: 0.7, flecks: 0.95, fleck: '#F0FAEF',
  },
];
