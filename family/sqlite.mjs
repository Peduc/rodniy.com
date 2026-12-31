import { DatabaseSync } from 'node:sqlite';
import { lstatSync } from 'node:fs';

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
