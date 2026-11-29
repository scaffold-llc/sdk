/** The Node file calls the folder upload and the CLI make, typed here as the library builds without Node's types, so nothing else in it can lean on Node. */
export interface NodeFs {
  readdir(path: string, options: { withFileTypes: true }): Promise<{ name: string; isDirectory(): boolean; isFile(): boolean }[]>;
  readFile(path: string): Promise<Uint8Array>;
  stat(path: string): Promise<{ mode: number }>;
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
}

interface NodeZlib {
  deflateRawSync(data: Uint8Array): Uint8Array;
}

/** Loads a Node module by a name bundlers cannot see, so a build for a browser or an edge runtime leaves it alone. */
export const node = <Module>(name: string) => import(name) as Promise<Module>;

export interface ZippedFolder {
  archive: Uint8Array<ArrayBuffer>;
  /** The path of each file in the zip, from the folder's root. */
  files: string[];
  /** The `.env` files left out, whose values belong in `env.set`. */
  leftOut: string[];
}

/** A local `.env` file by every framework's convention: never committed, as it holds secrets. */
const LOCAL_ENV = /^\.env(\.local|\..+\.local)?$/;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * The folder `dir` as one zip with its files at the root, as `source.upload` takes it. Leaves out `node_modules`, a `target` folder beside a `Cargo.toml`, folders whose name starts with a dot, like `.git`, and local `.env` files. The same folder always gives the same bytes, so uploading it again stores nothing new. Needs Node, Bun or Deno.
 */
export async function zipFolder(dir: string): Promise<ZippedFolder> {
  const { readdir, readFile, stat } = await node<NodeFs>("node:fs/promises");
  const { deflateRawSync } = await node<NodeZlib>("node:zlib");
  const files: string[] = [];
  const leftOut: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(`${dir}/${folder}`, { withFileTypes: true });
    // Cargo builds into target beside Cargo.toml; a target folder elsewhere may be the app's own.
    const cargo = entries.some((entry) => entry.isFile() && entry.name === "Cargo.toml");
    for (const entry of entries) {
      const path = folder + entry.name;
      if (!entry.isFile() && (entry.name === "node_modules" || entry.name.startsWith(".") || (cargo && entry.name === "target"))) continue;
      if (entry.isDirectory()) await walk(`${path}/`);
      else if (!entry.isFile()) throw new TypeError(`${path} is a link or another kind of special file, which source.upload({ dir }) does not follow: copy the file in, or zip the folder yourself and pass it as archive`);
      else if (LOCAL_ENV.test(entry.name)) leftOut.push(path);
      else files.push(path);
    }
  };
  await walk("");
  if (files.length === 0) throw new TypeError(`${dir} holds no files to upload`);
  if (files.length > 0xffff) throw new TypeError(`${dir} holds ${files.length} files, more than one zip takes: leave out dependencies and build output`);
  files.sort();

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const path of files) {
    const name = encoder.encode(path);
    const content = await readFile(`${dir}/${path}`);
    const deflated = deflateRawSync(content);
    const [method, data] = deflated.length < content.length ? [8, deflated] : [0, content];
    const executable = ((await stat(`${dir}/${path}`)).mode & 0o111) !== 0;
    // Flag 0x0800 says the name is UTF-8. The date is fixed, 1 January 1980, so the bytes depend on the files alone.
    const shared = [20, 0x0800, method, 0, 0x21] as const;
    const sizes = [crc32(content), data.length, content.length] as const;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    shared.forEach((value, index) => local.setUint16(4 + index * 2, value, true));
    sizes.forEach((value, index) => local.setUint32(14 + index * 4, value, true));
    local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    // Made on Unix, so the top half of the external attributes is the file's mode.
    central.setUint16(4, (3 << 8) | 20, true);
    shared.forEach((value, index) => central.setUint16(6 + index * 2, value, true));
    sizes.forEach((value, index) => central.setUint32(16 + index * 4, value, true));
    central.setUint16(28, name.length, true);
    central.setUint32(38, ((0o100000 | (executable ? 0o755 : 0o644)) << 16) >>> 0, true);
    central.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    directory.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0);
  if (offset + directorySize > 0xffffffff) throw new TypeError(`${dir} is over 4 GB zipped, more than one zip takes: leave out dependencies and build output`);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);

  const archive = new Uint8Array(offset + directorySize + 22);
  let at = 0;
  for (const part of [...parts, ...directory, new Uint8Array(end.buffer)]) {
    archive.set(part, at);
    at += part.length;
  }
  return { archive, files, leftOut };
}
