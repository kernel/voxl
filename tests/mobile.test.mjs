import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textEdit } from '../web/src/client/text-edit.ts';
import { fieldAt, inputMode, keyboardShift } from '../web/src/client/field.ts';

test('a tap uses screen coordinates even when the video is downscaled', () => {
	const desk = { w: 960, h: 540 };
	const email = { type: 'email', rect: { x: 800, y: 200, w: 400, h: 64 } };
	const state = { fields: [email], focus: null, screen: { w: 1920, h: 1080 } };
	assert.equal(fieldAt(state, desk, 410, 120), email);
	assert.equal(fieldAt(state, desk, 600, 120), undefined);
	assert.equal(fieldAt(state, desk, 410, 132), undefined);
});

test('the focused field wins over overlapping fields and missing bounds are skipped', () => {
	const desk = { w: 1000, h: 1000 };
	const rect = { x: 20, y: 10, w: 100, h: 50 };
	const focus = { type: 'tel', rect };
	const state = { focus, fields: [{ type: 'text' }, { type: 'email', rect }] };
	assert.equal(fieldAt(state, desk, 40, 20), focus);
	assert.equal(fieldAt({ ...state, focus: null }, desk, 40, 20).type, 'email');
});

test('keyboard layout follows the field without reusing the previous layout', () => {
	assert.equal(inputMode({ type: 'tel' }), 'tel');
	assert.equal(inputMode({ type: 'email' }), 'email');
	assert.equal(inputMode({ type: 'number', inputMode: 'numeric' }), 'numeric');
	assert.equal(inputMode({ type: 'number' }), 'decimal');
	assert.equal(inputMode({ type: 'password', inputMode: 'email' }), 'text');
	assert.equal(inputMode(null), 'text');
});

test('keyboard pan accounts for a scrolled viewport and leaves visible fields alone', () => {
	assert.equal(keyboardShift(312, 744, 277, 232), 35);
	assert.equal(keyboardShift(312, 744, 550, 32), 0);
	assert.equal(keyboardShift(312, 744, 725, 32), -13);
	assert.equal(keyboardShift(237, 267, 100, 40), 132);
});

test('a composing word is sent incrementally without repeating its final commit', () => {
	assert.deepEqual(textEdit('q', 'qa'), { backspaces: 0, text: 'a' });
	assert.deepEqual(textEdit('qa', 'qa'), { backspaces: 0, text: '' });
	assert.deepEqual(textEdit('a🙂', 'a🙃'), {
		backspaces: 1,
		text: '🙃',
	});
	assert.deepEqual(textEdit('qa', ''), { backspaces: 2, text: '' });
});

test('Backspace takes a whole emoji but only the last mark of a letter', () => {
	assert.deepEqual(textEdit('A👍🏽', 'A'), { backspaces: 1, text: '' });
	assert.deepEqual(textEdit('ที', 'ที่'), { backspaces: 0, text: '\u0e48' });
});

test('Copy begins the write during the tap and resolves it with the next update', async (t) => {
	const { createClipboard } = await import('../web/src/client/clipboard.ts');
	let payload;
	let writes = 0;
	const define = (obj, name, value) => {
		const previous = Object.getOwnPropertyDescriptor(obj, name);
		Object.defineProperty(obj, name, { configurable: true, value });
		t.after(() => {
			if (previous) Object.defineProperty(obj, name, previous);
			else delete obj[name];
		});
	};
	define(
		globalThis,
		'window',
		Object.assign(new EventTarget(), { setTimeout })
	);
	define(globalThis, 'ClipboardItem', function ClipboardItem(data) {
		this.data = data;
	});
	define(navigator, 'clipboard', {
		async write([item]) {
			writes++;
			payload = item.data['text/plain'];
			await payload;
		},
		async writeText() {
			writes++;
		},
	});
	const clipboard = createClipboard({ inIframe: false });
	const writing = clipboard.prepareCopy();
	assert.equal(writes, 1);
	clipboard.onRemoteText('selected word');
	await writing;
	assert.equal(await (await payload).text(), 'selected word');
	clipboard.flush();
	assert.equal(writes, 1);
});
