// Minimal NetCDF-3 classic reader. ERDDAP serves the ETOPO subset as CDF-1 with
// three variables (latitude, longitude, z); this reads just enough of the format to
// get those arrays without pulling in a dependency. Data only, never executed.
export type NcVariable = {
  name: string;
  dimIds: number[];
  type: number;
  begin: number;
  vsize: number;
};

export type NcFile = {
  dimensions: { name: string; length: number }[];
  variables: Map<string, NcVariable>;
  data: DataView;
};

const TYPE_SIZE: Record<number, number> = {
  1: 1, // byte
  2: 1, // char
  3: 2, // short
  4: 4, // int
  5: 4, // float
  6: 8, // double
  7: 1, // unsigned byte
  8: 2, // unsigned short
  9: 4, // unsigned int
  10: 8, // int64
  11: 8, // uint64
};

const pad4 = (n: number): number => (n + 3) & ~3;

class Reader {
  readonly view: DataView;
  pos = 0;

  constructor(buffer: Buffer) {
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }

  int32(): number {
    const v = this.view.getInt32(this.pos, false);
    this.pos += 4;
    return v;
  }

  int64(): number {
    const v = this.view.getBigInt64(this.pos, false);
    this.pos += 8;
    return Number(v);
  }

  skip(n: number): void {
    this.pos += pad4(n);
  }

  name(): string {
    const n = this.int32();
    if (n < 0 || n > 1_000_000) throw new Error(`bad NetCDF name length ${n}`);
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.pos, n);
    this.pos += pad4(n);
    return new TextDecoder().decode(bytes);
  }
}

function skipAttrs(r: Reader): void {
  const tag = r.int32();
  const count = r.int32();
  if (tag === 0) return;
  if (tag !== 0x0c) throw new Error(`unexpected NetCDF attribute tag ${tag}`);
  for (let i = 0; i < count; i++) {
    r.name();
    const type = r.int32();
    const nelems = r.int32();
    const size = (TYPE_SIZE[type] ?? 1) * nelems;
    r.skip(size);
  }
}

export function parseNetCDF(buffer: Buffer): NcFile {
  if (buffer.length < 8 || buffer.toString('latin1', 0, 3) !== 'CDF')
    throw new Error('not a classic NetCDF file');
  const version = buffer[3];
  if (version !== 1 && version !== 2) throw new Error(`unsupported NetCDF version ${version}`);
  const r = new Reader(buffer);
  r.pos = 4;
  const numrecs = r.int32(); // 0 or streaming; no record variables in this subset

  const dimTag = r.int32();
  const dimCount = r.int32();
  if (dimTag !== 0 && dimTag !== 0x0a) throw new Error(`unexpected NetCDF dimension tag ${dimTag}`);
  const dimensions: { name: string; length: number }[] = [];
  if (dimTag !== 0) {
    for (let i = 0; i < dimCount; i++) {
      const name = r.name();
      const length = r.int32();
      dimensions.push({ name, length });
    }
  }

  skipAttrs(r);

  const varTag = r.int32();
  const varCount = r.int32();
  if (varTag !== 0 && varTag !== 0x0b) throw new Error(`unexpected NetCDF variable tag ${varTag}`);
  const variables = new Map<string, NcVariable>();
  if (varTag !== 0) {
    for (let i = 0; i < varCount; i++) {
      const name = r.name();
      const ndims = r.int32();
      const dimIds: number[] = [];
      for (let d = 0; d < ndims; d++) dimIds.push(r.int32());
      skipAttrs(r);
      const type = r.int32();
      const vsize = r.int32();
      const begin = version === 1 ? r.int32() : r.int64();
      variables.set(name, { name, dimIds, type, begin, vsize });
    }
  }

  if (numrecs !== 0) throw new Error(`record variables are not supported (numrecs ${numrecs})`);
  return {
    dimensions,
    variables,
    data: new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength),
  };
}

export function readNumeric(file: NcFile, name: string): Float32Array {
  const v = file.variables.get(name);
  if (!v) throw new Error(`NetCDF has no variable ${name}`);
  let total = 1;
  for (const id of v.dimIds) {
    const dim = file.dimensions[id];
    if (!dim) throw new Error(`bad dimension id ${id} on ${name}`);
    total *= dim.length;
  }
  const size = TYPE_SIZE[v.type];
  if (!size) throw new Error(`unsupported NetCDF type ${v.type} on ${name}`);
  if (v.begin + total * size > file.data.byteLength)
    throw new Error(`NetCDF variable ${name} runs past the file`);
  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const at = v.begin + i * size;
    switch (v.type) {
      case 1:
        out[i] = file.data.getInt8(at);
        break;
      case 3:
        out[i] = file.data.getInt16(at, false);
        break;
      case 4:
        out[i] = file.data.getInt32(at, false);
        break;
      case 5:
        out[i] = file.data.getFloat32(at, false);
        break;
      case 6:
        out[i] = file.data.getFloat64(at, false);
        break;
      case 7:
        out[i] = file.data.getUint8(at);
        break;
      case 8:
        out[i] = file.data.getUint16(at, false);
        break;
      case 9:
        out[i] = file.data.getUint32(at, false);
        break;
      case 10:
        out[i] = Number(file.data.getBigInt64(at, false));
        break;
      case 11:
        out[i] = Number(file.data.getBigUint64(at, false));
        break;
      default:
        throw new Error(`unsupported NetCDF type ${v.type} on ${name}`);
    }
  }
  return out;
}
