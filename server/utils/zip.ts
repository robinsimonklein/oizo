import { crc32 } from 'node:zlib';

// A ZIP archive of files kept as they are (no compression: JPEG photos would not shrink), written as its files come,
// so a large export is never whole in memory. Format: PKWARE's APPNOTE, without ZIP64, so an archive stays under 4 GiB
// and 65,535 files.

export type ZipEntry = { name: string; data: Uint8Array; modifiedAt?: Date };

/** A date as MS-DOS stores it, in local time to the second pair: its time and its date. */
const dosTime = (date: Date) => [
  (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  (Math.max(date.getFullYear() - 1980, 0) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
];

/** Bit 11: names are in UTF-8. */
const UTF8 = 0x0800;
const MAX = 0xffff_ffff;

/** The archive of the given files, in their order, chunk by chunk. */
export async function* zipChunks(entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>) {
  const central: Buffer[] = [];
  let offset = 0;
  let count = 0;

  for await (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const [time, date] = dosTime(entry.modifiedAt ?? new Date());
    const crc = crc32(entry.data);
    const size = entry.data.byteLength;
    if (++count > 0xffff || offset + size + 30 + name.length >= MAX) throw new Error('Archive too large');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // Version needed: 2.0.
    local.writeUInt16LE(UTF8, 6);
    local.writeUInt16LE(0, 8); // Stored.
    local.writeUInt16LE(time!, 10);
    local.writeUInt16LE(date!, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    yield Buffer.concat([local, name]);
    yield entry.data;

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4); // Made by: 2.0.
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(UTF8, 8);
    header.writeUInt16LE(time!, 12);
    header.writeUInt16LE(date!, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(size, 20);
    header.writeUInt32LE(size, 24);
    header.writeUInt16LE(name.length, 28);
    // Extra field, comment, disk, internal and external attributes: none.
    header.writeUInt32LE(offset, 42);
    central.push(header, name);

    offset += local.length + name.length + size;
  }

  const directory = Buffer.concat(central);
  if (offset + directory.length >= MAX) throw new Error('Archive too large');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  yield Buffer.concat([directory, end]);
}

/** The archive as a stream, to answer a request with. */
export const zipStream = (entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>) => {
  const chunks = zipChunks(entries);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
};
