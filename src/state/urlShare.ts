/**
 * Compact URL hash encoder/decoder for county-level footprint maps.
 * Format: #v1=<base64url(flagByte + payload)>
 *   flagByte = 0x01 -> deflate-raw compressed payload
 *   flagByte = 0x00 -> raw payload
 * Payload:
 *   [0]    version = 0x01
 *   [1..2] regionCount (uint16 LE)
 *   [3..]  packed 3-bit values (values 0..7)
 */

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function packValues(values: Uint8Array): Uint8Array {
  const count = values.length;
  const packedLen = Math.ceil((count * 3) / 8);
  const out = new Uint8Array(3 + packedLen);
  out[0] = 0x01;
  out[1] = count & 0xff;
  out[2] = (count >> 8) & 0xff;

  let bitPos = 0;
  for (let i = 0; i < count; i++) {
    const val = values[i] & 0x07;
    const byteIdx = 3 + (bitPos >> 3);
    const bitOff = bitPos & 7;
    out[byteIdx] |= val << bitOff;
    if (bitOff > 5) {
      out[byteIdx + 1] |= val >> (8 - bitOff);
    }
    bitPos += 3;
  }
  return out;
}

function unpackValues(payload: Uint8Array, expectedCount: number): Uint8Array | null {
  if (payload.length < 3 || payload[0] !== 0x01) return null;
  const count = payload[1] | (payload[2] << 8);
  if (count <= 0 || count > 20000) return null;
  const neededBytes = 3 + Math.ceil((count * 3) / 8);
  if (payload.length < neededBytes) return null;

  const out = new Uint8Array(expectedCount);
  const limit = Math.min(count, expectedCount);
  let bitPos = 0;
  for (let i = 0; i < limit; i++) {
    const byteIdx = 3 + (bitPos >> 3);
    const bitOff = bitPos & 7;
    let val = payload[byteIdx] >> bitOff;
    if (bitOff > 5) {
      val |= payload[byteIdx + 1] << (8 - bitOff);
    }
    out[i] = Math.min(5, val & 0x07);
    bitPos += 3;
  }
  return out;
}

async function compressRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    void writer.write(new Uint8Array(input));
    void writer.close();
    const buffer = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

async function decompressRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    void writer.write(new Uint8Array(input));
    void writer.close();
    const buffer = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

export async function encodeValuesToHash(values: Uint8Array): Promise<string> {
  const payload = packValues(values);
  const compressed = await compressRaw(payload);
  let framed: Uint8Array;
  if (compressed && compressed.length < payload.length) {
    framed = new Uint8Array(1 + compressed.length);
    framed[0] = 0x01;
    framed.set(compressed, 1);
  } else {
    framed = new Uint8Array(1 + payload.length);
    framed[0] = 0x00;
    framed.set(payload, 1);
  }
  return `#v1=${toBase64Url(framed)}`;
}

export async function decodeValuesFromHash(
  hash: string,
  expectedCount: number,
): Promise<Uint8Array | null> {
  if (!hash.startsWith('#v1=')) return null;
  const token = hash.slice(4).trim();
  if (!token) return null;
  try {
    const framed = fromBase64Url(token);
    if (framed.length < 2) return null;
    const flag = framed[0];
    const body = framed.subarray(1);
    let payload: Uint8Array | null = null;
    if (flag === 0x01) {
      payload = await decompressRaw(body);
    } else if (flag === 0x00) {
      payload = body;
    }
    if (!payload) return null;
    return unpackValues(payload, expectedCount);
  } catch {
    return null;
  }
}
