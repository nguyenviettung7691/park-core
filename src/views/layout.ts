/** A picture on the canvas in CSS pixels from the top left, without its border and name bar. */
export interface PictureRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The two pictures drawn over the main view, for those that are switched on. */
export interface PictureLayout {
  readonly overhead: PictureRect | null;
  readonly reversing: PictureRect | null;
}

export const PICTURE_BORDER_PX = 2;
export const PICTURE_NAME_PX = 28;
/** Width of the reversing camera's picture over its height; the 360° picture is square. */
export const REVERSING_ASPECT = 4 / 3;
/** The picture on the camera screen in the car (#201). The camera pictures it is made of are no sharper. */
export const CAMERA_SCREEN_PX = { width: 512, height: 512 / REVERSING_ASPECT } as const;

const EDGE_PX = 16;
const LARGEST_PX = 300;
/** On windows squarer than 5:4 the pictures stop shrinking, and reach over the gear letter. */
const SMALLEST_PX = 160;
/** Between the two pictures, both borders included. */
const BETWEEN_PX = 14;
/**
 * From the driver's seat the dashboard's gear letter ends this far right of the window's middle, in window heights
 * (sedan; the CUV's ends sooner). The pictures stay this clear of it. They show only from outside since the car has
 * a screen for them (#201), and keep the sizes that learners know.
 */
const GEAR_LETTER_END = 0.2132;
const GEAR_LETTER_GAP_PX = 10;

export function getPictureLayout(
  widthCss: number, heightCss: number, on: { readonly overhead: boolean; readonly reversing: boolean },
): PictureLayout {
  if (!Number.isFinite(widthCss) || !Number.isFinite(heightCss) || widthCss < 0 || heightCss < 0) {
    throw new RangeError('Invalid view dimensions');
  }
  const edge = EDGE_PX + PICTURE_BORDER_PX;
  let room = widthCss - 2 * edge;
  if (on.overhead && on.reversing) {
    const letterEnd = widthCss / 2 + GEAR_LETTER_END * heightCss;
    const besideLetter = widthCss - edge - PICTURE_BORDER_PX - GEAR_LETTER_GAP_PX - letterEnd;
    const smallest = SMALLEST_PX * (1 + REVERSING_ASPECT) + BETWEEN_PX;
    room = Math.min(room, Math.max(smallest, besideLetter)) - BETWEEN_PX;
  }
  const shares = Number(on.overhead) + (on.reversing ? REVERSING_ASPECT : 0);
  const height = Math.floor(Math.min(LARGEST_PX, room / shares, heightCss - 2 * edge - PICTURE_NAME_PX));
  if (shares === 0 || height < 1) return { overhead: null, reversing: null };
  const y = heightCss - edge - height;
  const right = widthCss - edge;
  const width = Math.floor(height * REVERSING_ASPECT);
  return {
    overhead: on.overhead ? { x: right - height, y, width: height, height } : null,
    reversing: on.reversing
      ? { x: right - width - (on.overhead ? height + BETWEEN_PX : 0), y, width, height } : null,
  };
}
