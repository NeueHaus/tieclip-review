/**
 * Pen strokes: raw points in, a filled outline out, so a line is thin where the pen is light and
 * full where it presses, and tapers at both ends like ink. No library.
 *
 * The points are kept as drawn (so the line ends where the pen lifts); smoothing happens only
 * when the outline is built.
 */
import type { Rect, Stroke } from './types.js';

/** Points closer than this (page px) add weight and no shape. */
const MIN_STEP = 1;
/** How many points each end takes to reach full width. */
const TAPER = 6;

export function addPoint(stroke: Stroke, x: number, y: number, pressure: number, force = false) {
	const last = stroke.points[stroke.points.length - 1];
	const point = [r1(x), r1(y), Math.round(Math.min(1, Math.max(0, pressure)) * 100) / 100];
	if (last) {
		const [lx = 0, ly = 0] = last;
		if ((x - lx) ** 2 + (y - ly) ** 2 < MIN_STEP ** 2) {
			if (!force) return false;
			// the lift lands on the last point: replace it, so the end keeps a direction and a round cap
			stroke.points[stroke.points.length - 1] = point;
			return true;
		}
	}
	stroke.points.push(point);
	return true;
}

/**
 * The SVG path of the stroke's outline. While a line is being drawn (live), only its start
 * tapers: the end under the pen stays full, and the start does not change as the line grows.
 */
export function outlinePath(stroke: Stroke, live = false): string {
	const raw = stroke.points;
	const n = raw.length;
	if (!n) return '';
	const at = (i: number) => raw[Math.max(0, Math.min(n - 1, i))] ?? [0, 0, 0.5];
	// a light average with the neighbours: calm lines, corners kept
	const pts = raw.map((p, i) => {
		if (i === 0 || i === n - 1) return p;
		const a = at(i - 1);
		const b = at(i + 1);
		return [
			((a[0] ?? 0) + 2 * (p[0] ?? 0) + (b[0] ?? 0)) / 4,
			((a[1] ?? 0) + 2 * (p[1] ?? 0) + (b[1] ?? 0)) / 4,
			p[2] ?? 0.5
		];
	});
	const radius = (i: number) => {
		const p = pts[i]?.[2] ?? 0.5;
		const r = (stroke.size * (0.3 + 0.8 * p)) / 2;
		const t = live ? i / TAPER : Math.min(i, n - 1 - i) / TAPER;
		return r * (0.45 + 0.55 * Math.min(1, t));
	};
	if (n === 1) {
		const [x = 0, y = 0] = pts[0] ?? [];
		const r = radius(0);
		return `M${r1(x - r)},${r1(y)}a${r1(r)},${r1(r)} 0 1,0 ${r1(2 * r)},0a${r1(r)},${r1(r)} 0 1,0 ${r1(-2 * r)},0Z`;
	}
	const left: number[][] = [];
	const right: number[][] = [];
	let nx = 0;
	let ny = 1;
	for (let i = 0; i < n; i++) {
		const a = pts[Math.max(0, i - 1)] ?? [];
		const b = pts[Math.min(n - 1, i + 1)] ?? [];
		const dx = (b[0] ?? 0) - (a[0] ?? 0);
		const dy = (b[1] ?? 0) - (a[1] ?? 0);
		const len = Math.hypot(dx, dy);
		// two points on top of each other have no direction: keep the last one
		if (len > 0.01) {
			nx = -dy / len;
			ny = dx / len;
		}
		const [x = 0, y = 0] = pts[i] ?? [];
		const r = radius(i);
		left.push([x + nx * r, y + ny * r]);
		right.push([x - nx * r, y - ny * r]);
	}
	const back = right.reverse();
	const end = radius(n - 1);
	const start = radius(0);
	const [l0x = 0, l0y = 0] = left[0] ?? [];
	const [b0x = 0, b0y = 0] = back[0] ?? [];
	return (
		`M${r1(l0x)},${r1(l0y)}${curve(left)}` +
		`A${r1(end)},${r1(end)} 0 0,0 ${r1(b0x)},${r1(b0y)}${curve(back)}` +
		`A${r1(start)},${r1(start)} 0 0,0 ${r1(l0x)},${r1(l0y)}Z`
	);
}

/** A smooth line through the points: quadratic curves between their midpoints. */
function curve(pts: number[][]): string {
	let d = '';
	for (let i = 1; i < pts.length - 1; i++) {
		const [x = 0, y = 0] = pts[i] ?? [];
		const [nx = 0, ny = 0] = pts[i + 1] ?? [];
		d += `Q${r1(x)},${r1(y)} ${r1((x + nx) / 2)},${r1((y + ny) / 2)}`;
	}
	const [lx = 0, ly = 0] = pts[pts.length - 1] ?? [];
	return `${d}L${r1(lx)},${r1(ly)}`;
}

/** The box around all strokes, with the pen's width on each side. */
export function boundsOf(strokes: Stroke[]): Rect | null {
	let x0 = Infinity;
	let y0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	for (const s of strokes) {
		for (const [x = 0, y = 0] of s.points) {
			x0 = Math.min(x0, x - s.size);
			y0 = Math.min(y0, y - s.size);
			x1 = Math.max(x1, x + s.size);
			y1 = Math.max(y1, y + s.size);
		}
	}
	if (x0 === Infinity) return null;
	return { x: r1(x0), y: r1(y0), w: r1(x1 - x0), h: r1(y1 - y0) };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
