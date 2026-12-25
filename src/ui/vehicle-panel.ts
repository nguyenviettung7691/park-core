import { vi } from '../messages';
import type { ScreenContext } from '../runtime-types';
import { renderChoices } from './choice-tiles';
import { renderControlsFor } from './controls-guide';
import type { MainMenuDeps } from './main-menu';
import { el, icon } from './menu-icons';
import { carPictureUrl } from './menu-pictures';

/* "Xe và điều khiển": what lessons and free drive share (#133). */

export function renderVehiclePanel(parent: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void {
  const { onAction, signal } = deps;
  const panel = el('section', 'menu-panel vehicle-panel', parent);
  const head = el('div', 'section-head', panel);
  const title = el('h2', 'section-title', head);
  title.id = 'vehicle-panel-heading';
  title.append(icon('wheel', 'section-icon'), vi.setupLabel);
  panel.setAttribute('aria-labelledby', title.id);
  el('p', 'panel-note', head, vi.menuSetupNote);

  const car = el('div', 'vehicle-choice', panel);
  // The turning car (render/car-preview.ts) covers this picture once it is drawn.
  const preview = el('div', 'car-preview', car);
  preview.dataset.carPreview = '';
  const still = el('img', 'car-still', preview);
  still.src = carPictureUrl(context.selectedVehicleId);
  still.alt = '';
  renderChoices(car, {
    name: 'vehicle', legend: vi.vehicleLabel, className: 'choices--switch',
    choices: (['sedan', 'cuv'] as const).map((value) => ({ value, label: vi[value] })),
    value: context.selectedVehicleId, signal,
    onChange: (vehicleId) => onAction({ type: 'select-vehicle', vehicleId }),
  });

  const controls = el('div', 'control-choice', panel);
  deps.inputControls(controls);
  const details = el('details', 'full-controls', controls);
  el('summary', '', details, vi.fullControls);
  details.append(renderControlsFor(deps.input?.source ?? context.settings.inputSource, deps.input?.guideKind));
}
