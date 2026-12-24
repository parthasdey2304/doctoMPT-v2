/**
 * Facial landmarks for the Dr. DoctoMPT portraits, in image pixels (origin top-left).
 *
 * Every contour is traced on both the closed-mouth and the speaking photo. The two photos of a pair
 * are pixel-aligned everywhere except around the mouth, so moving between matching contours gives
 * real lip and jaw motion.
 */

export type Point = readonly [x: number, y: number];

export interface MouthContours {
  leftCorner: Point;
  rightCorner: Point;
  /** Contours run left to right and exclude the corners */
  upperOuter: Point[];
  upperInner: Point[];
  lowerInner: Point[];
  lowerOuter: Point[];
  /** Lower edge of the upper teeth (only meaningful on the speaking photo) */
  teeth: Point[];
  /** Fold between lower lip and chin; spans the full width of the rig */
  chinFold: Point[];
  /** Jawline; spans the full width of the rig */
  jaw: Point[];
}

export interface EyeContours {
  /** Left to right including both corners */
  upperLash: Point[];
  lowerLash: Point[];
  /** Height of the lid skin above the lash line available for stretching */
  lidHeight: number;
  lashThickness: number;
}

export interface FaceRig {
  imageSize: [number, number];
  closedUrl: string;
  openUrl: string;
  /** Point between the eyes; motion is expressed relative to it */
  face: [number, number];
  /** Face size relative to the desktop portrait */
  unit: number;
  /** Where the face prefers to sit vertically in the viewport (0 top, 1 bottom) */
  faceAnchorY: number;
  thumbnailZoom: number;
  /** Static outer edge of the deforming area */
  rigLeft: number;
  rigRight: number;
  /** Static line under the nose */
  noseY: number;
  /** Static line across the neck, as an offset below the jaw */
  neckDrop: number;
  mouthBounds: [number, number, number, number];
  closed: MouthContours;
  open: MouthContours;
  eyes: EyeContours[];
}

const desktopClosed: MouthContours = {
  leftCorner: [631, 330],
  rightCorner: [725, 322.5],
  upperOuter: [
    [640, 329.2], [648, 326.6], [656, 325], [664, 324.4], [674, 325.4], [682, 324], [690, 323],
    [700, 322.4], [710, 322.6], [718, 322.4],
  ],
  upperInner: [
    [640, 331.4], [650, 332], [660, 332], [670, 332], [680, 331.4], [690, 330], [700, 328.5],
    [710, 326.8], [718, 324],
  ],
  lowerInner: [
    [640, 331.4], [650, 332], [660, 332], [670, 332], [680, 331.4], [690, 330], [700, 328.5],
    [710, 326.8], [718, 324],
  ],
  lowerOuter: [
    [640, 334], [648, 339], [656, 343], [665, 345.5], [675, 346], [685, 345.5], [695, 343.5],
    [705, 339], [715, 332],
  ],
  teeth: [],
  chinFold: [
    [584, 334], [606, 346], [631, 354], [655, 354], [680, 354], [705, 353], [725, 350],
    [750, 340], [772, 325],
  ],
  jaw: [
    [584, 340], [606, 361], [615, 374], [625, 382], [635, 392], [645, 399], [655, 403.5],
    [665, 406], [680, 407], [700, 404.5], [710, 400], [720, 394], [730, 387], [740, 381],
    [752, 366], [772, 335],
  ],
};

const desktopOpen: MouthContours = {
  leftCorner: [633, 334.5],
  rightCorner: [721, 327.5],
  upperOuter: [
    [640, 331.5], [648, 328], [656, 326], [664, 325.4], [672, 326.4], [680, 325.5], [688, 324.5],
    [696, 325], [704, 326.3], [712, 327.2],
  ],
  upperInner: [
    [640, 334.4], [650, 333], [660, 331], [670, 330.5], [680, 330.2], [690, 329.7], [700, 329.3],
    [710, 328.8], [716, 328],
  ],
  lowerInner: [
    [640, 339], [648, 343.5], [656, 346.5], [664, 348.5], [672, 349], [680, 348.4], [688, 346.6],
    [696, 343.7], [704, 340.5], [712, 335],
  ],
  lowerOuter: [
    [640, 345], [648, 352], [656, 357], [664, 360], [672, 361], [680, 361], [688, 359.5],
    [696, 356], [704, 351], [712, 342.5],
  ],
  teeth: [
    [640, 335], [648, 338.2], [656, 339], [664, 339.8], [672, 340], [680, 339], [688, 337.8],
    [696, 335.4], [704, 333.6], [712, 330.5],
  ],
  chinFold: [
    [584, 334], [606, 347], [631, 364], [655, 368], [680, 368.5], [705, 366.5], [725, 359],
    [750, 341], [772, 325],
  ],
  jaw: [
    [584, 340], [606, 362], [615, 376], [625, 385], [635, 397], [645, 406], [655, 411], [665, 413.5],
    [680, 415], [700, 413], [710, 409], [720, 401], [730, 392], [740, 384], [752, 367], [772, 335],
  ],
};

const desktopEyes: EyeContours[] = [
  {
    upperLash: [[600, 240], [608, 236], [615, 232], [622, 230], [630, 231], [638, 234], [646, 238.5]],
    lowerLash: [[600, 240.5], [608, 242.5], [615, 243.5], [622, 243.8], [630, 243], [638, 241.5], [646, 239]],
    lidHeight: 11,
    lashThickness: 3,
  },
  {
    upperLash: [[693, 234.5], [700, 229], [708, 224], [716, 222], [724, 223], [732, 226], [742, 231]],
    lowerLash: [[693, 235], [700, 234], [708, 233.6], [716, 234], [724, 233.2], [732, 232.2], [742, 231.5]],
    lidHeight: 10,
    lashThickness: 3,
  },
];

// The vertical portrait shows the same face at a different scale
const toPhone = ([x, y]: Point): Point => [0.622 * x - 40.5, 0.684 * y + 483];

const phoneClosed: MouthContours = {
  leftCorner: [351.5, 708.3],
  rightCorner: [411.5, 703.5],
  upperOuter: [
    [360, 707.8], [365, 705.5], [372, 704.3], [378, 705.3], [385, 704], [392, 703.2], [400, 703.3],
    [406, 703.5],
  ],
  upperInner: [
    [360, 709.4], [365, 709.8], [370, 709.8], [375, 710], [380, 709.8], [385, 709], [390, 708.3],
    [395, 707.4], [400, 706.5], [405, 705.3],
  ],
  lowerInner: [
    [360, 709.4], [365, 709.8], [370, 709.8], [375, 710], [380, 709.8], [385, 709], [390, 708.3],
    [395, 707.4], [400, 706.5], [405, 705.3],
  ],
  lowerOuter: [
    [360, 711], [365, 714.5], [370, 717], [375, 718.5], [380, 719], [385, 719], [390, 718],
    [395, 716.5], [400, 714], [405, 710],
  ],
  teeth: [],
  chinFold: desktopClosed.chinFold.map(toPhone),
  jaw: desktopClosed.jaw.map(toPhone),
};

const phoneOpen: MouthContours = {
  leftCorner: [353.5, 712],
  rightCorner: [410, 708],
  upperOuter: [
    [360, 710], [365, 707.5], [370, 705.8], [375, 705.7], [380, 706], [385, 705], [390, 704.3],
    [395, 705], [400, 706.3], [405, 707.3],
  ],
  upperInner: [
    [360, 711.6], [365, 711], [370, 710], [375, 709.8], [380, 709.8], [385, 709.5], [390, 709],
    [395, 708.8], [400, 708.7], [405, 708.4],
  ],
  lowerInner: [
    [360, 715], [365, 718], [370, 720.5], [375, 721.8], [380, 722], [385, 721.8], [390, 720.8],
    [395, 718.5], [400, 716], [405, 711.5],
  ],
  lowerOuter: [
    [360, 717.5], [365, 723], [370, 727.5], [375, 730], [380, 731], [385, 730.8], [390, 729.5],
    [395, 726.5], [400, 721.5], [405, 715],
  ],
  teeth: [
    [360, 712.6], [365, 714.4], [370, 714.6], [375, 715.2], [380, 714.8], [385, 714.6], [390, 713.6],
    [395, 712.7], [400, 712], [405, 709.8],
  ],
  chinFold: desktopOpen.chinFold.map(toPhone),
  jaw: desktopOpen.jaw.map(toPhone),
};

export const FACE_RIGS: Record<'desktop' | 'phone', FaceRig> = {
  desktop: {
    imageSize: [1344, 756],
    closedUrl: '/dr-doctompt-live.jpg',
    openUrl: '/dr-doctompt-speaking.jpg',
    face: [678, 228],
    unit: 1,
    faceAnchorY: 0.31,
    thumbnailZoom: 1.8,
    rigLeft: 584,
    rigRight: 772,
    noseY: 306,
    neckDrop: 34,
    mouthBounds: [622, 312, 732, 380],
    closed: desktopClosed,
    open: desktopOpen,
    eyes: desktopEyes,
  },
  phone: {
    imageSize: [756, 1344],
    closedUrl: '/dr-doctompt-phone.jpg',
    openUrl: '/dr-doctompt-phone-speaking.jpg',
    face: [381, 639],
    unit: 0.64,
    faceAnchorY: 0.42,
    thumbnailZoom: 2.6,
    rigLeft: toPhone([584, 0])[0],
    rigRight: toPhone([772, 0])[0],
    noseY: 692,
    neckDrop: 23,
    mouthBounds: [345, 697, 417, 742],
    closed: phoneClosed,
    open: phoneOpen,
    eyes: desktopEyes.map((eye) => ({
      upperLash: eye.upperLash.map(toPhone),
      lowerLash: eye.lowerLash.map(toPhone),
      lidHeight: eye.lidHeight * 0.66,
      lashThickness: eye.lashThickness * 0.66,
    })),
  },
};
