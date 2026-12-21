/**
 * Woodblock prints by Ohara Koson (1877–1945) from the Rijksmuseum, Amsterdam (Public Domain Mark 1.0), kept in
 * `public/prints/` for the sign-in page. Each file is the whole print, paper margins included, 2400 px tall.
 * `iiif` lets the original be fetched again at another size:
 * `https://iiif.micr.io/<iiif>/full/,<height>/0/default.jpg`. Credits: `public/prints/CREDITS.md`.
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
  },
  {
    file: 'great-tits-cherry',
    iiif: 'gaNXs',
    objectNumber: 'RP-P-1999-525',
    title: 'Twee koolmezen op tak met witte kersenbloesem',
    species: 'Great tit',
    width: 1348,
    height: 2400,
  },
  {
    file: 'great-tit-camellia',
    iiif: 'Brjst',
    objectNumber: 'RP-P-1999-416',
    title: 'Koolmees op tak met roze bloemen',
    species: 'Great tit',
    width: 1238,
    height: 2400,
  },
  {
    file: 'long-tailed-tit-storm',
    iiif: 'BJcYa',
    objectNumber: 'RP-P-1999-573',
    title: 'Staartmees in storm',
    species: 'Long-tailed tit',
    width: 1343,
    height: 2400,
  },
  {
    file: 'sparrows-snowy-bush',
    iiif: 'QPbov',
    objectNumber: 'RP-P-2005-463',
    title: 'Mussen op besneeuwde bessenstruik',
    species: 'Eurasian tree sparrow',
    width: 882,
    height: 2400,
  },
  {
    file: 'sparrows-snowy-plum',
    iiif: 'oBjPm',
    objectNumber: 'RP-P-1999-433',
    title: 'Mussen en besneeuwde pruimenboom',
    species: 'Eurasian tree sparrow',
    width: 1509,
    height: 2400,
  },
  {
    file: 'sparrows-wisteria',
    iiif: 'gsraT',
    objectNumber: 'RP-P-1999-436',
    title: 'Ringmussen bij wisteria',
    species: 'Eurasian tree sparrow',
    width: 1521,
    height: 2400,
  },
  {
    file: 'kingfisher-snow',
    iiif: 'KafQl',
    objectNumber: 'RP-P-2000-348',
    title: 'Kingfisher in snow',
    species: 'Common kingfisher',
    width: 2139,
    height: 2400,
  },
  {
    file: 'waxwing-snow',
    iiif: 'FrTJZ',
    objectNumber: 'RP-P-1999-450',
    title: 'Waxwing on snow-covered branch',
    species: 'Bohemian waxwing',
    width: 1340,
    height: 2400,
  },
  {
    file: 'crow-full-moon',
    iiif: 'ezjmJ',
    objectNumber: 'RP-P-1961-155',
    title: 'Kraai bij volle maan',
    species: 'Crow',
    width: 1411,
    height: 2400,
  },
  {
    file: 'pigeons-autumn',
    iiif: 'klGut',
    objectNumber: 'RP-P-1999-486',
    title: 'Twee duiven op herfsttak',
    species: 'Pigeon',
    width: 2115,
    height: 2400,
  },
];

/** Public path of a print's file. */
export const printSrc = (print: Print) => `/prints/${print.file}.jpg`;

/** The print's page in the Rijksmuseum's collection. */
export const printUrl = (print: Print) => `https://www.rijksmuseum.nl/en/collection/${print.objectNumber}`;
