/**
 * Brayden's handwriting for the hero labels ("ME" above his head, "CATTAMA" above the cat's),
 * traced from a drawing as strokes in writing order. Coordinates are in each word's own box
 * (source pixels, origin at the top left); `height` is the letter height. The A's in
 * CATTAMA are tidied for reading in dots: the apex is centred over the legs (the drawing's
 * upright left leg read as a K) and the crossbar spans both legs (the drawing's short tick
 * read as a 4).
 */
export interface Word {
  width: number;
  height: number;
  strokes: [number, number][][];
  /** Which letter each stroke belongs to (0, 1, 2…), so letters can be spaced apart. */
  letters: number[];
}

export const ME: Word = {
  width: 310,
  height: 233,
  letters: [0, 1, 1, 1, 1], // M, E (stem, top, middle, bottom)
  strokes: [
    [[0, 227], [0, 0], [59, 107], [110, 7], [160, 233]],
    [[212, 195], [212, 43]],
    [[214, 39], [252, 27], [310, 23]],
    [[220, 123], [282, 120]],
    [[214, 195], [252, 187], [310, 177]],
  ],
};

export const CATTAMA: Word = {
  width: 660,
  height: 147,
  letters: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6], // C, A, T, T, A, M, A (A and T are two strokes)
  // Respaced from the drawing: the C sits a little closer to the A, the two T's closer together.
  // The C's top is rounded off (in the drawing it turns a sharp corner into a flat top).
  strokes: [
    [[62, 36], [53, 25], [39, 19], [25, 21], [13, 30], [5, 47], [1, 70], [0, 92], [6, 117], [22, 136], [43, 144], [69, 147]],
    [[95, 143], [126, 13], [157, 130]],
    [[108, 93], [146, 93]],
    [[177, 5], [262, 5]],
    [[222, 7], [222, 110]],
    [[270, 5], [365, 5]],
    [[313, 7], [313, 93]],
    [[392, 115], [426, 3], [460, 128]],
    [[405, 75], [445, 75]],
    [[493, 117], [493, 5], [521, 70], [547, 25], [570, 115]],
    [[597, 117], [628, 0], [660, 125]],
    [[608, 78], [647, 78]],
  ],
};

