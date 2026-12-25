/* Choices that stay in view: native radio buttons drawn as tiles (#133). */

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
  /** Adds a picture or an icon beside the label. */
  decorate?(face: HTMLElement): void;
}

export interface ChoiceOptions<T extends string> {
  /** The group's id. Each radio is `<name>-<value>`, so a redraw can give it back the focus. */
  readonly name: string;
  readonly legend: string;
  readonly choices: readonly Choice<T>[];
  readonly value: T;
  readonly className?: string;
  /** The id of a note about the group. */
  readonly describedBy?: string;
  readonly signal: AbortSignal;
  onChange(value: T): void;
}

export function renderChoices<T extends string>(parent: HTMLElement, options: ChoiceOptions<T>): HTMLFieldSetElement {
  const { name, signal, onChange } = options;
  const group = document.createElement('fieldset');
  group.id = name;
  group.className = options.className ? `choices ${options.className}` : 'choices';
  if (options.describedBy) group.setAttribute('aria-describedby', options.describedBy);
  const legend = document.createElement('legend');
  legend.textContent = options.legend;
  const list = document.createElement('div');
  list.className = 'choice-list';
  for (const choice of options.choices) {
    const tile = document.createElement('label');
    tile.className = 'choice';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.id = `${name}-${choice.value}`;
    radio.value = choice.value;
    radio.checked = choice.value === options.value;
    radio.addEventListener('change', () => onChange(choice.value), { signal });
    const face = document.createElement('span');
    face.className = 'choice-face';
    const label = document.createElement('span');
    label.className = 'choice-label';
    label.textContent = choice.label;
    face.append(label);
    choice.decorate?.(face);
    tile.append(radio, face);
    list.append(tile);
  }
  group.append(legend, list);
  parent.append(group);
  return group;
}
