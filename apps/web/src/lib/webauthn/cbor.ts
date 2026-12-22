/**
 * Minimal CBOR decoder (RFC 8949), just enough for WebAuthn: unsigned and
 * negative ints, byte and text strings, arrays, maps (kept as Map, because
 * COSE keys are integers), and the simple values false/true/null.
 * No floats, tags or indefinite lengths: authenticators don't send them here.
 */
export type CborValue =
  | number
  | bigint
  | string
  | boolean
  | null
  | Uint8Array
  | CborValue[]
  | Map<CborValue, CborValue>;

export class CborError extends Error {}

export function decodeCbor(bytes: Uint8Array): { value: CborValue; length: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  const need = (n: number) => {
    if (pos + n > bytes.length) throw new CborError("Unexpected end of CBOR data");
  };

  const readUint = (size: 1 | 2 | 4 | 8): number => {
    need(size);
    const at = pos;
    pos += size;
    if (size === 1) return view.getUint8(at);
    if (size === 2) return view.getUint16(at);
    if (size === 4) return view.getUint32(at);
    const big = view.getBigUint64(at);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborError("CBOR length too large");
    return Number(big);
  };

  const readLength = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return readUint(1);
    if (info === 25) return readUint(2);
    if (info === 26) return readUint(4);
    if (info === 27) return readUint(8);
    throw new CborError(`Unsupported CBOR length encoding (${info})`);
  };

  const item = (depth: number): CborValue => {
    if (depth > 32) throw new CborError("CBOR nested too deeply");
    need(1);
    const initial = view.getUint8(pos++);
    const major = initial >> 5;
    const info = initial & 31;
    switch (major) {
      case 0:
        return readLength(info);
      case 1:
        return -1 - readLength(info);
      case 2: {
        const n = readLength(info);
        need(n);
        pos += n;
        return bytes.slice(pos - n, pos);
      }
      case 3: {
        const n = readLength(info);
        need(n);
        pos += n;
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(pos - n, pos));
      }
      case 4: {
        const n = readLength(info);
        return Array.from({ length: n }, () => item(depth + 1));
      }
      case 5: {
        const n = readLength(info);
        const map = new Map<CborValue, CborValue>();
        for (let i = 0; i < n; i++) map.set(item(depth + 1), item(depth + 1));
        return map;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new CborError(`Unsupported CBOR simple value (${info})`);
      default:
        throw new CborError(`Unsupported CBOR major type (${major})`);
    }
  };

  const value = item(0);
  return { value, length: pos };
}
