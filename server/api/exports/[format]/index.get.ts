import { defineHandler } from 'nitro/h3';
import { exportRequest } from '../../../utils/export-route';
import { inaturalistArchiveName, inaturalistFiles } from '../../../utils/observation-export';
import { zipStream } from '../../../utils/zip';

/**
 * An export to download, as a ZIP archive written as it goes. iNaturalist's holds a photo per observation, tagged with
 * its time, place and species for the uploader, and the CSV of its importer.
 */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { query } = await exportRequest(event);

  return new Response(zipStream(inaturalistFiles(query, translatorFor(event))), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${inaturalistArchiveName(query)}.zip"`,
      'cache-control': 'no-store',
    },
  });
});
