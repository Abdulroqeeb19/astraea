import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dataDir = () => process.env.DATA_DIR || 'data';
const filePath = () => path.join(dataDir(), 'subscribers.json');

const EMPTY = { subscribers: [] };

export function readDb() {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8'));
    return { ...EMPTY, ...parsed, subscribers: Array.isArray(parsed.subscribers) ? parsed.subscribers : [] };
  } catch {
    return { subscribers: [] };
  }
}

export function writeDb(db) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const target = filePath();
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, target); // atomic swap, no half-written subscriber file
}

/** Read-modify-write with a mutator. Returns the new db. */
export function update(mutator) {
  const db = readDb();
  const out = mutator(db) || db;
  writeDb(out);
  return out;
}

export const newToken = () => crypto.randomBytes(24).toString('hex');
