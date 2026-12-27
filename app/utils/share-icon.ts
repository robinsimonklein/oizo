/**
 * The symbol people know for sharing on their device: the box with an arrow pointing up on Apple's, the three linked
 * dots elsewhere. Read from the browser: only for pages rendered there, not for the shared links (`/s`).
 */
export const shareIcon = (userAgent = navigator.userAgent) =>
  /iPhone|iPad|iPod|Macintosh/.test(userAgent) ? 'i-ph-export' : 'i-ph-share-network';
