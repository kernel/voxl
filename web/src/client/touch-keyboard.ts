import type { App } from './app';
import { el } from './app';
import { fieldAt, inputMode, keyboardShift } from './field';
import type { Field, Focus } from './field';
import type { setupKeyboard } from './keyboard';

/** Pages can drop focus for a moment, as when they redraw a field. Keep the keyboard
 * open for this long (ms): Safari only reopens it for a tap. */
const BLUR_GRACE = 300;
/** Embedded: how much of the desktop below the field to show above the key row (CSS px). */
const BELOW_FIELD = 40;

export function setupTouchKeyboard(
	app: App,
	keys: ReturnType<typeof setupKeyboard>
) {
	const { kbd, surface, tools, desk } = app;
	const row = el('touch-keys');
	const copy = el('copy-btn');
	const toggle = el('kb-btn');
	const viewport = window.visualViewport;
	const params = new URLSearchParams(location.search);
	const jwt = params.get('jwt');
	const mode = params.get('tapKeyboard');
	let stream: EventSource | undefined;
	let state: Focus | null = null;
	let anchor = 0.5;
	let shift = 0;
	// Only a tap, never focus from an unrelated script, may open the keyboard.
	let waiting = 0;
	let blurTimer = 0;
	let copyTimer = 0;
	let keyboardUp = false;
	let back: CloseWatcher | undefined;

	function layout(field = state?.pageFocused ? state.focus : null) {
		if (row.hidden) return;
		const top = viewport?.offsetTop ?? 0;
		const end = top + (viewport?.height ?? innerHeight);
		const rowTop = end - row.offsetHeight;
		row.style.top = `${rowTop}px`;
		const box = surface.getBoundingClientRect();
		const r = field?.rect;
		const scale = box.height / (state?.screen?.h || desk.h);
		// The field or, without a focus report, the most recent tap.
		const y = box.top - shift + (r ? r.y * scale : anchor * box.height);
		const height = r ? r.h * scale : 0;
		// On a wide screen the row takes only the side away from the field (index.html),
		// which may then sit beside it instead of above it.
		row.style.left = '';
		const docked = row.offsetWidth < innerWidth;
		let bottom = rowTop;
		if (docked) {
			const x = box.left + (r ? r.x * scale : 0);
			const width = r ? r.w * scale : 0;
			const onRight = x + width / 2 < innerWidth / 2;
			const left = onRight ? innerWidth - row.offsetWidth : 0;
			row.style.left = `${left}px`;
			const clear = onRight ? x + width <= left : x >= row.offsetWidth;
			if (r && clear) bottom = end;
		}
		if (app.inIframe) {
			// A frame can't see the keyboard, but the browser scrolls the embedding page
			// to the focused element as it opens. Bring the field down to the key row,
			// with some of the desktop below it, and put kbd over both.
			const rest = box.top - shift + box.height - y - height;
			const room = bottom - top - height;
			const below = docked ? 0 : Math.max(0, Math.min(BELOW_FIELD, rest, room));
			shift = bottom - below - height - y;
			const from = Math.min(y + shift, rowTop);
			kbd.style.top = `${from}px`;
			kbd.style.height = `${end - from}px`;
		} else if (box.height > bottom - top)
			// Too tall to show whole: keep the field above the controls.
			shift = keyboardShift(top, bottom, y, height);
		else shift = keyboardShift(top, bottom, box.top - shift, box.height);
		surface.style.top = `${shift}px`;
	}

	function open(field?: Field | null) {
		if (app.readOnly || !desk.w || document.hidden) return;
		kbd.inputMode = inputMode(field);
		kbd.enterKeyHint =
			field?.enterKeyHint || (field?.type === 'search' ? 'search' : '');
		row.hidden = false;
		tools.hidden = true;
		visible?.disconnect();
		// A frame isn't told that Android's Back hid the keyboard. Take the next Back to
		// close the row, or it would leave the page.
		if (app.inIframe && !back && 'CloseWatcher' in window) {
			back = new CloseWatcher();
			back.addEventListener('close', close);
		}
		// Before focusing: focus is what makes the browser scroll to kbd.
		layout(field);
		if (!keys.focusSoft()) close();
	}
	function cancelTap() {
		clearTimeout(waiting);
		waiting = 0;
	}
	function close() {
		cancelTap();
		clearTimeout(blurTimer);
		back?.destroy();
		back = undefined;
		keyboardUp = false;
		if (!row.hidden) {
			row.hidden = true;
			tools.hidden = false;
			if (visible) visible.observe(document.documentElement);
			else {
				shift = 0;
				surface.style.top = '';
			}
		}
		keys.blurSoft();
	}
	// Embedded: the page stays scrolled after the keyboard closes, so keep the desktop
	// in the part of the frame that shows.
	const visible = app.inIframe
		? new IntersectionObserver(
				(entries) => {
					const { top, bottom, height } = entries.at(-1)!.intersectionRect;
					if (!row.hidden || !height) return;
					// Its size without the zoom, so that Reset leaves it in view too.
					const { offsetTop: y, offsetHeight: h } = surface;
					// If it doesn't fit, leave it: scrolling the page reaches all of it.
					shift = h > height ? 0 : keyboardShift(top, bottom, y - shift, h);
					surface.style.top = `${shift}px`;
				},
				{ threshold: Array.from({ length: 101 }, (_, i) => i / 100) }
			)
		: undefined;
	function resize() {
		if (row.hidden) return;
		const up =
			!!viewport && innerHeight - viewport.height * viewport.scale > 120;
		// Android Back hides the keyboard without blurring its textarea.
		if (keyboardUp && !up) return close();
		keyboardUp = up;
		layout();
	}
	viewport?.addEventListener('resize', resize);
	viewport?.addEventListener('scroll', () => layout());
	window.addEventListener('resize', () => layout());
	kbd.addEventListener('blur', () => {
		if (!row.hidden) close();
	});
	toggle.addEventListener('click', () => open(state?.focus));
	// Keep focus on kbd, or the keyboard closes. Safari on iPhone sometimes sends
	// mousedown, which moves focus, even when pointerdown was prevented.
	for (const type of ['pointerdown', 'mousedown'])
		row.addEventListener(type, (e) => e.preventDefault());
	row.addEventListener('click', (e) => {
		const key = (e.target as Element).closest('button')?.dataset.key;
		if (!key) return;
		if (key === 'Hide') close();
		else keys.shortcut(key);
	});
	function withdraw() {
		clearTimeout(copyTimer);
		copy.hidden = true;
	}
	copy.addEventListener('click', () => {
		keys.shortcut('Copy');
		withdraw();
	});

	function report(next: Focus) {
		const previous = state?.focus;
		state = next;
		if (!waiting && row.hidden) return;
		if (next.pageFocused && next.focus) {
			cancelTap();
			if (previous?.targetId !== next.focus.targetId) {
				// Pages can redraw a field mid-word; the word goes to the new one.
				keys.flushText();
				keys.resetText();
			}
			open(next.focus);
		} else if (previous && !waiting) {
			clearTimeout(blurTimer);
			blurTimer = window.setTimeout(closeIfBlurred, BLUR_GRACE);
		}
	}
	function closeIfBlurred() {
		if (!state || waiting || (state.pageFocused && state.focus)) return;
		// No field is left to take an unfinished word; the page could read it as shortcuts.
		keys.resetText();
		close();
	}
	function update() {
		if (app.readOnly || !desk.w || document.hidden) {
			stream?.close();
			stream = undefined;
			state = null;
			withdraw();
			close();
			return;
		}
		if (
			stream ||
			!jwt ||
			params.get('focusSignal') === 'off' ||
			!/^\/browser\/live\/?$/.test(location.pathname)
		)
			return;
		stream = new EventSource(
			`/browser/kernel/live-view/focus?jwt=${encodeURIComponent(jwt)}`
		);
		stream.addEventListener('message', (e) => {
			if (stream === e.target) report(JSON.parse(e.data));
		});
		stream.addEventListener('error', () => {
			state = null;
		});
	}
	document.addEventListener('visibilitychange', update);
	return {
		update,
		begin: cancelTap,
		tap(x: number, y: number) {
			if (app.readOnly || !desk.w) return;
			withdraw();
			keys.resetText();
			anchor = y / desk.h;
			if (mode === 'off') return;
			const hit = state && fieldAt(state, desk, x, y);
			// Focus inside the tap for browsers that require user activation. The
			// subsequent report also covers indirect focus (e.g. tapping a label).
			if (hit || mode === 'always') open(hit);
			if (!stream || mode === 'always') return;
			waiting = window.setTimeout(() => {
				waiting = 0;
				closeIfBlurred();
			}, 1000);
		},
		selection() {
			if (app.readOnly || !desk.w) return;
			clearTimeout(copyTimer);
			copy.hidden = false;
			copyTimer = window.setTimeout(withdraw, 10000);
		},
	};
}
