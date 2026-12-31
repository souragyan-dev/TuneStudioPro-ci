// Minimal Microsoft Compound File Binary (OLE2 / MS-CFB) writer and reader —
// the container format behind AAF and OMF files. Streams smaller than the
// 4096-byte mini-stream cutoff are zero-padded into normal FAT sectors, which
// keeps the writer small while staying readable by standard CFB readers.

const SECTOR = 512;
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function padToSector(bytes) {
  if (bytes.length % SECTOR === 0) return bytes;
  const out = new Uint8Array(Math.ceil(bytes.length / SECTOR) * SECTOR);
  out.set(bytes, 0);
  return out;
}

function encodeDirEntry(name, type, startSector, size, rightSibling = NOSTREAM, child = NOSTREAM) {
  const entry = new Uint8Array(128);
  const view = new DataView(entry.buffer);
  for (let i = 0; i < name.length && i < 31; i++) {
    view.setUint16(i * 2, name.charCodeAt(i), true);
  }
  view.setUint16(64, Math.min(64, (name.length + 1) * 2), true);
  entry[66] = type;            // 1 storage, 2 stream, 5 root
  entry[67] = 1;               // black
  view.setUint32(68, NOSTREAM, true); // left sibling
  view.setUint32(72, rightSibling, true);
  view.setUint32(76, child, true);
  view.setUint32(116, startSector, true);
  // v3 uses the low 32 bits of the size
  view.setUint32(120, size >>> 0, true);
  view.setUint32(124, 0, true);
  return entry;
}

/**
 * Writes a compound file from a list of streams: [{ name, data: Uint8Array }].
 * Stream names are at most 31 characters and unique.
 */
export function writeCfb(streams) {
  const prepared = streams.map((stream) => {
    let data = stream.data instanceof Uint8Array ? stream.data : new Uint8Array(stream.data);
    if (data.length < 4096) {
      const padded = new Uint8Array(4096);
      padded.set(data, 0);
      data = padded;
    }
    return { name: String(stream.name).slice(0, 31), data: padToSector(data), size: data.length };
  });

  // sector layout: [stream data sectors...] [directory sectors] [FAT sectors]
  let dataSectorCount = 0;
  for (const s of prepared) dataSectorCount += s.data.length / SECTOR;
  const dirEntries = 1 + prepared.length;              // root + streams
  const dirSectorCount = Math.ceil((dirEntries * 128) / SECTOR);
  // FAT sectors needed to describe data + dir + FAT sectors themselves
  let fatSectorCount = 1;
  while (true) {
    const total = dataSectorCount + dirSectorCount + fatSectorCount;
    const needed = Math.ceil((total * 4) / SECTOR);
    if (needed <= fatSectorCount) break;
    fatSectorCount = needed;
  }
  // With >109 FAT sectors a DIFAT chain would be needed; our files stay far below.
  if (fatSectorCount > 109) throw new Error('Compound file too large for the simple DIFAT');

  const totalSectors = dataSectorCount + dirSectorCount + fatSectorCount;
  const fat = new Uint32Array(Math.ceil((totalSectors * 4) / SECTOR) * (SECTOR / 4)).fill(FREESECT);

  let sector = 0;
  const starts = [];
  for (const s of prepared) {
    starts.push(sector);
    const count = s.data.length / SECTOR;
    for (let i = 0; i < count; i++) {
      fat[sector + i] = i === count - 1 ? ENDOFCHAIN : sector + i + 1;
    }
    sector += count;
  }
  const dirStart = sector;
  for (let i = 0; i < dirSectorCount; i++) fat[dirStart + i] = i === dirSectorCount - 1 ? ENDOFCHAIN : dirStart + i + 1;
  sector += dirSectorCount;
  const fatStart = sector;
  for (let i = 0; i < fatSectorCount; i++) fat[fatStart + i] = FATSECT;

  // header
  const header = new Uint8Array(SECTOR);
  const hv = new DataView(header.buffer);
  header.set(SIGNATURE, 0);
  hv.setUint16(24, 0x003e, true);      // minor version
  hv.setUint16(26, 0x0003, true);      // major version 3
  hv.setUint16(28, 0xfffe, true);      // little endian
  hv.setUint16(30, 9, true);           // sector shift (512)
  hv.setUint16(32, 6, true);           // mini sector shift (64)
  hv.setUint32(40, 0, true);           // number of directory sectors (v3 = 0)
  hv.setUint32(44, fatSectorCount, true);
  hv.setUint32(48, dirStart, true);
  hv.setUint32(52, 0, true);           // transaction signature
  hv.setUint32(56, 4096, true);        // mini stream cutoff
  hv.setUint32(60, ENDOFCHAIN, true);  // first mini FAT sector
  hv.setUint32(64, 0, true);           // mini FAT count
  hv.setUint32(68, ENDOFCHAIN, true);  // first DIFAT sector
  hv.setUint32(72, 0, true);           // DIFAT sector count
  for (let i = 0; i < 109; i++) hv.setUint32(76 + i * 4, i < fatSectorCount ? fatStart + i : FREESECT, true);

  // directory
  const dirBytes = new Uint8Array(dirSectorCount * SECTOR);
  dirBytes.set(encodeDirEntry('Root Entry', 5, ENDOFCHAIN, 0, NOSTREAM, prepared.length ? 1 : NOSTREAM), 0);
  prepared.forEach((s, index) => {
    const right = index + 1 < prepared.length ? index + 2 : NOSTREAM;
    dirBytes.set(encodeDirEntry(s.name, 2, starts[index], s.size, right), (index + 1) * 128);
  });

  // assemble
  const out = new Uint8Array(SECTOR + totalSectors * SECTOR);
  out.set(header, 0);
  let pos = SECTOR;
  for (const s of prepared) { out.set(s.data, pos); pos += s.data.length; }
  out.set(dirBytes, pos); pos += dirBytes.length;
  const fatBytes = new Uint8Array(fat.buffer, 0, fatSectorCount * SECTOR);
  out.set(fatBytes, pos);
  return out;
}

/**
 * Reads a compound file written by writeCfb (and most other CFB writers):
 * returns { [streamName]: Uint8Array } with trailing zero padding trimmed.
 */
export function readCfb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== SIGNATURE[i]) throw new Error('Not a compound (CFB) file');
  }
  const sectorSize = 1 << view.getUint16(30, true);
  const firstDir = view.getUint32(48, true);
  const firstDifat = view.getUint32(68, true);
  const numDifat = view.getUint32(72, true);

  // FAT sector list from the header DIFAT and any DIFAT sectors
  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const value = view.getUint32(76 + i * 4, true);
    if (value !== FREESECT && value !== ENDOFCHAIN) fatSectors.push(value);
  }
  let difat = firstDifat;
  for (let i = 0; i < numDifat && difat !== ENDOFCHAIN && difat !== FREESECT; i++) {
    const base = (difat + 1) * sectorSize;
    for (let j = 0; j < sectorSize / 4 - 1; j++) {
      const value = view.getUint32(base + j * 4, true);
      if (value !== FREESECT && value !== ENDOFCHAIN) fatSectors.push(value);
    }
    difat = view.getUint32(base + (sectorSize / 4 - 1) * 4, true);
  }

  // build FAT map
  const fat = new Map();
  for (let i = 0; i < fatSectors.length; i++) {
    const base = (fatSectors[i] + 1) * sectorSize;
    for (let j = 0; j < sectorSize / 4; j++) {
      const index = i * (sectorSize / 4) + j;
      fat.set(index, view.getUint32(base + j * 4, true));
    }
  }
  const readChain = (start, size) => {
    const chunks = [];
    let sector = start;
    let remaining = size;
    while (sector !== ENDOFCHAIN && sector !== FREESECT && remaining > 0) {
      const base = (sector + 1) * sectorSize;
      const len = Math.min(sectorSize, remaining);
      chunks.push(bytes.subarray(base, base + len));
      remaining -= len;
      sector = fat.get(sector);
      if (sector === undefined) break;
    }
    const out = new Uint8Array(size);
    let pos = 0;
    for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.length; }
    return out;
  };

  // directory sectors chain
  const dirData = [];
  let sector = firstDir;
  while (sector !== ENDOFCHAIN && sector !== FREESECT) {
    const base = (sector + 1) * sectorSize;
    dirData.push(bytes.subarray(base, base + sectorSize));
    sector = fat.get(sector);
    if (sector === undefined) break;
  }
  const dirBytes = new Uint8Array(dirData.length * sectorSize);
  dirData.forEach((chunk, i) => dirBytes.set(chunk, i * sectorSize));
  const dirView = new DataView(dirBytes.buffer);

  const streams = {};
  const entryCount = Math.floor(dirBytes.length / 128);
  for (let i = 0; i < entryCount; i++) {
    const offset = i * 128;
    const type = dirBytes[offset + 66];
    if (type !== 2) continue;
    let nameLen = dirView.getUint16(offset + 64, true);
    if (nameLen < 2) continue;
    nameLen = Math.min(64, nameLen);
    let name = '';
    for (let c = 0; c < nameLen / 2 - 1; c++) name += String.fromCharCode(dirView.getUint16(offset + c * 2, true));
    const startSector = dirView.getUint32(offset + 116, true);
    const size = dirView.getUint32(offset + 120, true);
    const data = readChain(startSector, size);
    // trim the zero padding the writer added to small streams
    let end = data.length;
    while (end > 0 && data[end - 1] === 0) end -= 1;
    streams[name] = data.subarray(0, end);
  }
  return streams;
}
