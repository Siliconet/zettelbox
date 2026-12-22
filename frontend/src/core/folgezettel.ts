export function parseZettelId(id: string): Array<number | string> {
  const [catPart = "0", seqPart = ""] = id.split("/");
  const tokens: Array<number | string> = [parseInt(catPart, 10) || 0];
  const matches = seqPart.match(/\d+|[a-z]+/g) || [];
  for (const m of matches) {
    tokens.push(/^\d+$/.test(m) ? parseInt(m, 10) : m);
  }
  return tokens;
}

export function compareZettelId(a: string, b: string): number {
  const ta = parseZettelId(a);
  const tb = parseZettelId(b);
  const len = Math.min(ta.length, tb.length);
  for (let i = 0; i < len; i++) {
    if (ta[i] === tb[i]) continue;
    if (typeof ta[i] === "number" && typeof tb[i] === "number") {
      return (ta[i] as number) - (tb[i] as number);
    }
    if (typeof ta[i] === "string" && typeof tb[i] === "string") {
      const sa = ta[i] as string;
      const sb = tb[i] as string;
      if (sa.length !== sb.length) return sa.length - sb.length;
      return sa.localeCompare(sb);
    }
    return String(ta[i]).localeCompare(String(tb[i]));
  }
  return ta.length - tb.length;
}

export function incrementAlpha(str: string): string {
  const chars = str.split("");
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "a";
  }
  return "a" + chars.join("");
}

export function generateRootId(categoryCode: string, existingIds: Iterable<string>): string {
  const prefix = String(parseInt(categoryCode, 10) || categoryCode);
  const used = new Set(existingIds);
  let maxN = 0;
  for (const id of used) {
    if (id.startsWith(prefix + "/")) {
      const tokens = parseZettelId(id);
      if (typeof tokens[1] === "number" && tokens[1] > maxN) {
        maxN = tokens[1];
      }
    }
  }
  let n = maxN + 1;
  while (used.has(`${prefix}/${n}`)) n++;
  return `${prefix}/${n}`;
}

export function generateBranchId(
  baseId: string,
  existingIds: Iterable<string>
): { zettelId: string; marker: string } {
  const used = new Set(existingIds);
  if (/\d$/.test(baseId)) {
    let suffix = "a";
    while (used.has(baseId + suffix)) suffix = incrementAlpha(suffix);
    return { zettelId: baseId + suffix, marker: suffix };
  }
  let n = 1;
  while (used.has(baseId + n)) n++;
  return { zettelId: baseId + n, marker: String(n) };
}

export function generateSiblingId(baseId: string, existingIds: Iterable<string>): string {
  const used = new Set(existingIds);
  const match = baseId.match(/^(.*?)(\d+|[a-z]+)$/);
  if (!match) return `${baseId}1`;
  const prefix = match[1];
  let tail = match[2];
  while (true) {
    tail = /^\d+$/.test(tail) ? String(parseInt(tail, 10) + 1) : incrementAlpha(tail);
    const candidate = prefix + tail;
    if (!used.has(candidate)) return candidate;
  }
}
