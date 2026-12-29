type Colour = readonly [red: number, green: number, blue: number];

/** Printers' cyan, magenta and yellow, in the order they are laid down. */
const INKS: readonly Colour[] = [
  [0, 159, 227],
  [229, 0, 126],
  [255, 237, 0],
];
/** How much of the darkness the coloured inks carry before black goes on top. */
const SHADOW = 0.55;

/**
 * Redraws an image as it looks on paper after each ink: cyan alone, then with
 * magenta, then with yellow. Takes and returns RGBA pixels.
 */
export function printInks(pixels: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer>[] {
  const prints = INKS.map(() => new Uint8ClampedArray(pixels.length));
  for (let i = 0; i < pixels.length; i += 4) {
    const brightest = Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) || 1;
    const shadow = (1 - brightest / 255) * SHADOW;
    let red = 255;
    let green = 255;
    let blue = 255;
    for (let n = 0; n < INKS.length; n++) {
      const ink = INKS[n]!;
      const amount = Math.min(1, 1 - pixels[i + n]! / brightest + shadow);
      red *= 1 - amount * (1 - ink[0] / 255);
      green *= 1 - amount * (1 - ink[1] / 255);
      blue *= 1 - amount * (1 - ink[2] / 255);
      const print = prints[n]!;
      print[i] = red;
      print[i + 1] = green;
      print[i + 2] = blue;
      print[i + 3] = 255;
    }
  }
  return prints;
}
