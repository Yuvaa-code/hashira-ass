// solve.js
// Usage: node solve.js <input.json>

const fs = require("fs");

// ---------- Utils: BigInt GCD & Rational ----------
function absBig(n) { return n < 0n ? -n : n; }

function gcdBig(a, b) {
  a = absBig(a);
  b = absBig(b);
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

class Rational {
  constructor(num, den = 1n) {
    if (den === 0n) throw new Error("Zero denominator");
    // normalize sign on denominator
    if (den < 0n) { num = -num; den = -den; }
    const g = gcdBig(absBig(num), den);
    this.num = num / g;
    this.den = den / g;
  }
  static fromBigInt(n) { return new Rational(n, 1n); }
  add(other) { return new Rational(this.num * other.den + other.num * this.den, this.den * other.den); }
  sub(other) { return new Rational(this.num * other.den - other.num * this.den, this.den * other.den); }
  mul(other) { return new Rational(this.num * other.num, this.den * other.den); }
  div(other) {
    if (other.num === 0n) throw new Error("Divide by zero");
    return new Rational(this.num * other.den, this.den * other.num);
  }
  isInteger() { return this.den === 1n; }
  toBigInt() {
    if (!this.isInteger()) throw new Error("Rational is not an integer");
    return this.num;
  }
  toString() {
    return this.isInteger() ? this.num.toString() : `${this.num.toString()}/${this.den.toString()}`;
  }
}

// ---------- Parse y from arbitrary base (2..16) into BigInt ----------
function parseBaseBigInt(valueStr, baseStr) {
  const base = BigInt(baseStr);
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz";
  const b = Number(base);
  if (b < 2 || b > 36) throw new Error("Base out of supported range (2..36) for parser");
  let v = 0n;
  for (const ch of valueStr.toLowerCase()) {
    const idx = digits.indexOf(ch);
    if (idx < 0 || idx >= b) throw new Error(`Invalid digit '${ch}' for base ${base}`);
    v = v * base + BigInt(idx);
  }
  return v;
}

// ---------- Lagrange interpolation at x = 0 ----------
// Given k points [(x1,y1),...,(xk,yk)] return f(0) as Rational
function lagrangeAtZero(points) {
  // s = sum_i y_i * Prod_{j != i} (-x_j)/(x_i - x_j)
  let sum = new Rational(0n, 1n);
  for (let i = 0; i < points.length; i++) {
    const xi = BigInt(points[i].x);
    const yi = new Rational(points[i].y, 1n);
    let term = new Rational(1n, 1n);
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const xj = BigInt(points[j].x);
      const num = new Rational(-xj, 1n);
      const den = new Rational(xi - xj, 1n);
      term = term.mul(num.div(den));
    }
    sum = sum.add(yi.mul(term));
  }
  return sum;
}

// ---------- Generate all k-combinations of an array ----------
function kCombinations(arr, k) {
  const res = [];
  const idx = Array.from({ length: k }, (_, i) => i);
  const n = arr.length;
  function pushCurrent() {
    res.push(idx.map(i => arr[i]));
  }
  if (k === 0) return [[]];
  if (k > n) return [];
  pushCurrent();
  while (true) {
    let i;
    for (i = k - 1; i >= 0; i--) {
      if (idx[i] !== i + n - k) {
        break;
      }
    }
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < k; j++) {
      idx[j] = idx[j - 1] + 1;
    }
    pushCurrent();
  }
  return res;
}

// ---------- Main ----------
function main() {
  const filename = process.argv[2];
  if (!filename) {
    console.error("❌ Please provide input JSON file, e.g. `node solve.js case1.json`");
    process.exit(1);
  }
  const input = JSON.parse(fs.readFileSync(filename, "utf-8"));

  const n = input.keys.n;
  const k = input.keys.k;

  // Collect shares: x from keys "1","2",...; y from {base, value}
  const shares = [];
  for (const key of Object.keys(input)) {
    if (key === "keys") continue;
    const x = key; // keep as string for reporting; also store numeric
    const { base, value } = input[key];
    const yBig = parseBaseBigInt(value, base);
    shares.push({ x, xNum: BigInt(x), y: yBig });
  }

  if (shares.length !== n) {
    console.warn(`⚠️ Provided shares (${shares.length}) != n (${n}). Proceeding with provided shares.`);
  }

  // Sort by x increasing (not required, but nice)
  shares.sort((a, b) => (a.xNum < b.xNum ? -1 : a.xNum > b.xNum ? 1 : 0));

  // Try all k-subsets, compute f(0), tally exact matches
  const subsets = kCombinations(shares, k);
  const tally = new Map();      // key: f(0) string (rational string), val: count
  const tallyInt = new Map();   // key: integer string, val: count (only integer results)
  const subsetBySecret = new Map(); // key: integer secret string -> array of subsets yielding it

  for (const sub of subsets) {
    const f0 = lagrangeAtZero(
      sub.map(({ x, y }) => ({ x: BigInt(x), y: y }))
    );
    const keyR = f0.toString();
    tally.set(keyR, (tally.get(keyR) || 0) + 1);
    if (f0.isInteger()) {
      const kInt = f0.toBigInt().toString();
      tallyInt.set(kInt, (tallyInt.get(kInt) || 0) + 1);
      if (!subsetBySecret.has(kInt)) subsetBySecret.set(kInt, []);
      subsetBySecret.get(kInt).push(sub);
    }
  }

  // Pick the consensus secret:
  // 1) prefer integer results,
  // 2) among them, pick the one with highest count (mode).
  if (tallyInt.size === 0) {
    console.error("❌ No integer secret found from any k-subset. Shares may be inconsistent beyond repair.");
    process.exit(1);
  }
  const consensus = Array.from(tallyInt.entries()).sort((a, b) => b[1] - a[1])[0][0]; // secret as string
  const winningSubsets = subsetBySecret.get(consensus); // all k-subsets yielding the consensus

  // Mark corrupt: a share is corrupt if it never appears in any winning k-subset
  const goodX = new Set();
  for (const sub of winningSubsets) {
    for (const s of sub) goodX.add(s.x);
  }
  const corrupt = shares.filter(s => !goodX.has(s.x)).map(s => s.x);

  // Output
  const output = {
    secret: consensus,             // base-10 string
    corruptShares: corrupt.sort((a, b) => BigInt(a) - BigInt(b)),
    k,
    nProvided: shares.length,
    winningSubsetCount: winningSubsets.length
  };

  console.log(JSON.stringify(output, null, 2));
}

main();
