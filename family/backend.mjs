/* Self-hosted family API; HTTP session gate is in server.mjs. */
const FORM_VERSION = '1.1.0';
const SCHEMA_VERSION = 1;
const MAX_DOCUMENT_SIZE = 8 * 1024 * 1024;
const MAX_BODY = MAX_DOCUMENT_SIZE + 4096;
const MAX_REV = Number.MAX_SAFE_INTEGER - 1;
const utf8 = new TextEncoder();
const safeHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()'
};
const apiHeaders = {...safeHeaders, 'Content-Type':'application/json; charset=utf-8',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox"};
const reply = (obj,status=200) => new Response(JSON.stringify(obj),{status,headers:apiHeaders});
const failure = (error,status=422) => reply({error},status);
const isRevision = (n, min=1) => Number.isSafeInteger(n) && n>=min && n<=MAX_REV;
const revisionParam = s => /^(0|[1-9][0-9]{0,15})$/.test(s) && isRevision(Number(s),0) ? Number(s) : -1;

// A v1 snapshot is all-or-nothing. Reject unknown fields instead of letting
// normalization erase them. New formats need their own writer + reader.
const exact = (o,keys) => o!==null && typeof o==='object' && !Array.isArray(o)
  && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const textField = (s,n=10000) => typeof s==='string' && s.length<=n;
const dateStamp = s => textField(s,40) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s) && Number.isFinite(Date.parse(s));
const enumOf = values => {const allowed = new Set(values.split(' '));return v=>allowed.has(v);};
const certainty = enumOf('unknown sure approx guess');
const evidence = enumOf('unknown firsthand retold document mixed guess');
const eventType = enumOf('marriage migration work service death burial residence other');
const precision = enumOf('unknown exact approx range');
const living = enumOf('unknown living deceased');
const kinship = enumOf('unknown biological legal step household other');
const anchorRelation = enumOf('mother father mothers_mother mothers_father fathers_mother fathers_father sister brother partner child other unknown');
const relation = enumOf('mother father sister brother partner child grandmother grandfather other unknown');
const keyOK = (s,prefix) => textField(s,80) && s.startsWith(prefix) && /^[a-z0-9-]+$/.test(s);
function validDocument(d) {
  if (!exact(d,['schema','version','interview_id','created_at','updated_at','respondent','narrative','materials','people'])
    || d.schema!=='family-root-interview' || d.version!==SCHEMA_VERSION
    || !keyOK(d.interview_id,'i-') || !dateStamp(d.created_at) || !dateStamp(d.updated_at)
    || !exact(d.respondent,['role','label','living_status']) || d.respondent.role!=='mother_of_author'
    || d.respondent.living_status!=='living' || d.respondent.label!=='Мама автора дерева'
    || !exact(d.narrative,['text','source_note']) || !textField(d.narrative.text)
    || !textField(d.narrative.source_note,3000) || !textField(d.materials)
    || !Array.isArray(d.people) || d.people.length>300) return false;
  const ids = new Set();
  function unique(value,prefix) {
    if (!keyOK(value,prefix) || ids.has(value)) return false;
    ids.add(value); return true;
  }
  function eventOK(e,birth=false) {
    return exact(e,['id','type','date_text','date_precision','place_as_recalled','details','source','source_note','confidence'])
      && unique(e.id,'e-') && (birth ? e.type==='birth' : eventType(e.type))
      && textField(e.date_text,300) && precision(e.date_precision) && textField(e.place_as_recalled,600)
      && textField(e.details,birth?3000:4000) && evidence(e.source) && textField(e.source_note,3000) && certainty(e.confidence);
  }
  for (const p of d.people) {
    if (!exact(p,['id','life_status','names_as_recalled','other_names_as_recalled','relationships','birth','events','story','source','source_note','confidence'])
      || !unique(p.id,'p-') || !living(p.life_status) || !textField(p.names_as_recalled,600)
      || !textField(p.other_names_as_recalled,1000) || !textField(p.story)
      || !evidence(p.source) || !textField(p.source_note,4000) || !certainty(p.confidence)
      || !eventOK(p.birth,true) || !Array.isArray(p.events) || p.events.length>100 || !p.events.every(e=>eventOK(e))
      || !Array.isArray(p.relationships) || p.relationships.length>100) return false;
    const b=p.birth;
    if (p.life_status!=='deceased' && (p.events.length || p.other_names_as_recalled || p.source==='document'
      || b.date_text || b.date_precision!=='unknown' || b.place_as_recalled || b.details || b.source_note
      || b.confidence!=='unknown' || b.source!=='unknown')) return false;
  }
  const author=d.people.find(p=>p.id==='p-author');
  if (author && author.life_status!=='living') return false;
  for (const p of d.people) for (const r of p.relationships) {
    if (!exact(r,['id','relative_to','code','wording','kind','confidence','source_note']) || !unique(r.id,'r-')
      || !textField(r.wording,300) || !kinship(r.kind) || !certainty(r.confidence) || !textField(r.source_note,3000)) return false;
    if (r.relative_to==='mother-of-author' ? !anchorRelation(r.code) :
        !keyOK(r.relative_to,'p-') || r.relative_to===p.id || !ids.has(r.relative_to) || !relation(r.code)) return false;
  }
  return true;
}

// Split on code-point boundaries, comfortably below D1’s 2 MB per-row limit.
// Text chunks preserve Cyrillic, combining marks and supplementary characters.
function splitPayload(s) {
  const parts=[];
  for (let i=0;i<s.length;) {
    let end=Math.min(i+131072,s.length);
    if (end<s.length && /[\uD800-\uDBFF]/.test(s[end-1])) end--;
    parts.push(s.slice(i,end));i=end;
  }
  return parts;
}
async function fingerprint(bytes) {
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
async function boundedBody(request) {
  if (!request.body) return null;
  const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let total=0,s='';
  try {
    for (;;) {
      const {done,value}=await reader.read(); if(done) break;
      total+=value.byteLength;
      if (total>MAX_BODY) {void reader.cancel().catch(()=>{});return false;}
      s+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(s+decoder.decode());
  } catch {return null;}
}
const meta = v => ({
  revision:v.revision,savedAt:v.saved_at,formVersion:v.form_version,
  schemaVersion:v.schema_version,kind:v.kind,perspective:v.perspective,restoredFrom:v.restored_from,peopleCount:v.people_count
});
const HEAD='SELECT * FROM family_revisions ORDER BY revision DESC LIMIT 1';
const VERSION='SELECT * FROM family_revisions WHERE revision=?1';
async function readSnapshot(db,row,extra={}) {
  if (!row) return failure('not_found',404);
  const {results}=await db.prepare('SELECT payload FROM family_parts WHERE revision=?1 ORDER BY part_no').bind(row.body_revision).all();
  if (results.length!==row.chunk_count) return failure('incomplete_snapshot',503);
  const payload=results.map(r=>r.payload).join('');
  if (await fingerprint(utf8.encode(payload))!==row.checksum) return failure('incomplete_snapshot',503);
  return new Response(JSON.stringify({...meta(row),...extra}).slice(0,-1)+',"data":'+payload+'}',{headers:apiHeaders});
}
async function listRevisions(db,query,submissions) {
  const param=submissions?'after':'before';
  const cursor=query.has(param) ? revisionParam(query.get(param)) : submissions?0:MAX_REV;
  if (cursor<0 || (!submissions && !cursor)) return failure('bad_cursor',400);
  const list=submissions
    ? "SELECT * FROM family_revisions WHERE kind='submitted' AND revision>?1 ORDER BY revision ASC LIMIT 51"
    : "SELECT * FROM family_revisions WHERE revision<?1 ORDER BY revision DESC LIMIT 51";
  const stmts=[db.prepare(list).bind(cursor)];
  if (!submissions) stmts.push(db.prepare(HEAD));
  const [rows,head]=await db.batch(stmts);
  const items=rows.results.slice(0,50).map(meta),more=rows.results.length>50?items[49].revision:null;
  return reply(submissions ? {items,nextAfter:more} : {revision:head.results[0]?.revision||0,items,nextBefore:more});
}

// Allocate exactly base + 1 iff the head did not move. A unique server nonce
// prevents a duplicate or concurrent request from appending any extra parts.
// D1 batch commits the new ledger row and all its chunks in one transaction.
const INSERT_VERSION='INSERT INTO family_revisions '+
  '(revision,request_key,write_nonce,saved_at,form_version,schema_version,kind,restored_from,body_revision,people_count,chunk_count,byte_count,checksum,perspective) '+
  'SELECT ?1+1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14 '+
  'WHERE ?1=COALESCE((SELECT MAX(revision) FROM family_revisions),0) '+
  'AND NOT EXISTS (SELECT 1 FROM family_revisions WHERE revision=?1 AND schema_version>?6) '+
  'ON CONFLICT DO NOTHING';
const INSERT_PART='INSERT INTO family_parts(revision,part_no,payload) '+
  'SELECT ?1,?2,?3 WHERE EXISTS (SELECT 1 FROM family_revisions WHERE revision=?1 AND write_nonce=?4)';
async function commit(db,b,restore) {
  const keys=restore?['baseRevision','requestId','revision']:['baseRevision','requestId','kind','data'];
  if (b && Object.hasOwn(b,'perspective')) keys.push('perspective');
  if (!exact(b,keys) || (b.perspective!==undefined && !['mother','author'].includes(b.perspective))
      || !isRevision(b.baseRevision,0) || typeof b.requestId!=='string' || !/^[A-Za-z0-9_-]{12,90}$/.test(b.requestId)) return failure('bad_request');
  const nonce=crypto.randomUUID(),rev=b.baseRevision+1,now=new Date().toISOString();
  let origin=null,kind,bytes,checksum,peopleCount,parts=[],nChunks,bodyRevision;
  if (restore) {
    if (!isRevision(b.revision) || b.revision>b.baseRevision) return failure('bad_revision');
    const old=await db.prepare(VERSION).bind(b.revision).first();
    if (!old) return failure('not_found',404);
    if (old.schema_version!==SCHEMA_VERSION) return failure('incompatible_version');
    origin=old.revision; kind='restore'; bodyRevision=old.body_revision;
    checksum=old.checksum; peopleCount=old.people_count; nChunks=old.chunk_count; bytes=old.byte_count;
  } else {
    if (!['manual','auto','import','submitted'].includes(b.kind) || !validDocument(b.data)) return failure('invalid_document');
    const raw=JSON.stringify(b.data),encoded=utf8.encode(raw);
    if (encoded.length>MAX_DOCUMENT_SIZE) return failure('too_large',413);
    checksum=await fingerprint(encoded); bytes=encoded.length;
    kind=b.kind; parts=splitPayload(raw); nChunks=parts.length;
    bodyRevision=rev; peopleCount=b.data.people.length;
  }
  const statements=[db.prepare(INSERT_VERSION).bind(b.baseRevision,b.requestId,nonce,now,FORM_VERSION,
     SCHEMA_VERSION,kind,origin,bodyRevision,peopleCount,nChunks,bytes,checksum,b.perspective??null)];
  for (let i=0;i<parts.length;i++) statements.push(db.prepare(INSERT_PART).bind(rev,i,parts[i],nonce));
  statements.push(db.prepare(HEAD));
  const result=await db.batch(statements);
  const actual=result[result.length-1].results[0];
  if (!actual || actual.revision!==rev || actual.request_key!==b.requestId
      || actual.checksum!==checksum || actual.restored_from!==origin || actual.kind!==kind || actual.perspective!==(b.perspective??null))
    return reply({error:'conflict',revision:actual?.revision||0},409);
  return reply(meta(actual));
}

function validResearch(items) {
  if (!Array.isArray(items) || items.length>400) return false;
  const ids=new Set();
  for (const x of items) {
    const keys=['id','status','title','text','source','url','date'];
    if (x && Object.hasOwn(x,'personId')) keys.push('personId');
    if (!exact(x,keys) || !textField(x.id,80) || !/^[a-zA-Z0-9_-]+$/.test(x.id) || ids.has(x.id)
      || !['confirmed','hypothesis','question'].includes(x.status)
      || !textField(x.title,250) || !x.title.trim() || !textField(x.text,5000) || !x.text.trim()
      || !textField(x.source,1500) || (x.status==='confirmed' && !x.source.trim())
      || !textField(x.url,1500) || !textField(x.date,10) || !/^\d{4}-\d\d-\d\d$/.test(x.date)
      || !Number.isFinite(Date.parse(x.date)) || new Date(x.date).toISOString().slice(0,10)!==x.date
      || (x.personId!==undefined && !(x.personId==='mother-of-author' || keyOK(x.personId,'p-')))) return false;
    if (x.url) {
      try {
        const u=new URL(x.url);
        if (u.protocol!=='https:' || u.username || u.password || !x.url.startsWith('https://')) return false;
      } catch {return false;}
    }
    ids.add(x.id);
  }
  return true;
}
const REPORT_HEAD='SELECT * FROM family_research ORDER BY revision DESC LIMIT 1';
const reportView = r => r ? {revision:r.revision,savedAt:r.saved_at,items:JSON.parse(r.report)}
  : {revision:0,savedAt:null,items:[]};
async function publish(db,b) {
  if (!exact(b,['baseRevision','requestId','items']) || !isRevision(b.baseRevision,0) ||
    typeof b.requestId!=='string' || !/^[A-Za-z0-9_-]{12,90}$/.test(b.requestId) || !validResearch(b.items))
    return failure('invalid_report');
  const raw=JSON.stringify(b.items);
  if (utf8.encode(raw).length>512*1024) return failure('too_large',413);
  const [,after]=await db.batch([
    db.prepare('INSERT INTO family_research(revision,request_key,saved_at,schema_version,report) '+
      'SELECT ?1+1,?2,?3,1,?4 WHERE ?1=COALESCE((SELECT MAX(revision) FROM family_research),0) '+
      'ON CONFLICT DO NOTHING').bind(b.baseRevision,b.requestId,new Date().toISOString(),raw),
    db.prepare(REPORT_HEAD)]);
  const row=after.results[0];
  if (!row || row.revision!==b.baseRevision+1 || row.request_key!==b.requestId || row.report!==raw)
    return reply({error:'conflict',revision:row?.revision||0},409);
  return reply({revision:row.revision,savedAt:row.saved_at});
}

// Pin the highest revision at download start, then stream immutable rows.
// Keyset pagination avoids an archive-sized allocation in Worker memory.
async function archive(db) {
  const [head,report]=await db.batch([db.prepare(HEAD),db.prepare('SELECT MAX(revision) AS n FROM family_research')]);
  const last=head.results[0]?.revision||0,reportLast=report.results[0]?.n||0;
  const pageQuery=db.prepare(
    'SELECT v.*,p.part_no,p.payload FROM family_revisions v JOIN family_parts p ON p.revision=v.body_revision '+
    'WHERE v.revision>=?1 AND v.revision<=?2 AND (v.revision>?1 OR p.part_no>=?3) '+
    'ORDER BY v.revision,p.part_no LIMIT 20');
  let rev=1,index=0,reportRev=0;
  const stream=new ReadableStream({
    start(c) {
      c.enqueue(utf8.encode('{"format":"family-snapshot-archive","version":1,"revision":'+last+',"versions":['));
    },
    async pull(c) {
      try {
        if (rev>last) {
          if (!reportRev) {c.enqueue(utf8.encode('],"researchVersions":[')); reportRev=1;}
          if (reportRev>reportLast) {c.enqueue(utf8.encode(']}')); c.close();return;}
          const {results}=await db.prepare('SELECT * FROM family_research WHERE revision>=?1 AND revision<=?2 ORDER BY revision LIMIT 8').bind(reportRev,reportLast).all();
          if (!results.length) throw Error();
          for (const r of results) {
            if (r.revision!==reportRev) throw Error();
            c.enqueue(utf8.encode((reportRev===1?'':',')+JSON.stringify({...reportView(r),schemaVersion:r.schema_version})));
            reportRev++;
          }
          return;
        }
        const {results}=await pageQuery.bind(rev,last,index).all();
        if (!results.length) throw Error();
        for (const r of results) {
          if (r.revision!==rev || r.part_no!==index) throw Error();
          if (index===0) {
            const prefix=JSON.stringify({...meta(r),bytes:r.byte_count,sha256:r.checksum}).slice(0,-1);
            c.enqueue(utf8.encode((rev===1?'':',')+prefix+',"data":'));
          }
          c.enqueue(utf8.encode(r.payload));index++;
          if (index===r.chunk_count) {c.enqueue(utf8.encode('}'));rev++;index=0;}
        }
      } catch {c.error(new Error('Archive unavailable'));}
    }
  });
  return new Response(stream,{headers:{...apiHeaders,'Content-Disposition':'attachment; filename="family-versions-'+last+'.json"'}});
}
// These private, live-person labels belong to display configuration only.
 // Deliberately do not pass the configuration to any writer, hash, archive,
 // research API, HTML rendering, logs, or historical state.
 function readProfiles(env) {
   const raw=env.KIN_PROFILES;
   if (typeof raw!=='string' || raw.length>4096) return null;
   try {
     const p=JSON.parse(raw);
     if (!exact(p,['mother','author'])) return null;
     for (const profile of [p.mother,p.author]) {
       if (!exact(profile,['name','birthDate']) || !textField(profile.name,300) || !profile.name.trim() ||
           /[\u0000-\u001f\u007f]/.test(profile.name) || typeof profile.birthDate!=='string') return null;
       const match=/^(\d{2})\.(\d{2})\.([1-9]\d{3})$/.exec(profile.birthDate);
       if (!match) return null;
       const iso=match[3]+'-'+match[2]+'-'+match[1];
       const date=new Date(iso);
       if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==iso) return null;
     }
     return {mother:{name:p.mother.name,birthDate:p.mother.birthDate},
             author:{name:p.author.name,birthDate:p.author.birthDate}};
   } catch {return null;}
 }
const LAST_SUBMITTED="SELECT revision,saved_at AS savedAt FROM family_revisions WHERE kind='submitted' ORDER BY revision DESC LIMIT 1";
async function handle(request,env) {
  const url=new URL(request.url),path=url.pathname,headers=request.headers,method=request.method;
  if (path==='/' && method==='GET') {
    return new Response(env.PAGE,{headers:{...safeHeaders,'Content-Type':'text/html; charset=utf-8'}});
  }
  if (!path.startsWith('/api/')) return failure('not_found',404);
  const origin=headers.get('origin'),source=headers.get('sec-fetch-site');
  if (origin!==null && origin!==url.origin)
    return failure('forbidden',403);
  if (source!==null && source!=='same-origin' && !(method==='GET' && source==='none')) return failure('forbidden',403);
  const db=env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
  if (method==='GET') {
    if (path==='/api/state') {
      const [head,last]=await db.batch([db.prepare(HEAD),db.prepare(LAST_SUBMITTED)]);
      const row=head.results[0],lastSubmitted=last.results[0]||null;
      const profiles=readProfiles(env);
      return row ? readSnapshot(db,row,{lastSubmitted,profiles}) : reply({revision:0,savedAt:null,data:null,lastSubmitted:null,profiles});
    }
    if (path==='/api/history') return listRevisions(db,url.searchParams,false);
    const match=path.match(/^\/api\/history\/([1-9]\d{0,15})$/);
    if (match && isRevision(Number(match[1]))) return readSnapshot(db,await db.prepare(VERSION).bind(Number(match[1])).first());
    if(path==='/api/research') return reply(reportView(await db.prepare(REPORT_HEAD).first()));
    if(path==='/api/export') return archive(db);
    return failure('not_found',404);
  }
  if (method!=='POST' || (path!=='/api/state' && path!=='/api/restore')) return failure('method_not_allowed',405);
  if (headers.get('X-Family-Write')!=='1' || (origin===null && source!==null))
    return failure('forbidden',403);
  if ((headers.get('content-type')||'').toLowerCase().split(';')[0].trim()!=='application/json')
    return failure('json_required',415);
  if (Number(headers.get('content-length'))>MAX_BODY) return failure('too_large',413);
  const b=await boundedBody(request);
  if (b===false) return failure('too_large',413);
  if (!b) return failure('bad_request',400);
  return commit(db,b,path==='/api/restore');
}

export default {
  async fetch(request,env) {
    try {return await handle(request,env);}
    catch {return failure('temporarily_unavailable',503);}
  }
};

// Only the local process entry point calls this. Never dispatched from HTTP.
export async function researchLocal(db, method, path, data=null) {
  try {
    if(typeof path!=='string' || !path.startsWith('/api/') || path.includes('#')) return failure('not_found',404);
    const url=new URL(path,'https://rodniy.com'), p=url.pathname;
    if(method==='GET' && p==='/api/submissions') return listRevisions(db,url.searchParams,true);
    const match=p.match(/^\/api\/submissions\/([1-9]\d{0,15})$/);
    if(method==='GET' && match && isRevision(Number(match[1])))
      return readSnapshot(db,await db.prepare(VERSION+" AND kind='submitted'").bind(Number(match[1])).first());
    if(method==='GET' && p==='/api/research') return reply(reportView(await db.prepare(REPORT_HEAD).first()));
    if(method==='POST' && p==='/api/research') return publish(db,data);
    return failure('not_found',404);
  } catch {return failure('temporarily_unavailable',503);}
}
