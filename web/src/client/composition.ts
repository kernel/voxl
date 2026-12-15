// Phone keyboards revise an entire composing word on each keystroke. Send just
// the changed suffix, so the remote field updates before the user hits Space.
export function compositionEdit(previous: string, next: string) {
	const before = Array.from(previous);
	const after = Array.from(next);
	let i = 0;
	while (i < before.length && before[i] === after[i]) i++;
	return { backspaces: before.length - i, text: after.slice(i).join('') };
}
