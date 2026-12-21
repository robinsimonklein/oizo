/**
 * Woodblock prints by Ohara Koson (1877–1945) from the Rijksmuseum, Amsterdam (Public Domain Mark 1.0), shown by the
 * sign-in page. The originals are kept in `app/assets/prints/`; the build makes their WebP sizes (`printImage`), and
 * only those are served. `iiif` lets an original be fetched again at another size:
 * `https://iiif.micr.io/<iiif>/full/,<height>/0/default.jpg`. Credits: `app/assets/prints/CREDITS.md`; the title in
 * the interface's language is `prints.titles.<file>`.
 */
export interface Print {
  /** File name in `app/assets/prints/`, without the extension. */
  file: string;
  /** Image id on the Rijksmuseum's IIIF server (`iiif.micr.io`). */
  iiif: string;
  objectNumber: string;
  /** Title as the Rijksmuseum gives it. */
  title: string;
  /** English name of the bird shown. */
  species: string;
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
    focus: '50% 80%',
    desktopFocus: '50% 50%',
  },
  {
    file: 'great-tits-cherry',
    iiif: 'gaNXs',
    objectNumber: 'RP-P-1999-525',
    title: 'Twee koolmezen op tak met witte kersenbloesem',
    species: 'Great tit',
    focus: '50% 17%',
    desktopFocus: '50% 0%',
  },
  {
    file: 'great-tit-camellia',
    iiif: 'Brjst',
    objectNumber: 'RP-P-1999-416',
    title: 'Koolmees op tak met roze bloemen',
    species: 'Great tit',
    focus: '50% 30%',
    desktopFocus: '50% 28%',
  },
  {
    file: 'long-tailed-tit-storm',
    iiif: 'BJcYa',
    objectNumber: 'RP-P-1999-573',
    title: 'Staartmees in storm',
    species: 'Long-tailed tit',
    focus: '50% 41%',
    desktopFocus: '50% 57%',
  },
  {
    file: 'sparrows-snowy-bush',
    iiif: 'QPbov',
    objectNumber: 'RP-P-2005-463',
    title: 'Mussen op besneeuwde bessenstruik',
    species: 'Eurasian tree sparrow',
    focus: '50% 27%',
    desktopFocus: '50% 25%',
  },
  {
    file: 'sparrows-snowy-plum',
    iiif: 'oBjPm',
    objectNumber: 'RP-P-1999-433',
    title: 'Mussen en besneeuwde pruimenboom',
    species: 'Eurasian tree sparrow',
    focus: '50% 24%',
    desktopFocus: '50% 0%',
  },
  {
    file: 'sparrows-wisteria',
    iiif: 'gsraT',
    objectNumber: 'RP-P-1999-436',
    title: 'Ringmussen bij wisteria',
    species: 'Eurasian tree sparrow',
    focus: '50% 59%',
    desktopFocus: '50% 100%',
  },
  {
    file: 'kingfisher-snow',
    iiif: 'KafQl',
    objectNumber: 'RP-P-2000-348',
    title: 'Kingfisher in snow',
    species: 'Common kingfisher',
    focus: '50% 68%',
    desktopFocus: '50% 50%',
  },
  {
    file: 'waxwing-snow',
    iiif: 'FrTJZ',
    objectNumber: 'RP-P-1999-450',
    title: 'Waxwing on snow-covered branch',
    species: 'Bohemian waxwing',
    focus: '50% 49%',
    desktopFocus: '50% 79%',
  },
  {
    file: 'crow-full-moon',
    iiif: 'ezjmJ',
    objectNumber: 'RP-P-1961-155',
    title: 'Kraai bij volle maan',
    species: 'Crow',
    focus: '50% 41%',
    desktopFocus: '50% 64%',
  },
  {
    file: 'pigeons-autumn',
    iiif: 'klGut',
    objectNumber: 'RP-P-1999-486',
    title: 'Twee duiven op herfsttak',
    species: 'Pigeon',
    focus: '50% 55%',
    desktopFocus: '55% 50%',
  },
];

/** A print's image, made at build time by `vite-imagetools`: WebP at four widths (none beyond the original's). */
export interface PrintImage {
  /** The widest. */
  src: string;
  srcset: string;
  /** Of the widest, for the aspect ratio before it loads. */
  w: number;
  h: number;
}

const IMAGES = import.meta.glob<PrintImage>('~/assets/prints/*.jpg', {
  eager: true,
  import: 'default',
  query: { w: '480;960;1440;1920', format: 'webp', as: 'img' },
});

/** The generated image of a print. */
export const printImage = (print: Print): PrintImage => {
  const image = Object.entries(IMAGES).find(([path]) => path.endsWith(`/${print.file}.jpg`))?.[1];
  if (!image) throw new Error(`No image for the print ${print.file}`);
  return image;
};

/** The print's page in the Rijksmuseum's collection. */
export const printUrl = (print: Print) => `https://www.rijksmuseum.nl/en/collection/${print.objectNumber}`;
