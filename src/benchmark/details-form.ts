import { vi } from '../messages';
import {
  DETAIL_KEYS, type ComputerDetails, type DetailKey, type SavedDetail,
} from '../storage/computer-details';
import { fillDetail, type ComputerReading } from './computer';
import { element } from './dom';
import { MIN_REFRESH_HZ, isFastScreen, isSlowScreen } from './report';

const FIELDS: Readonly<Record<DetailKey, { readonly label: string; readonly hint: string; readonly type?: string }>> = {
  cpu: { label: 'CPU thực tế', hint: 'Tên CPU và số nhân' },
  gpu: { label: 'GPU thực tế', hint: 'Tên GPU và dung lượng VRAM' },
  ram: { label: 'RAM thực tế', hint: 'Dung lượng và loại RAM' },
  os: { label: 'Hệ điều hành (kèm bản dựng)', hint: 'Ví dụ: Windows 11 build ...' },
  driver: { label: 'Phiên bản driver GPU', hint: 'Xem trong trình quản lý driver' },
  browser: { label: 'Trình duyệt và phiên bản', hint: 'Chrome hoặc Edge bản ổn định mới nhất' },
  refresh: { label: 'Tần số quét màn hình thực tế (Hz)', hint: `Từ ${MIN_REFRESH_HZ} trở lên`, type: 'number' },
};

type Source = 'read' | 'remembered' | 'missing' | 'typed';
/** What a page cannot read of a detail that it fills in. */
const READ_NOTES: Readonly<Partial<Record<DetailKey, string>>> = {
  gpu: 'Đọc từ trình duyệt. Hãy thêm dung lượng VRAM.',
  ram: 'Đọc từ trình duyệt, đã làm tròn. Hãy sửa cho đúng và thêm loại RAM.',
  os: 'Đọc từ trình duyệt. Hãy thêm bản dựng.',
};

export interface DetailsFormOptions {
  /** In the settings, where every box may stay empty. */
  readonly embedded: boolean;
  readonly readComputer: () => Promise<ComputerReading>;
  readonly measureRefresh: () => Promise<number | null>;
  readonly saved: ComputerDetails;
  /** The refresh rate is being measured, or no longer: nothing else may draw meanwhile. */
  readonly onFilling: () => void;
}

/** The boxes about the computer, and the button that fills them in (#219). */
export interface DetailsForm {
  readonly fieldset: HTMLFieldSetElement;
  readonly filling: boolean;
  values(): Record<DetailKey, string>;
  readonly zoomConfirmed: boolean;
  /** Keeps what is in the boxes for the next time, in this browser alone. */
  remember(): void;
  dispose(): void;
}

export function createDetailsForm(options: DetailsFormOptions): DetailsForm {
  const { embedded, saved } = options;
  let filling = false;
  let disposed = false;
  const boxes = {} as Record<DetailKey, { readonly input: HTMLInputElement; readonly note: HTMLElement }>;
  /** What the button put into each box: any other text is the person's own. */
  const filled = new Map<DetailKey, string>();

  const button = element('button', {
    id: 'benchmark-autofill', type: 'button', className: 'quiet-action', textContent: vi.benchmarkAutofill,
  });
  button.setAttribute('aria-describedby', 'benchmark-autofill-about');
  button.setAttribute('aria-disabled', 'false');
  const status = element('p', { id: 'benchmark-autofill-status', className: 'bm-autofill-status' });
  status.setAttribute('role', 'status');
  const fieldset = element('fieldset', { className: 'bm-fields' },
    element('legend', {
      textContent: embedded ? 'Thông tin máy thực tế (có thể để trống nếu không rõ)' : 'Thông tin máy thực tế',
    }),
    element('div', { className: 'bm-autofill' }, button,
      element('p', {
        id: 'benchmark-autofill-about',
        textContent: 'Nút này điền những gì trình duyệt cho biết và những gì bạn đã nhập lần trước. ' +
          'Thông tin bạn nhập chỉ được nhớ trong trình duyệt này, từ lúc bạn bắt đầu đo, và không gửi đi đâu' +
          (embedded ? '.' : '. Thông tin chỉ rời máy trong báo cáo mà bạn tự xuất.'),
      }), status));

  for (const key of DETAIL_KEYS) {
    const { label, hint, type = 'text' } = FIELDS[key];
    const input = element('input', { id: `meta-${key}`, type, autocomplete: 'off', required: !embedded });
    const note = element('small', { id: `${input.id}-source`, className: 'bm-source' });
    input.setAttribute('aria-describedby', `${input.id}-hint ${note.id}`);
    input.addEventListener('input', () => {
      if (typed(key)) show(key, 'typed', 'Bạn đã nhập.');
      else if (input.value === '') show(key, null, '');
    });
    boxes[key] = { input, note };
    fieldset.append(element('div', { className: 'bm-field' },
      element('label', { htmlFor: input.id, textContent: label }), input,
      element('small', {
        id: `${input.id}-hint`,
        textContent: embedded && key === 'refresh' ? 'Nhập số dương; để trống nếu không rõ' : hint,
      }), note));
  }
  const zoom = element('input', { id: 'meta-confirm-zoom', type: 'checkbox' });
  fieldset.append(element('label', { className: 'bm-check' }, zoom,
    ' Tôi xác nhận trình duyệt đang ở mức thu phóng 100%.'));

  const textOf = (key: DetailKey) => boxes[key].input.value.trim();
  const typed = (key: DetailKey) => textOf(key) !== '' && textOf(key) !== filled.get(key);
  function show(key: DetailKey, source: Source | null, text: string) {
    const { note } = boxes[key];
    note.textContent = text;
    if (source) note.dataset.source = source; else delete note.dataset.source;
  }

  function noteFor(key: DetailKey, source: Exclude<Source, 'typed'>, threads: number | null): string {
    if (source === 'remembered') {
      return key === 'driver' ? 'Nhớ từ lần trước. Hãy sửa nếu bạn đã cập nhật driver.' : 'Nhớ từ lần trước.';
    }
    if (source === 'read') {
      if (key !== 'refresh') return READ_NOTES[key] ?? 'Đọc từ trình duyệt.';
      const hz = Number(textOf(key));
      return isSlowScreen(hz)
        ? `Vừa đo được ${hz} Hz, mục tiêu cần ít nhất ${MIN_REFRESH_HZ} Hz. ` +
          'Hãy đổi trong cài đặt màn hình rồi nhấn lại nút này.'
        : 'Vừa đo trên màn hình này.' +
          (isFastScreen(hz) && !embedded ? ` Báo cáo sẽ ghi rõ là trên ${MIN_REFRESH_HZ} Hz.` : '');
    }
    const said = key === 'refresh' ? 'Không đo được.'
      : key === 'cpu' && threads !== null ? `Trình duyệt chỉ cho biết CPU có ${threads} luồng, không cho biết tên.`
        : 'Trình duyệt không cho biết.';
    return `${said} ${embedded ? 'Bạn có thể điền hoặc để trống.' : 'Hãy điền.'}`;
  }

  async function fill() {
    if (filling || disposed) return;
    filling = true;
    button.setAttribute('aria-disabled', 'true');
    status.textContent = 'Đang đọc thông tin và đo tần số quét…';
    options.onFilling();
    const { details, threads } = await options.readComputer().catch(() => ({ details: {}, threads: null }) as ComputerReading);
    // Last, and alone: reading the graphics chip draws too.
    const refreshHz = await options.measureRefresh().catch(() => null);
    if (disposed) return;
    const now = { ...details,
      ...(refreshHz === null ? {} : { refresh: { text: String(refreshHz), said: String(refreshHz) } }) };
    const before = saved.read();
    for (const key of DETAIL_KEYS) {
      if (typed(key)) {
        show(key, 'typed', 'Bạn đã nhập.');
        continue;
      }
      const found = fillDetail(key, now[key], before[key]);
      boxes[key].input.value = found?.text ?? '';
      filled.set(key, found?.text ?? '');
      const source = found?.source ?? 'missing';
      show(key, source, noteFor(key, source, threads));
    }
    announce();
    filling = false;
    button.setAttribute('aria-disabled', 'false');
    options.onFilling();
  }

  function announce() {
    const empty = DETAIL_KEYS.filter((key) => textOf(key) === '');
    const refresh = textOf('refresh');
    status.textContent = [
      empty.length === 0 ? `Đã điền đủ ${DETAIL_KEYS.length} ô.`
        : `Đã điền ${DETAIL_KEYS.length - empty.length} trên ${DETAIL_KEYS.length} ô. ` +
          `Còn trống: ${empty.map((key) => FIELDS[key].label).join(', ')}.`,
      ...(refresh !== '' && isSlowScreen(Number(refresh))
        ? [`Màn hình ở ${refresh} Hz, mục tiêu cần ít nhất ${MIN_REFRESH_HZ} Hz.`] : []),
    ].join(' ');
    // Only from the button: the person may have gone on to a box in the meantime.
    const at = document.activeElement;
    if (empty.length > 0 && (at === button || at === document.body)) boxes[empty[0]!].input.focus();
  }

  button.addEventListener('click', () => void fill());

  return {
    fieldset,
    get filling() { return filling; },
    get zoomConfirmed() { return zoom.checked; },
    values: () => Object.fromEntries(DETAIL_KEYS.map((key) => [key, boxes[key].input.value])) as Record<DetailKey, string>,
    remember() {
      const texts = DETAIL_KEYS.map((key) => [key, textOf(key)] as const).filter(([, text]) => text !== '');
      if (texts.length === 0) return;
      const save = ({ details }: Pick<ComputerReading, 'details'>) => saved.save(Object.fromEntries(
        texts.map(([key, text]): [DetailKey, SavedDetail] => {
          const said = details[key]?.said;
          return [key, said === undefined ? { text } : { text, said }];
        })));
      void options.readComputer().then(save, () => save({ details: {} }));
    },
    dispose() { disposed = true; },
  };
}
