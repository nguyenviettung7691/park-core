/* Picks from a group of tiles in the main menu, or from the dropdown of the same id elsewhere. */

function control(root: ParentNode, group: string): HTMLSelectElement | HTMLFieldSetElement {
  const node = root.querySelector(`#${group}`);
  if (!(node instanceof HTMLSelectElement) && !(node instanceof HTMLFieldSetElement)) {
    throw new Error(`Choice missing: ${group}`);
  }
  return node;
}

export function choose(root: ParentNode, group: string, value: string): void {
  const node = control(root, group);
  if (node instanceof HTMLSelectElement) {
    node.value = value;
    node.dispatchEvent(new Event('change'));
    return;
  }
  const radio = node.querySelector<HTMLInputElement>(`#${group}-${value}`);
  if (!radio) throw new Error(`Choice missing: ${group}-${value}`);
  radio.focus();
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
}

export function chosen(root: ParentNode, group: string): string | undefined {
  const node = control(root, group);
  return node instanceof HTMLSelectElement ? node.value
    : node.querySelector<HTMLInputElement>('input:checked')?.value;
}

/** [value, visible name] of every choice, in order. */
export function choicesOf(root: ParentNode, group: string): (readonly [string, string | null])[] {
  return [...control(root, group).querySelectorAll('input')]
    .map((radio) => [radio.value, radio.closest('label')!.textContent] as const);
}
