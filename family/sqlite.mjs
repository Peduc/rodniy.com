import { DatabaseSync } from 'node:sqlite';
import { lstatSync } from 'node:fs';

const FILE_SCHEMA="CREATE TABLE IF NOT EXISTS family_files (\n  id TEXT PRIMARY KEY CHECK (length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),\n  name TEXT NOT NULL,\n  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','application/pdf')),\n  size INTEGER NOT NULL CHECK (size > 0 AND size <= 10485760),\n  sha256 TEXT NOT NULL CHECK (length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),\n  origin TEXT NOT NULL CHECK (origin IN ('family','research')),\n  created_at TEXT NOT NULL,\n  content BLOB NOT NULL CHECK (typeof(content)='blob' AND length(content)=size)\n);\n";

// D1-compatible subset used by backend.mjs. Each batch is synchronous and
// commits atomically; independent CLI processes share the WAL database.
export class Db {
  constructor(path, { memory = false } = {}) {
    if (!memory && !lstatSync(path).isFile()) throw Error('database_unavailable');
    this.sql = new DatabaseSync(path);
    try {
      this.sql.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      if (!memory) {
        this.sql.prepare('SELECT revision,request_key,write_nonce,body_revision,checksum FROM family_revisions LIMIT 0').all();
        this.sql.prepare('SELECT revision,part_no,payload FROM family_parts LIMIT 0').all();
        this.sql.prepare('SELECT revision,request_key,report FROM family_research LIMIT 0').all();
      }
      // Idempotent additive migration, applied to older databases too.
      this.sql.exec('BEGIN IMMEDIATE;'+FILE_SCHEMA+'CREATE UNIQUE INDEX IF NOT EXISTS family_files_dedup ON family_files(origin,name,mime,size,sha256);COMMIT;');
    } catch { this.sql.close(); throw Error('database_unavailable'); }
  }
  prepare(sql) {
    const parent=this;
    function make(values) {
      return {
        owner:parent,
        bind(...args) { return make(args); },
        first() { return parent.sql.prepare(sql).get(...values) ?? null; },
        all() { return { results: parent.sql.prepare(sql).all(...values) }; },
        run() { const r=parent.sql.prepare(sql).run(...values);return {success:true,meta:{changes:Number(r.changes)}}; }
      };
    }
    return make([]);
  }
  batch(statements) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const result=statements.map(s=>{
        if(s.owner!==this)throw Error('invalid_batch');
        return s.all();
      });
      this.sql.exec('COMMIT');
      return result;
    } catch(e) {
      try {this.sql.exec('ROLLBACK');}catch{}
      throw e;
    }
  }
  close() { this.sql.close(); }
}
