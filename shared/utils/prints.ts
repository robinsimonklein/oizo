/**
 * Woodblock prints by Ohara Koson (1877–1945) from the Rijksmuseum, Amsterdam (Public Domain Mark 1.0), shown by the
 * sign-in page. The originals are kept in `server/assets/prints/`, whole, paper margins included, 2400 px tall, and
 * served resized by `/api/prints/<file>`. `iiif` lets an original be fetched again at another size:
 * `https://iiif.micr.io/<iiif>/full/,<height>/0/default.jpg`. Credits: `server/assets/prints/CREDITS.md`; the title
 * in the interface's language is `prints.titles.<file>`.
 */
export interface Print {
  /** File name in `public/prints/`, without the extension. */
  file: string;
  /** Image id on the Rijksmuseum's IIIF server (`iiif.micr.io`). */
  iiif: string;
  objectNumber: string;
  /** Title as the Rijksmuseum gives it. */
  title: string;
  /** English name of the bird shown. */
  species: string;
  width: number;
  height: number;
  /** `object-position` on a phone, where the print is cropped to a band: its bird above the tagline. `50% 40%` when absent. */
  focus?: string;
  /** `object-position` on a computer, in a panel of the same width for all prints. Centered when absent. */
  desktopFocus?: string;
}

export const PRINTS: Print[] = [
  {
    file: 'great-tit-paulownia',
    iiif: 'plVkd',
    objectNumber: 'RP-P-1999-375',
    title: 'Koolmees op paulownia tak',
    species: 'Great tit',
    width: 1710,
    height: 2400,
    focus: '50% 80%',
    desktopFocus: '50% 50%',
  },
  {
    file: 'great-tits-cherry',
    iiif: 'gaNXs',
    objectNumber: 'RP-P-1999-525',
    title: 'Twee koolmezen op tak met witte kersenbloesem',
    species: 'Great tit',
    width: 1348,
    height: 2400,
    focus: '50% 17%',
    desktopFocus: '50% 0%',
  },
  {
    file: 'great-tit-camellia',
    iiif: 'Brjst',
    objectNumber: 'RP-P-1999-416',
    title: 'Koolmees op tak met roze bloemen',
    species: 'Great tit',
    width: 1238,
    height: 2400,
    focus: '50% 30%',
    desktopFocus: '50% 28%',
  },
  {
    file: 'long-tailed-tit-storm',
    iiif: 'BJcYa',
    objectNumber: 'RP-P-1999-573',
    title: 'Staartmees in storm',
    species: 'Long-tailed tit',
    width: 1343,
    height: 2400,
    focus: '50% 41%',
    desktopFocus: '50% 57%',
  },
  {
    file: 'sparrows-snowy-bush',
    iiif: 'QPbov',
    objectNumber: 'RP-P-2005-463',
    title: 'Mussen op besneeuwde bessenstruik',
    species: 'Eurasian tree sparrow',
    width: 882,
    height: 2400,
    focus: '50% 27%',
    desktopFocus: '50% 25%',
  },
  {
    file: 'sparrows-snowy-plum',
    iiif: 'oBjPm',
    objectNumber: 'RP-P-1999-433',
    title: 'Mussen en besneeuwde pruimenboom',
    species: 'Eurasian tree sparrow',
    width: 1509,
    height: 2400,
    focus: '50% 24%',
    desktopFocus: '50% 0%',
  },
  {
    file: 'sparrows-wisteria',
    iiif: 'gsraT',
    objectNumber: 'RP-P-1999-436',
    title: 'Ringmussen bij wisteria',
    species: 'Eurasian tree sparrow',
    width: 1521,
    height: 2400,
    focus: '50% 59%',
    desktopFocus: '50% 100%',
  },
  {
    file: 'kingfisher-snow',
    iiif: 'KafQl',
    objectNumber: 'RP-P-2000-348',
    title: 'Kingfisher in snow',
    species: 'Common kingfisher',
    width: 2139,
    height: 2400,
    focus: '50% 68%',
    desktopFocus: '50% 50%',
  },
  {
    file: 'waxwing-snow',
    iiif: 'FrTJZ',
    objectNumber: 'RP-P-1999-450',
    title: 'Waxwing on snow-covered branch',
    species: 'Bohemian waxwing',
    width: 1340,
    height: 2400,
    focus: '50% 49%',
    desktopFocus: '50% 79%',
  },
  {
    file: 'crow-full-moon',
    iiif: 'ezjmJ',
    objectNumber: 'RP-P-1961-155',
    title: 'Kraai bij volle maan',
    species: 'Crow',
    width: 1411,
    height: 2400,
    focus: '50% 41%',
    desktopFocus: '50% 64%',
  },
  {
    file: 'pigeons-autumn',
    iiif: 'klGut',
    objectNumber: 'RP-P-1999-486',
    title: 'Twee duiven op herfsttak',
    species: 'Pigeon',
    width: 2115,
    height: 2400,
    focus: '50% 55%',
    desktopFocus: '55% 50%',
  },
];

/** Widths `/api/prints/<file>` serves: up to 1920 px, for the desktop panel at 2× (at most 720 px wide, but cropped). */
export const PRINT_WIDTHS = [480, 960, 1440, 1920] as const;

/** The print named `file`, if there is one. */
export const findPrint = (file: string) => PRINTS.find(print => print.file === file);

/** The URL of a print `width` px wide (one of `PRINT_WIDTHS`, or the original's), in `format`. */
export const printSrc = (print: Print, width: number, format: 'webp' | 'jpeg' = 'webp') =>
  `/api/prints/${print.file}?w=${width}&f=${format}`;

/** A `srcset` of the print in `format`, none of its widths beyond the original's. */
export const printSrcset = (print: Print, format: 'webp' | 'jpeg' = 'webp') =>
  [...new Set(PRINT_WIDTHS.map(width => Math.min(width, print.width)))]
    .map(width => `${printSrc(print, width, format)} ${width}w`)
    .join(', ');

/** The print's page in the Rijksmuseum's collection. */
export const printUrl = (print: Print) => `https://www.rijksmuseum.nl/en/collection/${print.objectNumber}`;
