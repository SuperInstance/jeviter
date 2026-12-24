// src/follow.js — newline tail shared by the CLI and the MCP server.
// Only whole lines are yielded: a line still being written is held back
// until its newline arrives, so a half-written row is never read as news.
import { openSync, readSync, closeSync, statSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

export async function* followFile(path, { ms = 250, patient = false } = {}) {
  let pos = 0;
  let held = '';
  const dec = new StringDecoder('utf8');    // keeps split multi-byte chars
  for (;;) {
    let chunk = '';
    try {
      const size = statSync(path).size;
      if (size > pos) {
        const fd = openSync(path, 'r');
        try {
          const buf = Buffer.alloc(size - pos);
          const n = readSync(fd, buf, 0, buf.length, pos);
          pos += n;
          chunk = dec.write(buf.subarray(0, n));
        } finally { closeSync(fd); }
      }
    } catch (err) {
      if (!patient) throw err;              // patient: file may rotate
    }
    const lines = (held + chunk).split('\n');
    held = lines.pop();
    for (const line of lines) if (line.trim()) yield line;
    await new Promise((r) => setTimeout(r, ms));
  }
}
