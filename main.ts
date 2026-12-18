// Bulk IBAN validation, one candidate per input line.
//
// For each line: spaces are removed and letters uppercased. The answer is
// the first two normalised characters (or XX when they are not both ASCII
// capital letters), a space, then VALID or INVALID. A candidate is valid
// exactly when its normalised length is 15..34, it matches
// [A-Z][A-Z][0-9][0-9][A-Z0-9]* and the IBAN mod-97 check passes.
//
// I/O: if /input holds .in files, each /input/<id>.in is answered into
// /output/<id>.out; otherwise stdin is read and answers go to stdout.
//
// The scan works on raw bytes: no per-line regex, no per-line strings, and
// mod-97 is accumulated incrementally (no big integers). Only the first 34
// normalised bytes of a line are ever stored, in a reused buffer.

const fs = require('node:fs');

// Reused store for the normalised bytes of the current line (max valid 34).
const store = new Uint8Array(34);

function processBuffer(buf) {
  // Answers are at most 11 bytes per line ("XX INVALID\n"); start with a
  // buffer sized to the input and grow only if many lines are very short.
  let out = Buffer.allocUnsafe(Math.max(1024, buf.length));
  let pos = 0;

  let count = 0; // normalised bytes seen on this line (capped at 35)
  let invalid = false; // pattern or length already known bad
  let dead = false; // answer fully determined: skip to the next LF
  let first = 0; // first normalised byte, 0 if none yet
  let second = 0; // second normalised byte, 0 if none yet

  function finishLine() {
    let valid = false;
    if (!invalid && count >= 15 && count <= 34) {
      // Mod-97 over the rearranged candidate: bytes 4..end, then 0..3.
      // Digits append one decimal digit, letters append two (A=10..Z=35).
      let rem = 0;
      for (let k = 0; k < count; k++) {
        const idx = k + 4 < count ? k + 4 : k + 4 - count;
        const c = store[idx];
        if (c <= 57) {
          // '0'..'9' (pattern already checked, so anything else is A-Z)
          rem = (rem * 10 + (c - 48)) % 97;
        } else {
          // Appending a letter's two-digit value v is rem*100 + v, and
          // 100 = 3 (mod 97), so rem*3 + v (at most 96*3 + 35 = 323)
          // needs only conditional subtractions, no modulo.
          rem = rem * 3 + (c - 55);
          if (rem >= 97) {
            rem -= 97;
            if (rem >= 97) {
              rem -= 97;
              if (rem >= 97) rem -= 97;
            }
          }
        }
      }
      valid = rem === 1;
    }

    if (pos + 11 > out.length) {
      const bigger = Buffer.allocUnsafe(out.length * 2);
      out.copy(bigger, 0, 0, pos);
      out = bigger;
    }
    // Prefix: first two normalised bytes if both are capital letters.
    if (first >= 65 && first <= 90 && second >= 65 && second <= 90) {
      out[pos++] = first;
      out[pos++] = second;
    } else {
      out[pos++] = 88; // 'X'
      out[pos++] = 88; // 'X'
    }
    out[pos++] = 32; // ' '
    if (valid) {
      out[pos++] = 86; // V
      out[pos++] = 65; // A
      out[pos++] = 76; // L
      out[pos++] = 73; // I
      out[pos++] = 68; // D
    } else {
      out[pos++] = 73; // I
      out[pos++] = 78; // N
      out[pos++] = 86; // V
      out[pos++] = 65; // A
      out[pos++] = 76; // L
      out[pos++] = 73; // I
      out[pos++] = 68; // D
    }
    out[pos++] = 10; // '\n'
  }

  const len = buf.length;
  for (let i = 0; i < len; i++) {
    const b = buf[i];
    if (b === 10) {
      // '\n' ends the line (every line, including empty ones, is answered)
      finishLine();
      count = 0;
      invalid = false;
      dead = false;
      first = 0;
      second = 0;
      continue;
    }
    if (dead) continue; // answer already fixed; only LF matters now
    if (b === 32) continue; // spaces are removed
    const c = b >= 97 && b <= 122 ? b - 32 : b; // uppercase a-z
    if (count >= 34) {
      // A 35th normalised character already makes the length invalid;
      // nothing later on the line can change the answer.
      count = 35;
      invalid = true;
      dead = true;
      continue;
    }
    store[count] = c;
    if (count === 0) first = c;
    else if (count === 1) second = c;
    if (count < 2) {
      if (c < 65 || c > 90) invalid = true;
    } else if (count < 4) {
      if (c < 48 || c > 57) invalid = true;
    } else if (!((c >= 65 && c <= 90) || (c >= 48 && c <= 57))) {
      invalid = true;
    }
    count++;
    // Once invalid with the prefix settled (two normalised bytes seen, or
    // a non-letter first byte forcing XX), the rest of the line is moot.
    if (invalid && (count >= 2 || first < 65 || first > 90)) dead = true;
  }
  // Lines end with LF per the contract, but answer a final unterminated
  // line too rather than dropping it. Empty input produces no lines.
  if (buf.length > 0 && buf[buf.length - 1] !== 10) finishLine();

  return out.subarray(0, pos);
}

let inputFiles = [];
try {
  inputFiles = fs.readdirSync('/input').filter((name) => name.endsWith('.in'));
} catch (err) {
  // No /input directory: fall through to stdin. Any other error (e.g.
  // permissions) is real and should surface rather than answer nothing.
  if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err;
  inputFiles = [];
}

if (inputFiles.length > 0) {
  fs.mkdirSync('/output', { recursive: true });
  for (const name of inputFiles) {
    const answers = processBuffer(fs.readFileSync('/input/' + name));
    fs.writeFileSync('/output/' + name.slice(0, -3) + '.out', answers);
  }
} else {
  process.stdout.write(processBuffer(fs.readFileSync(0)));
}
