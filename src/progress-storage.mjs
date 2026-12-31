import {normalizeReviewProgress,reviewFieldClocks,REVIEW_STORAGE_VERSION} from './flashcard-review.mjs';

export const REVIEW_STORAGE_KEY='jp-study-flashcard-review-progress';
export const GUEST_PROGRESS_KEY='jp-study-guest-review-progress';
export const PROGRESS_SCHEMA_VERSION=1;
export const accountProgressKey=uid=>`jp-study-sync-account-${uid}`;
export const PROGRESS_OWNER_KEY='jp-study-progress-owner';
export const REVIEW_LAYOUT_KEY='jp-study-progress-scope-v1';
const layoutKey=REVIEW_LAYOUT_KEY;
const damagedKey=key=>`jp-study-progress-damaged-v1:${encodeURIComponent(key)}`;
const unownedCompatibilityKey='jp-study-review-unowned-compat-v1';

export function hasProgress(progress){return Object.values(normalizeReviewProgress(progress).cards).some(card=>card.status||card.bookmarked);}
export function cloneProgress(progress){return normalizeReviewProgress(progress);}
export function timestamp(value){const time=Date.parse(value);return Number.isFinite(time)?time:null;}

function newerField(left,right,leftClock,rightClock){
  const a=timestamp(leftClock),b=timestamp(rightClock);
  if(a!==null||b!==null)return b!==null&&(a===null||b>a)?right:left;
  return left??right;
}

export function mergeReviewCard(left,right,{preserveBookmarks=false}={}){
  if(!left||!right)return left||right;
  const a=reviewFieldClocks(left),b=reviewFieldClocks(right);
  const status=newerField(left.status,right.status,a.status,b.status);
  const statusUpdatedAt=newerField(a.status,b.status,a.status,b.status);
  const bookmarked=preserveBookmarks
    ? left.bookmarked||right.bookmarked
    : newerField(left.bookmarked,right.bookmarked,a.bookmark,b.bookmark);
  // Explicit migration keeps an existing bookmark even against a dated clear.
  const bookmarkUpdatedAt=preserveBookmarks&&bookmarked&&left.bookmarked!==right.bookmarked
    ? (left.bookmarked?a.bookmark:b.bookmark)
    : newerField(a.bookmark,b.bookmark,a.bookmark,b.bookmark);
  const lastReviewed=newerField(left.lastReviewed,right.lastReviewed,a.status,b.status);
  const legacy=!(left.statusUpdatedAt||left.bookmarkUpdatedAt||right.statusUpdatedAt||right.bookmarkUpdatedAt)
    && statusUpdatedAt===bookmarkUpdatedAt;
  return {
    ...(status?{status}:{}),...(bookmarked?{bookmarked:true}:{}),...(lastReviewed?{lastReviewed}:{}),
    ...(!legacy&&statusUpdatedAt?{statusUpdatedAt}:{}),...(!legacy&&bookmarkUpdatedAt?{bookmarkUpdatedAt}:{})
  };
}

export function sameReviewCard(left,right){
  return ['status','bookmarked','lastReviewed','statusUpdatedAt','bookmarkUpdatedAt'].every(field=>left?.[field]===right?.[field]);
}

export function mergeProgress(localValue,cloudValue,{preserveBookmarks=true}={}){
  const local=normalizeReviewProgress(localValue),cloud=normalizeReviewProgress(cloudValue);
  const entries=[],conflicts=[];
  for(const key of new Set([...Object.keys(local.cards),...Object.keys(cloud.cards)])){
    const left=Object.hasOwn(local.cards,key)?local.cards[key]:undefined;
    const right=Object.hasOwn(cloud.cards,key)?cloud.cards[key]:undefined;
    if(preserveBookmarks&&left&&right&&left.status!==right.status){
      const a=timestamp(reviewFieldClocks(left).status),b=timestamp(reviewFieldClocks(right).status);
      if(a===null||b===null||a===b)conflicts.push(key);
    }
    entries.push([key,mergeReviewCard(left,right,{preserveBookmarks})]);
  }
  return {progress:{version:REVIEW_STORAGE_VERSION,cards:Object.fromEntries(entries)},conflicts};
}

export function firestoreRecord(cardId,record,updatedAt){
  return {schemaVersion:PROGRESS_SCHEMA_VERSION,cardId,status:record.status||null,bookmarked:record.bookmarked===true,
    lastReviewed:record.lastReviewed||null,updatedAt,
    ...(record.statusUpdatedAt?{statusUpdatedAt:record.statusUpdatedAt}:{}),
    ...(record.bookmarkUpdatedAt?{bookmarkUpdatedAt:record.bookmarkUpdatedAt}:{})
  };
}

export function progressFromFirestore(records){
  return normalizeReviewProgress({cards:Object.fromEntries(records.filter(record=>record?.schemaVersion===PROGRESS_SCHEMA_VERSION
    &&typeof record.cardId==='string').map(record=>[record.cardId,record]))});
}

function storageValue(raw){
  try{return JSON.parse(raw||'null');}catch{return null;}
}

function storageJson(storage,key){
  try{return storageValue(storage.getItem(key));}catch{return null;}
}

const object=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const recordShape=record=>object(record)
  &&(record.status==null||record.status==='correct'||record.status==='incorrect')
  &&(record.bookmarked==null||typeof record.bookmarked==='boolean')
  &&['lastReviewed','statusUpdatedAt','bookmarkUpdatedAt'].every(field=>record[field]==null||typeof record[field]==='string');
const progressShape=value=>object(value)&&object(value.cards)
  &&(value.version===undefined||value.version===REVIEW_STORAGE_VERSION)
  &&Object.values(value.cards).every(recordShape);
const accountShape=value=>object(value)&&progressShape(value.progress)
  &&(value.pending===undefined||Array.isArray(value.pending)&&value.pending.every(id=>typeof id==='string'));

function inspect(raw,valid){
  const value=storageValue(raw);
  const damaged=raw!==null&&!valid(value);
  return {raw,value:damaged?null:value,damaged};
}

function guestSnapshot(read){
  const primary=inspect(read(GUEST_PROGRESS_KEY),progressShape);
  const owner=read(PROGRESS_OWNER_KEY);
  const layout=inspect(read(layoutKey),value=>value===true||value==='prepared');
  const compatible=inspect(read(REVIEW_STORAGE_KEY),progressShape);
  const legacyGuest=primary.raw===null&&(layout.raw===null||layout.value==='prepared');
  const scopedFallback=owner===null&&layout.value===true&&!primary.value&&Boolean(compatible.value);
  const quarantined=scopedFallback?read(unownedCompatibilityKey):null;
  const copies=storageValue(quarantined);
  const knownGuest=scopedFallback&&(quarantined===null||
    Array.isArray(copies)&&copies.every(value=>typeof value==='string')&&!copies.includes(compatible.raw));
  const recovered=knownGuest||owner===null&&legacyGuest?compatible.value:null;
  return {primary,compatible,progress:cloneProgress(primary.value||recovered),
    knownGuest,canRecover:knownGuest&&(primary.damaged||Object.keys(recovered.cards).length>0),mayWriteCompatibility:owner===null};
}

export function readGuestReviewBackupState(storage){
  const values=new Map();
  const read=key=>{
    if(!values.has(key))values.set(key,storage.getItem(key));
    return values.get(key);
  };
  const layoutReady=storageValue(read(layoutKey))===true;
  const sharedGuestScope=layoutReady&&read(PROGRESS_OWNER_KEY)===null;
  // Migration is the only place that may infer ownership from an older layout.
  const {primary,compatible,knownGuest}=guestSnapshot(key=>
    key===REVIEW_STORAGE_KEY&&!sharedGuestScope?null:read(key));
  let matchingGuest=false;
  if(sharedGuestScope&&primary.value&&compatible.raw===primary.raw){
    const marker=read(unownedCompatibilityKey),copies=storageValue(marker);
    matchingGuest=marker===null||Array.isArray(copies)&&copies.every(value=>typeof value==='string')&&!copies.includes(compatible.raw);
  }
  return {
    primary:primary.raw,
    compatibility:sharedGuestScope&&(compatible.raw===null||knownGuest||matchingGuest)?compatible.raw:undefined,
    recovered:knownGuest?compatible.raw:null,
    countsOwned:sharedGuestScope,layoutReady
  };
}

export function readGuestProgress(storage){
  try{return guestSnapshot(key=>storage.getItem(key)).progress;}
  catch{return cloneProgress(storageJson(storage,GUEST_PROGRESS_KEY));}
}

export function unscopedReviewCountsAreAmbiguous(storage){
  return !storageJson(storage,layoutKey)
    &&Boolean(storageJson(storage,PROGRESS_OWNER_KEY)||storageJson(storage,GUEST_PROGRESS_KEY));
}

export function withReviewLock(key,work,locks=globalThis.navigator?.locks){
  return typeof locks?.request==='function'?locks.request(key,async()=>work()):Promise.resolve().then(work);
}

export function createReviewProgressStore(storage,{locks}={}){
  const raw=key=>storage.getItem(key);
  const save=(key,value)=>storage.setItem(key,JSON.stringify(value));
  function preserve(backupKey,bytes){
    const previous=raw(backupKey);
    const copies=storageValue(previous);
    const snapshots=Array.isArray(copies)&&copies.every(value=>typeof value==='string')?copies:previous===null?[]:[previous];
    if(!snapshots.includes(bytes))save(backupKey,[...snapshots,bytes]);
  }
  function archive(key,entry){
    if(entry.damaged)preserve(damagedKey(key),entry.raw);
  }
  function readScope(uid){
    const key=uid?accountProgressKey(uid):GUEST_PROGRESS_KEY;
    const guest=uid?null:guestSnapshot(raw);
    const primary=guest?.primary||inspect(raw(key),accountShape);
    return {
      exists:primary.raw!==null,
      progress:guest?.progress||cloneProgress(primary.value?.progress),
      pending:new Set(uid?primary.value?.pending:[]),
      damaged:primary.damaged||Boolean(guest?.compatible.damaged)||Boolean(guest?.canRecover),
      canRecover:Boolean(guest?.canRecover),
      archived:raw(damagedKey(key))!==null||!uid&&raw(damagedKey(REVIEW_STORAGE_KEY))!==null,
      primary,compatible:guest?.compatible,mayWriteCompatibility:guest?.mayWriteCompatibility
    };
  }
  function writeScope(uid,entry){
    const key=uid?accountProgressKey(uid):GUEST_PROGRESS_KEY;
    archive(key,entry.primary);
    if(uid)save(key,{progress:entry.progress,pending:[...entry.pending]});
    else{
      if(entry.mayWriteCompatibility){
        archive(REVIEW_STORAGE_KEY,entry.compatible);
        // Keep the compatibility copy at least as recent as the primary,
        // including when a local reset meets a failed primary write.
        save(REVIEW_STORAGE_KEY,entry.progress);
      }else if(entry.compatible.raw!==null){
        preserve(unownedCompatibilityKey,entry.compatible.raw);
      }
      save(GUEST_PROGRESS_KEY,entry.progress);
    }
  }
  let preparing;
  function initialise(){
    if(preparing)return preparing;
    preparing=withReviewLock(layoutKey,()=>{
      // Failed reads must stop migration instead of changing how progress
      // ownership is inferred. Source progress stays intact until the phase
      // marker confirms that all copies and backups are durable.
      const layout=inspect(raw(layoutKey),value=>value===true||value==='prepared');
      const phase=layout.value;
      if(layout.damaged){archive(layoutKey,layout);throw new Error('無法辨認閃卡紀錄所屬的帳戶');}
      if(phase===true)return;
      const ownerEntry=inspect(raw(PROGRESS_OWNER_KEY),value=>typeof value==='string'&&Boolean(value));
      const guest=inspect(raw(GUEST_PROGRESS_KEY),progressShape);
      const shared=inspect(raw(REVIEW_STORAGE_KEY),progressShape);
      if(phase!=='prepared'){
        const owner=ownerEntry.value;
        if(owner&&shared.value){
          const account=readScope(owner);
          const merged=mergeProgress(account.progress,shared.value,{preserveBookmarks:false}).progress;
          for(const key of Object.keys(merged.cards))if(!sameReviewCard(account.progress.cards[key],merged.cards[key]))account.pending.add(key);
          account.progress=merged;
          writeScope(owner,account);
        }else if(shared.value&&(guest.raw!==null||ownerEntry.raw!==null)){
          // Keep unowned history for recovery without assigning it to a profile.
          save('jp-study-unscoped-progress-backup-v1',shared.value);
        }
        const unscopedCounts=(guest.raw!==null||ownerEntry.raw!==null)&&storageValue(raw('jp-study-today'));
        if(unscopedCounts){
          save('jp-study-unscoped-today-backup-v1',unscopedCounts);
          storage.removeItem('jp-study-today');
        }
        save(layoutKey,'prepared');
      }
      // This phase can be repeated safely. The canonical guest copy comes
      // first, so neither a remaining owner marker nor a replaced legacy
      // slot can cause guest progress to be imported into an account.
      archive(PROGRESS_OWNER_KEY,ownerEntry);
      archive(GUEST_PROGRESS_KEY,guest);
      archive(REVIEW_STORAGE_KEY,shared);
      const progress=cloneProgress(guest.value||(guest.raw===null&&ownerEntry.raw===null?shared.value:null));
      save(GUEST_PROGRESS_KEY,progress);
      storage.removeItem(PROGRESS_OWNER_KEY);
      save(REVIEW_STORAGE_KEY,progress);
      save(layoutKey,true);
    },locks).catch(error=>{preparing=undefined;throw error;});
    return preparing;
  }
  async function change(uid,update,afterWrite){
    await initialise();
    const key=uid?accountProgressKey(uid):GUEST_PROGRESS_KEY;
    return withReviewLock(key,()=>{
      const entry=readScope(uid);
      if(update(entry)!==false){
        writeScope(uid,entry);
        afterWrite?.();
      }
      return entry;
    },locks);
  }
  return {
    read(uid){
      try{return readScope(uid);}
      catch{return {exists:false,progress:cloneProgress(null),pending:new Set(),damaged:true};}
    },
    change,initialise,
    recoverGuest:stillGuest=>change(undefined,entry=>entry.canRecover&&stillGuest())
  };
}
