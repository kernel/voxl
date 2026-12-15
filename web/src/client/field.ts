// The focus stream describes fields in remote screen pixels, not video pixels.
type Size = { w: number; h: number };
type Rect = Size & { x: number; y: number };
export interface Field {
	type: string;
	inputMode?: string;
	enterKeyHint?: string;
	rect?: Rect;
	targetId?: string;
}
export interface Focus {
	focus: Field | null;
	fields: Field[];
	pageFocused: boolean;
	screen: Size | null;
}

export function fieldAt(state: Focus, desk: Size, x: number, y: number) {
	if (state.screen) {
		x *= state.screen.w / desk.w;
		y *= state.screen.h / desk.h;
	}
	const fields = state.focus ? [state.focus, ...state.fields] : state.fields;
	return fields.find(
		({ rect: r }) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
	);
}

export function inputMode(field?: Field | null) {
	if (!field || field.type === 'password') return 'text';
	const mode = field.inputMode || field.type;
	if (mode === 'number') return 'decimal';
	return ['numeric', 'decimal', 'tel', 'search', 'email', 'url'].includes(mode)
		? mode
		: 'text';
}

// Keep the field in the visible strip above the key row. When even that strip
// is shorter than the field (landscape), keep its text line in the middle.
export function keyboardShift(
	top: number,
	bottom: number,
	y: number,
	height: number
) {
	if (height > bottom - top) return (top + bottom - height) / 2 - y;
	return Math.max(top - y, Math.min(0, bottom - y - height));
}
