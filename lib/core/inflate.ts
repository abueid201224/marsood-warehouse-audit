/** فك ضغط DEFLATE (RFC 1951) وإطار zlib (RFC 1950) بلا اعتماديات؛ يلزم لقراءة نصوص PDF على Hermes. */
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface Huffman { counts: number[]; symbols: number[] }

function build(lengths: number[]): Huffman {
  const counts = new Array<number>(16).fill(0);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offs = new Array<number>(16).fill(0);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  const symbols = new Array<number>(lengths.length).fill(0);
  lengths.forEach((l, sym) => { if (l) symbols[offs[l]++] = sym; });
  return { counts, symbols };
}

let FIXED: { lit: Huffman; dist: Huffman } | null = null;
function fixed() {
  if (!FIXED) {
    const l = new Array<number>(288).fill(8);
    for (let i = 144; i < 256; i++) l[i] = 9;
    for (let i = 256; i < 280; i++) l[i] = 7;
    FIXED = { lit: build(l), dist: build(new Array<number>(30).fill(5)) };
  }
  return FIXED;
}

export function inflateRaw(input: Uint8Array, maxBytes = 64 * 1024 * 1024): Uint8Array {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(Math.max(1024, input.length * 4));
  let outLen = 0;
  const bits = (n: number): number => {
    while (bitCnt < n) {
      if (pos >= input.length) throw new Error("بيانات مضغوطة ناقصة.");
      bitBuf |= input[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const decode = (h: Huffman): number => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error("ترميز هوفمان غير صالح.");
  };
  const put = (b: number) => {
    if (outLen === out.length) {
      if (out.length >= maxBytes) throw new Error("الحجم بعد فك الضغط كبير جداً.");
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    out[outLen++] = b;
  };
  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      if (pos + 4 > input.length) throw new Error("كتلة ناقصة.");
      const len = input[pos] | (input[pos + 1] << 8);
      pos += 4;
      for (let i = 0; i < len; i++) { if (pos >= input.length) throw new Error("كتلة ناقصة."); put(input[pos++]); }
    } else if (type === 1 || type === 2) {
      let lit: Huffman, dist: Huffman;
      if (type === 1) ({ lit, dist } = fixed());
      else {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const cl = new Array<number>(19).fill(0);
        for (let i = 0; i < ncode; i++) cl[CL_ORDER[i]] = bits(3);
        const clh = build(cl);
        const lengths: number[] = [];
        while (lengths.length < nlen + ndist) {
          const sym = decode(clh);
          if (sym < 16) lengths.push(sym);
          else {
            let rep: number, val = 0;
            if (sym === 16) { if (!lengths.length) throw new Error("تكرار غير صالح."); val = lengths[lengths.length - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            for (let i = 0; i < rep; i++) lengths.push(val);
          }
        }
        lit = build(lengths.slice(0, nlen));
        dist = build(lengths.slice(nlen, nlen + ndist));
      }
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) put(sym);
        else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= 29) throw new Error("رمز طول غير صالح.");
          const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
          const ds = decode(dist);
          if (ds >= 30) throw new Error("رمز مسافة غير صالح.");
          const d = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
          if (d > outLen) throw new Error("مسافة تتجاوز المخرجات.");
          for (let i = 0; i < len; i++) put(out[outLen - d]);
        }
      }
    } else throw new Error("نوع كتلة غير صالح.");
  }
  return out.slice(0, outLen);
}

/** يفك بيانات zlib (رأس 2 بايت + deflate + Adler). */
export function inflateZlib(input: Uint8Array): Uint8Array {
  if (input.length < 2 || (input[0] & 0x0f) !== 8) throw new Error("ليست بيانات zlib.");
  return inflateRaw(input.subarray(2));
}
