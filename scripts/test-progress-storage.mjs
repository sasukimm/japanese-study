import assert from 'node:assert/strict';
import {createReviewProgressStore,GUEST_PROGRESS_KEY,mergeProgress,PROGRESS_OWNER_KEY,
  progressFromFirestore,readGuestProgress,REVIEW_STORAGE_KEY} from '../src/progress-storage.mjs';

const local={version:1,cards:{a:{status:'incorrect',bookmarked:true,lastReviewed:'2026-01-01T00:00:00.000Z'},b:{bookmarked:true}}};
const cloud={version:1,cards:{a:{status:'correct',lastReviewed:'2026-01-02T00:00:00.000Z'},c:{status:'incorrect',lastReviewed:'2026-01-01T00:00:00.000Z'}}};
const merged=mergeProgress(local,cloud);
assert.deepEqual(merged.progress.cards.a,{status:'correct',bookmarked:true,lastReviewed:'2026-01-02T00:00:00.000Z',
  statusUpdatedAt:'2026-01-02T00:00:00.000Z',bookmarkUpdatedAt:'2026-01-01T00:00:00.000Z'},
  'newer status wins while the older bookmark keeps its own date');
assert.deepEqual(Object.keys(merged.progress.cards).sort(),['a','b','c'],'unique cards from both sources are retained');
assert.deepEqual(mergeProgress({cards:{a:{status:'correct'}}},{cards:{a:{status:'incorrect'}}}).conflicts,['a'],'missing timestamps are not invented');
assert.deepEqual(progressFromFirestore([{schemaVersion:1,cardId:'a',status:'correct',bookmarked:false,lastReviewed:'2026-01-01T00:00:00.000Z'},{schemaVersion:2,cardId:'ignored'}]).cards,{a:{status:'correct',lastReviewed:'2026-01-01T00:00:00.000Z'}},'only supported Firestore records are accepted');
const layout='jp-study-progress-scope-v1';
const backupKey=`jp-study-progress-damaged-v1:${GUEST_PROGRESS_KEY}`;
const damaged='{"version":1,"cards":{"a":';
for(const marker of ['true',null]){
  const records=new Map([[GUEST_PROGRESS_KEY,damaged],[REVIEW_STORAGE_KEY,JSON.stringify(local)]]);
  if(marker)records.set(layout,marker);
  let backupUnavailable=true;
  const storage={getItem:key=>records.get(key)??null,removeItem:key=>records.delete(key),
    setItem(key,value){
      if(key===backupKey&&backupUnavailable)throw new Error('Cannot write damaged copy');
      records.set(key,value);
    }
  };
  const store=createReviewProgressStore(storage);
  assert.deepEqual(store.read().progress.cards,marker?local.cards:{},'unowned compatibility data is never read as a guest backup');
  await assert.rejects(store.change(undefined,entry=>{entry.progress.cards.c={bookmarked:true};}),/Cannot write damaged copy/);
  assert.equal(records.get(GUEST_PROGRESS_KEY),damaged);
  assert.deepEqual(JSON.parse(records.get(REVIEW_STORAGE_KEY)),local);
  backupUnavailable=false;
  await store.change(undefined,entry=>{entry.progress.cards.c={bookmarked:true};});
  assert.deepEqual(JSON.parse(records.get(backupKey)),[damaged]);
  const reopened=createReviewProgressStore(storage);
  assert.deepEqual(reopened.read().progress.cards,marker?{...local.cards,c:{bookmarked:true}}:{c:{bookmarked:true}});
  assert.equal(reopened.read().damaged,false);
  assert.equal(reopened.read().archived,true);
  if(!marker)assert.deepEqual(JSON.parse(records.get('jp-study-unscoped-progress-backup-v1')),local);
}
const conflicting=new Map([[layout,'true'],[GUEST_PROGRESS_KEY,damaged],
  [REVIEW_STORAGE_KEY,JSON.stringify(local)],[PROGRESS_OWNER_KEY,'invalid owner marker']]);
const uncertain=createReviewProgressStore({getItem:key=>conflicting.get(key)??null});
assert.equal(uncertain.read().canRecover,false);
assert.deepEqual(uncertain.read().progress.cards,{});
assert.deepEqual(readGuestProgress({getItem(key){
  if(key===PROGRESS_OWNER_KEY)throw new DOMException('Owner unavailable','SecurityError');
  return conflicting.get(key)??null;
}}).cards,{},'an unreadable owner marker cannot prove that the compatibility copy is a guest record');
const justMissing=createReviewProgressStore({getItem:key=>key===layout?'true':key===REVIEW_STORAGE_KEY?JSON.stringify(local):null});
assert.equal(justMissing.read().canRecover,true);
assert.deepEqual(justMissing.read().progress.cards,local.cards,'completed layout and an absent owner identify the guest compatibility copy');
const guestKeys=new Map([[layout,'true'],[REVIEW_STORAGE_KEY,JSON.stringify(local)]]);
const writable={getItem:key=>guestKeys.get(key)??null,removeItem:key=>guestKeys.delete(key),
  setItem:(key,value)=>guestKeys.set(key,String(value))};
const recovered=createReviewProgressStore(writable);
await recovered.recoverGuest(()=>false);
assert.equal(guestKeys.has(GUEST_PROGRESS_KEY),false,'a stale recovery control does not write');
await recovered.recoverGuest(()=>true);
assert.deepEqual(JSON.parse(guestKeys.get(GUEST_PROGRESS_KEY)),local);
assert.equal(guestKeys.has(backupKey),false,'absence has no damaged bytes to archive');
await recovered.change(undefined,entry=>{entry.progress={version:1,cards:{}};});
guestKeys.delete(GUEST_PROGRESS_KEY);
assert.deepEqual(recovered.read().progress.cards,{},'writing an explicit empty snapshot clears the compatibility copy too');
assert.equal(recovered.read().canRecover,false);
guestKeys.set(REVIEW_STORAGE_KEY,JSON.stringify(local));
guestKeys.set(PROGRESS_OWNER_KEY,JSON.stringify('older-owner'));
await recovered.change(undefined,entry=>{entry.progress.cards.guestOnly={bookmarked:true};});
assert.deepEqual(JSON.parse(guestKeys.get('jp-study-review-unowned-compat-v1')),[JSON.stringify(local)]);
guestKeys.delete(PROGRESS_OWNER_KEY);
guestKeys.delete(GUEST_PROGRESS_KEY);
assert.deepEqual(recovered.read().progress.cards,{},'losing a conflicting owner marker does not unquarantine its copy');
await recovered.change(undefined,entry=>{entry.progress.cards.newGuest={bookmarked:true};});
assert.deepEqual(JSON.parse(guestKeys.get(REVIEW_STORAGE_KEY)).cards,{newGuest:{bookmarked:true}});
assert.deepEqual(JSON.parse(guestKeys.get('jp-study-review-unowned-compat-v1')),[JSON.stringify(local)]);

guestKeys.set(GUEST_PROGRESS_KEY,JSON.stringify(local));
guestKeys.set(REVIEW_STORAGE_KEY,JSON.stringify(local));
const interruptedClear=createReviewProgressStore({...writable,setItem(key,value){
  if(key===GUEST_PROGRESS_KEY)throw new DOMException('Primary write failed','QuotaExceededError');
  writable.setItem(key,value);
}});
await assert.rejects(interruptedClear.change(undefined,entry=>{entry.progress={version:1,cards:{}};}),{name:'QuotaExceededError'});
assert.deepEqual(JSON.parse(guestKeys.get(REVIEW_STORAGE_KEY)).cards,{});
guestKeys.delete(GUEST_PROGRESS_KEY);
assert.deepEqual(interruptedClear.read().progress.cards,{},'an interrupted clear cannot restore the old compatibility copy');
console.log('Progress storage tests passed.');
