import { createIPX, unstorageToIPXStorage } from 'ipx';
import { defineHandler, getValidatedQuery, getValidatedRouterParams, HTTPError } from 'nitro/h3';
import { useStorage } from 'nitro/storage';
import { z } from 'zod';
import { findPrint, PRINT_WIDTHS } from '../../../shared/utils/prints';

let ipx: ReturnType<typeof createIPX> | undefined;

/**
 * A print of the sign-in page (`shared/utils/prints.ts`), resized: public, since it is shown before signing in, but
 * only the known prints, at the widths of `PRINT_WIDTHS` (or the original's), so the cache stays small. The originals
 * are server assets (`server/assets/prints/`), never served whole.
 */
export default defineHandler(async event => {
  const { file } = await getValidatedRouterParams(event, z.object({ file: z.string() }));
  const print = findPrint(file);
  if (!print) throw new HTTPError({ status: 404 });

  const { w, f } = await getValidatedQuery(
    event,
    z.object({
      w: z.coerce
        .number()
        .int()
        .refine(width => (PRINT_WIDTHS as readonly number[]).includes(width) || width === print.width),
      f: z.enum(['webp', 'avif', 'jpeg']).default('webp'),
    }),
  );
  const width = Math.min(w, print.width);

  const cache = useStorage('cache');
  const key = `prints:${print.file}:${width}.${f}`;
  let data = await cache.getItemRaw<Uint8Array>(key).catch(() => null);
  if (!data) {
    ipx ??= createIPX({ storage: unstorageToIPXStorage(useStorage('assets:server'), 'prints') });
    data = (await ipx(`${print.file}.jpg`, { w: width, f, q: 80 }).process()).data as Uint8Array;
    await cache.setItemRaw(key, data).catch(() => {});
  }

  return new Response(Buffer.from(data), {
    headers: { 'content-type': `image/${f}`, 'cache-control': 'public, max-age=604800' },
  });
});
