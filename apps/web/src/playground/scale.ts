export interface Size {
  width: number;
  height: number;
}

export interface StampLayout {
  /** The result, drawn so that its area matches its file size. */
  stamp: Size;
  /** The space to keep free: the larger of the two files. */
  box: Size;
  /** The original's outline, when both had to be drawn smaller together. */
  outline: Size | null;
}

/** How wide a picture is next to another one, when area stands for file size. */
export function scaleFor(bytes: number, otherBytes: number): number {
  return Math.sqrt(bytes / otherBytes);
}

/**
 * Sizes the stamp. It shares the big picture's scale if that fits the space.
 * Otherwise the original becomes an outline, and both shrink by the same amount.
 */
export function layoutStamp(
  picture: Size,
  limit: Size,
  originalBytes: number,
  resultBytes: number,
): StampLayout {
  const scale = scaleFor(resultBytes, originalBytes);
  const aspect = picture.width / picture.height;
  const sized = (width: number): Size => ({ width, height: width / aspect });

  const sameScale = sized(picture.width * scale);
  if (sameScale.width <= limit.width && sameScale.height <= limit.height) {
    return { stamp: sameScale, box: sameScale, outline: null };
  }
  const box = sized(Math.min(limit.width, limit.height * aspect));
  return scale <= 1
    ? { stamp: sized(box.width * scale), box, outline: box }
    : { stamp: box, box, outline: sized(box.width / scale) };
}
