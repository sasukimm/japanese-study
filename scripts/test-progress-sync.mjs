import assert from 'node:assert/strict';
import {createProgressSync} from '../src/progress-sync.mjs';
import {accountProgressKey,firestoreRecord,GUEST_PROGRESS_KEY,PROGRESS_OWNER_KEY,readGuestProgress,REVIEW_STORAGE_KEY} from '../src/progress-storage.mjs';
import {resetReviewStatuses,toggleReviewBookmark,setReviewStatus} from '../src/flashcard-review.mjs';

const memoryStorage=()=>{
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
};
const deferred=()=>Promise.withResolvers();
const migrationKey=uid=>`jp-study-sync-migration-${uid}`;
const card={id:'a'},early='2026-01-01T00:00:00.000Z',late='2026-01-02T00:00:00.000Z';
const original={version:1,cards:{a:{status:'correct',bookmarked:true,lastReviewed:early}}};

function harness({storage=memoryStorage(),cloud=new Map(),progress,choice='merge',onMigration}={}){
  if(progress)storage.setItem(REVIEW_STORAGE_KEY,JSON.stringify(progress));
  let local,callback,failWrite=false,readError,readGate,writeGate,readerGate,failStorageKey,failStorageAt,failReadKey;
  const errors=[],writes=[],reads=[],readerReads=[],statuses=[],storageMutations=[];
  let migrations=0;
  const cloudRecord=path=>cloud.get(path.uid)?.get(path.key);
  const sdk={
    collection:(_,a,uid)=>uid,
    doc:(_,a,uid,collection,key)=>({uid,collection,key:decodeURIComponent(key)}),
    serverTimestamp:()=>new Date(),
    async getDocs(uid){
      reads.push(uid);
      const docs=[...(cloud.get(uid)?.values()||[])].map(record=>({data:()=>record}));
      if(readGate)await readGate.promise;
      if(readError)throw readError;
      return {docs};
    },
    async getDocFromServer(path){readerReads.push(path);if(readerGate)await readerGate.promise;return {exists:()=>true,data:()=>({version:1})};},
    async runTransaction(_,operation){
      while(true){
        const reads=[],changes=[];
        const result=await operation({
          async get(path){const data=cloudRecord(path);reads.push({path,data});return {exists:()=>Boolean(data),data:()=>data};},
          set:(path,record)=>changes.push({path,record})
        });
        if(writeGate)await writeGate.promise;
        if(failWrite)throw new Error('Simulated connection failure');
        if(reads.some(entry=>cloudRecord(entry.path)!==entry.data))continue;
        for(const entry of changes){
          const {uid,key}=entry.path;
          if(!cloud.has(uid))cloud.set(uid,new Map());
          cloud.get(uid).set(key,entry.record);
          writes.push(entry);
        }
        return result;
      }
    }
  };
  function recordMutation(operation,key){
    storageMutations.push({operation,key});
    if(key===failStorageKey||storageMutations.length===failStorageAt){
      throw new DOMException('Simulated local capacity error','QuotaExceededError');
    }
  }
  const scopedStorage={...storage,getItem(key){
    if(key===failReadKey)throw new DOMException('Simulated storage read denied','SecurityError');
    return storage.getItem(key);
  },setItem(key,value){
    recordMutation('set',key);
    storage.setItem(key,value);
  },removeItem(key){
    recordMutation('remove',key);
    storage.removeItem(key);
  }};
  const sync=createProgressSync({setProgress:value=>local=value,storage:scopedStorage,onError:error=>errors.push(error),
    onStatus:value=>statuses.push(value),
    onMigration:async details=>{migrations++;return onMigration?onMigration(details):choice;},
    authFactory:async onUser=>{callback=onUser;return {firestoreSdk:sdk,db:{},signOut:()=>callback(null),signIn:()=>callback({uid:'A'})};}
  });
  return {sync,storage,cloud,errors,writes,reads,readerReads,statuses,storageMutations,emit:user=>callback(user),
    get progress(){return local;},get migrations(){return migrations;},
    set failWrite(value){failWrite=value;},set readGate(value){readGate=value;},set readError(value){readError=value;},
    set writeGate(value){writeGate=value;},set readerGate(value){readerGate=value;},
    set failStorageKey(value){failStorageKey=value;},set failStorageAt(value){failStorageAt=value;},
    set failReadKey(value){failReadKey=value;}
  };
}
async function login(h,uid='A'){await h.sync.initialise();await h.emit({uid});}
const grade=(h,status,time,selected=card)=>h.sync.update(value=>setReviewStatus(value,selected,status,time),[selected.id]);
const bookmark=(h,time,selected=card)=>h.sync.update(value=>toggleReviewBookmark(value,selected,time),[selected.id]);

// Resets and removals are dated independently and remain after relaunch.
const first=harness({progress:original});await login(first);
await first.sync.update(value=>resetReviewStatuses(value,[card],late),['a']);
await first.sync.flush();
assert.equal(first.cloud.get('A').get('a').status,null);
await bookmark(first,'2026-01-03T00:00:00.000Z');await first.sync.flush();
const cleared=first.cloud.get('A').get('a');
assert.equal(cleared.bookmarked,false);
assert.equal(cleared.statusUpdatedAt,late);
assert.equal(cleared.bookmarkUpdatedAt,'2026-01-03T00:00:00.000Z');
await first.sync.logout();
assert.deepEqual(first.progress,original,'logout restores the guest snapshot');

// Offline writes remain durable after a restart and never appear as guest data.
const offline=harness();await login(offline);
offline.failWrite=true;
await grade(offline,'incorrect',late);
assert.equal(await offline.sync.flush(),false);
assert.deepEqual(JSON.parse(offline.storage.getItem(accountProgressKey('A'))).pending,['a']);
const resumed=harness({storage:offline.storage,cloud:offline.cloud});
await resumed.sync.prepareLocal();
assert.deepEqual(resumed.progress.cards,{});
await login(resumed);
assert.equal(resumed.cloud.get('A').get('a').status,'incorrect');
assert.equal(resumed.migrations,0,'returning accounts do not mistake scoped records for an unmerged guest profile');
await offline.emit(null);await resumed.sync.logout();

// A failed local write must remain visible and scoped until it can be saved.
const quota=harness();await login(quota,'B');
quota.failStorageKey=accountProgressKey('B');
await grade(quota,'incorrect',late);
assert.equal(quota.statuses.at(-1).state,'unsaved');
await assert.rejects(quota.sync.retry(),{name:'QuotaExceededError'});
assert.equal(quota.statuses.at(-1).state,'unsaved');
assert.equal(quota.progress.cards.a.status,'incorrect');
assert.equal(quota.writes.length,0);
await quota.emit({uid:'A'});
assert.deepEqual(quota.progress.cards,{});
await quota.emit({uid:'B'});
assert.equal(quota.progress.cards.a.status,'incorrect');
assert.equal(quota.statuses.at(-1).state,'unsaved');
quota.failStorageKey=undefined;
await quota.sync.retry();
assert.equal(quota.statuses.at(-1).state,'synced');
assert.equal(quota.cloud.get('B').get('a').status,'incorrect');
assert.equal(JSON.parse(quota.storage.getItem(accountProgressKey('B'))).progress.cards.a.status,'incorrect');
assert.equal(quota.cloud.has('A'),false);
await quota.sync.logout();

const guestQuota=harness();await guestQuota.sync.prepareLocal();
guestQuota.failStorageKey=GUEST_PROGRESS_KEY;
await bookmark(guestQuota,late);
await login(guestQuota,'B');
assert.deepEqual(guestQuota.progress.cards,{});
await guestQuota.sync.logout();
assert.equal(guestQuota.progress.cards.a.bookmarked,true);
assert.equal(guestQuota.statuses.at(-1).state,'unsaved');
guestQuota.failStorageKey=undefined;
await guestQuota.sync.retry({localOnly:true});
assert.equal(guestQuota.statuses.at(-1).state,'guest');
assert.equal(JSON.parse(guestQuota.storage.getItem(GUEST_PROGRESS_KEY)).cards.a.bookmarked,true);
assert.equal(guestQuota.writes.length,0);

// A newer legacy removal remains effective when a previous client wrote both fields.
const remove=harness({progress:original});await login(remove);
remove.cloud.get('A').set('a',firestoreRecord('a',{lastReviewed:late},new Date()));
await remove.sync.retry();
assert.deepEqual(remove.progress.cards.a,{lastReviewed:late});
await remove.sync.logout();

// Edits during a commit or initial read survive that older completion.
const concurrent=harness();await login(concurrent);
const commitGate=deferred();concurrent.writeGate=commitGate;
await grade(concurrent,'correct',early);
const writing=concurrent.sync.flush();
await grade(concurrent,'incorrect',late);
commitGate.resolve();await writing;
await concurrent.sync.flush();
assert.equal(concurrent.cloud.get('A').get('a').status,'incorrect');
await concurrent.sync.logout();

const loading=harness();await loading.sync.initialise();
const loadingGate=deferred();loading.readGate=loadingGate;
const signingIn=loading.emit({uid:'A'});
await grade(loading,'incorrect',late);
loadingGate.resolve();await signingIn;
assert.equal(loading.cloud.get('A').get('a').status,'incorrect');
await loading.sync.logout();

// Expired cloud results cannot become visible or upload to the next account.
const switching=harness();await switching.sync.initialise();
const readGate=deferred();switching.readGate=readGate;
const signingInA=switching.emit({uid:'A'});
switching.readGate=null;await switching.emit({uid:'B'});
await grade(switching,'correct',late,{id:'onlyB'});
await switching.sync.flush();
readGate.resolve();await signingInA;
assert.equal(switching.sync.user.uid,'B');
assert.ok(switching.writes.every(entry=>entry.path.uid==='B'));
await switching.emit(null);
await grade(switching,'incorrect',late,{id:'newGuest'});
await switching.emit({uid:'C'});
assert.equal(switching.progress.cards.onlyB,undefined);
assert.equal(switching.progress.cards.newGuest.status,'incorrect');
await switching.sync.logout();

// Both tabs must clear their own visible account even when the sibling logs out first.
for(const reverse of [false,true]){
  const storage=memoryStorage(),cloud=new Map([['A',new Map([['a',firestoreRecord('a',{status:'incorrect',lastReviewed:early},null)]])]]);
  storage.setItem(migrationKey('A'),'merged');
  const left=harness({storage,cloud}),right=harness({storage,cloud});
  await login(left);await login(right);
  const tabs=reverse?[right,left]:[left,right];
  await tabs[0].emit(null);await tabs[1].emit(null);
  assert.deepEqual(left.progress.cards,{});
  assert.deepEqual(right.progress.cards,{});
  await tabs[1].emit({uid:'B'});
  assert.deepEqual(tabs[1].progress.cards,{});
  assert.equal(cloud.has('B'),false);
  await tabs[1].sync.logout();
}

// Cross-device updates on different fields commute, while a delayed old grade
// cannot overwrite a newer grade after the transaction retries.
const shared=new Map(),older=harness({cloud:shared}),newer=harness({cloud:shared});
await login(older);await login(newer);
await bookmark(older,early);await older.sync.flush();
const delayed=deferred();older.writeGate=delayed;
await grade(older,'incorrect',early);
const pendingGrade=older.sync.flush();
await grade(newer,'correct',late);await newer.sync.flush();
delayed.resolve();await pendingGrade;
const persisted=shared.get('A').get('a');
assert.equal(persisted.bookmarked,true);
assert.equal(persisted.status,'correct');
assert.equal(older.progress.cards.a.status,'correct');
assert.equal(older.progress.cards.a.bookmarked,true);
await older.sync.logout();await newer.sync.logout();

async function until(matches){
  const deadline=Date.now()+4000;
  while(!matches()&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
  assert(matches(),'the foreground progress read completes');
}
const deviceCloud=new Map();
const homeDevice=harness({cloud:deviceCloud}),travelDevice=harness({cloud:deviceCloud});
await login(homeDevice);await login(travelDevice);
const initialFetch=homeDevice.statuses.at(-1).lastFetched;
await grade(homeDevice,'correct',early,{id:'home'});
await grade(travelDevice,'incorrect',late,{id:'travel'});
await Promise.all([homeDevice.sync.flush(),travelDevice.sync.flush()]);
assert.deepEqual(Object.keys(homeDevice.progress.cards),['home']);
assert.deepEqual(Object.keys(travelDevice.progress.cards),['travel']);
assert.equal(homeDevice.statuses.at(-1).message,'本機變更已上傳');
assert.equal(homeDevice.statuses.at(-1).lastFetched,initialFetch,'upload does not claim to fetch new progress');
for(const h of [homeDevice,travelDevice])for(let n=0;n<3;n++)h.sync.foreground();
await until(()=>[homeDevice,travelDevice].every(h=>Object.keys(h.progress.cards).length===2));
assert.deepEqual(homeDevice.reads,['A','A']);
assert.deepEqual(travelDevice.reads,['A','A']);
assert.notEqual(homeDevice.statuses.at(-1).lastFetched,initialFetch);
assert.equal(homeDevice.writes.length+travelDevice.writes.length,2,'the pull does not re-upload records');
const pausedPull=deferred();
homeDevice.readGate=pausedPull;
homeDevice.sync.foreground();
await until(()=>homeDevice.reads.length===3);
homeDevice.readGate=null;
await homeDevice.emit({uid:'B'});
pausedPull.resolve();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(homeDevice.sync.user.uid,'B');
assert.deepEqual(homeDevice.progress.cards,{});
await homeDevice.sync.logout();await travelDevice.sync.logout();

const timeoutFailure=Object.assign(new Error('Cloud read timed out'),{code:'deadline-exceeded'});
const retryRead=harness();
retryRead.storage.setItem(migrationKey('A'),'merged');
retryRead.readError=timeoutFailure;
await login(retryRead);
await grade(retryRead,'incorrect',late);
assert.deepEqual(retryRead.reads,['A']);
assert.deepEqual(JSON.parse(retryRead.storage.getItem(accountProgressKey('A'))).pending,['a']);
retryRead.sync.foreground();retryRead.sync.foreground();
await new Promise(resolve=>setTimeout(resolve,425));
assert.deepEqual(retryRead.reads,['A'],'foreground retries respect the cooldown');
retryRead.readError=undefined;
await until(()=>retryRead.cloud.get('A')?.get('a')?.status==='incorrect');
assert.deepEqual(retryRead.reads,['A','A']);
assert.deepEqual(JSON.parse(retryRead.storage.getItem(accountProgressKey('A'))).pending,[]);
await retryRead.sync.logout();

const denied=harness();
denied.readError=Object.assign(new Error('Permission denied'),{code:'permission-denied'});
await login(denied);
denied.sync.foreground();
await denied.sync.retry({automatic:true});
await new Promise(resolve=>setTimeout(resolve,400));
assert.deepEqual(denied.reads,['A'],'nontransient failures require explicit retry');
denied.readError=undefined;
await denied.sync.retry();
assert.deepEqual(denied.reads,['A','A']);
await denied.sync.logout();

const switchedRetry=harness();
switchedRetry.readError=timeoutFailure;
await login(switchedRetry);
await grade(switchedRetry,'incorrect',late);
await switchedRetry.sync.retry({automatic:true});
switchedRetry.readError=undefined;
await switchedRetry.emit({uid:'B'});
await new Promise(resolve=>setTimeout(resolve,1050));
assert.deepEqual(switchedRetry.reads,['A','B'],'a scheduled retry is cancelled across account changes');
assert.deepEqual(switchedRetry.progress.cards,{});
assert.equal(switchedRetry.cloud.has('A'),false);
assert.deepEqual(JSON.parse(switchedRetry.storage.getItem(accountProgressKey('A'))).pending,['a']);
await switchedRetry.sync.logout();

const accountDamage=harness({cloud:new Map([['A',new Map([['a',firestoreRecord('a',{status:'correct',lastReviewed:early},null)]])]])});
await accountDamage.sync.prepareLocal();
await bookmark(accountDamage,late,{id:'onlyGuest'});
const brokenAccount='{"progress":{"cards":';
accountDamage.storage.setItem(accountProgressKey('A'),brokenAccount);
await login(accountDamage);
assert.equal(accountDamage.progress.cards.a.status,'correct');
assert.equal(accountDamage.progress.cards.onlyGuest,undefined);
assert.equal(accountDamage.migrations,0);
assert.equal(accountDamage.writes.length,0,'a damaged account is restored by reading its own cloud data');
assert.deepEqual(JSON.parse(accountDamage.storage.getItem(`jp-study-progress-damaged-v1:${accountProgressKey('A')}`)),[brokenAccount]);
assert.equal(accountDamage.statuses.at(-1).archived,true);
await accountDamage.sync.logout();
assert.equal(accountDamage.progress.cards.onlyGuest.bookmarked,true);
assert.equal(accountDamage.statuses.at(-1).archived,false);

// An explicit removal wins only on its own field, including after the client
// which made it goes offline or sends the transaction second.
const removals=new Map(),stale=harness({cloud:removals}),reset=harness({cloud:removals});
await login(stale);
await grade(stale,'correct',early);await bookmark(stale,early);await stale.sync.flush();
await login(reset);
const removalGate=deferred();reset.writeGate=removalGate;
const resetAt='2026-01-03T00:00:00.000Z';
await reset.sync.update(value=>resetReviewStatuses(value,[card],resetAt),['a']);
const pendingReset=reset.sync.flush();
await bookmark(stale,late);await stale.sync.flush();
removalGate.resolve();await pendingReset;
assert.deepEqual(
  [removals.get('A').get('a').status,removals.get('A').get('a').bookmarked],
  [null,false],
  'a newer grade reset and a separate bookmark removal both survive'
);
await stale.sync.logout();await reset.sync.logout();

// A revision already displayed may be superseded despite a skewed clock.
// The same delayed action cannot overwrite an unobserved newer revision.
const future='2026-01-02T00:00:10.000Z';
const skewState={status:'incorrect',bookmarked:true,lastReviewed:future,statusUpdatedAt:future,bookmarkUpdatedAt:future};
const skew=harness({cloud:new Map([['A',new Map([['a',firestoreRecord('a',skewState,null)]])]])});
await login(skew);
const observed=skew.progress.cards.a;
await skew.sync.update(value=>setReviewStatus(value,card,'correct',late,observed),['a']);
await skew.sync.update(value=>toggleReviewBookmark(value,card,late,observed),['a']);
await skew.sync.flush();
const corrected=skew.cloud.get('A').get('a');
assert.equal(corrected.status,'correct');
assert.equal(corrected.bookmarked,false);
assert.equal(corrected.lastReviewed,late);
assert.ok(Date.parse(corrected.statusUpdatedAt)>Date.parse(future));
assert.ok(Date.parse(corrected.bookmarkUpdatedAt)>Date.parse(future));
const displayed=skew.progress;
await skew.sync.update(value=>resetReviewStatuses(value,[card],late,displayed),['a']);
assert.equal(await skew.sync.update(value=>setReviewStatus(value,card,'incorrect',late,observed),['a']),null);
assert.equal(await skew.sync.update(value=>toggleReviewBookmark(value,card,late,observed),['a']),null);
await skew.sync.flush();
assert.equal(skew.cloud.get('A').get('a').status,null);
assert.equal(skew.cloud.get('A').get('a').bookmarked,false);
await skew.sync.logout();

// Non-empty migration inputs are retained locally if the person defers.
const later=harness({progress:original,choice:'later'});await login(later);
later.sync.foreground();
await later.sync.retry({automatic:true});
await new Promise(resolve=>setTimeout(resolve,400));
assert.equal(later.migrations,1);
assert.deepEqual(later.reads,['A']);
const laterRestart=harness({storage:later.storage,choice:'later'});
await login(laterRestart);
assert.equal(laterRestart.migrations,0,'a saved deferral survives automatic auth restoration');
assert.deepEqual(laterRestart.reads,[]);
await later.sync.retry();
assert.equal(later.migrations,2);
assert.equal(later.writes.length,0);
await later.sync.logout();

const legacy=memoryStorage();
legacy.setItem(PROGRESS_OWNER_KEY,JSON.stringify('A'));
legacy.setItem(GUEST_PROGRESS_KEY,JSON.stringify({cards:{guest:{bookmarked:true}}}));
legacy.setItem(REVIEW_STORAGE_KEY,JSON.stringify(original));
legacy.setItem(migrationKey('A'),'merged');
const upgraded=harness({storage:legacy});
await upgraded.sync.prepareLocal();
assert.deepEqual(upgraded.progress.cards,{guest:{bookmarked:true}},'only the explicit guest copy is displayed before authentication');
await login(upgraded);
assert.equal(upgraded.progress.cards.a.status,'correct','the original owned copy reaches the matching account');
assert.equal(upgraded.progress.cards.guest,undefined);
await upgraded.sync.logout();

const guestOnly={version:1,cards:{onlyGuest:{status:'incorrect',lastReviewed:early}}};
const oldCounts={'2026-01-01':1};
const oldCountsKey='jp-study-today',countsBackup='jp-study-unscoped-today-backup-v1';
const oldSharedBackup='jp-study-unscoped-progress-backup-v1';
function legacyFixture({owner,guest}){
  const storage=memoryStorage();
  if(owner)storage.setItem(PROGRESS_OWNER_KEY,JSON.stringify(owner));
  if(guest)storage.setItem(GUEST_PROGRESS_KEY,JSON.stringify(guest));
  storage.setItem(REVIEW_STORAGE_KEY,JSON.stringify(original));
  storage.setItem(oldCountsKey,JSON.stringify(oldCounts));
  storage.setItem(migrationKey('A'),'merged');
  return storage;
}

const interrupted=legacyFixture({owner:'A',guest:guestOnly});
const broken=harness({storage:interrupted});
broken.failStorageKey=countsBackup;
await broken.sync.initialise();
assert.equal(broken.errors[0]?.name,'QuotaExceededError');
const recovered=harness({storage:interrupted});
await login(recovered);
assert.deepEqual([...recovered.cloud.get('A').keys()],['a'],'a restart after backup quota failure cannot upload visitor data into the legacy owner');
assert.equal(recovered.migrations,0);
await recovered.sync.logout();
assert.deepEqual(recovered.progress,guestOnly);

for(const key of [PROGRESS_OWNER_KEY,REVIEW_STORAGE_KEY,accountProgressKey('A')]){
  const unreadable=legacyFixture({owner:'A',guest:guestOnly});
  const half=harness({storage:unreadable});half.failReadKey=key;
  await half.sync.initialise();
  assert.equal(half.errors[0]?.name,'SecurityError',key);
  assert.equal(half.storageMutations.length,0,'unreadable ownership cannot be treated as missing ownership');
  assert.deepEqual(JSON.parse(unreadable.getItem(REVIEW_STORAGE_KEY)),original,key);
}

let restartBoundaries=0;
for(const options of [{owner:'A',guest:guestOnly},{owner:'A'},{guest:guestOnly},{}]){
  const clean=harness({storage:legacyFixture(options)});
  await clean.sync.initialise();
  const expectedGuest=options.guest||(options.owner?{version:1,cards:{}}:original);
  for(const [i,boundary] of clean.storageMutations.entries()){
    restartBoundaries++;
    const label=JSON.stringify(options)+' '+boundary.operation+' '+boundary.key;
    const storage=legacyFixture(options);
    const half=harness({storage});half.failStorageAt=i+1;
    await half.sync.initialise();
    assert.equal(half.errors[0]?.name,'QuotaExceededError',label);
    assert.deepEqual(readGuestProgress(storage),expectedGuest,label+' guest view before recovery');
    const resumed=harness({storage});
    await login(resumed);
    assert.deepEqual([...(resumed.cloud.get('A')?.keys()||[])],options.owner?['a']:[],label+' account writes');
    assert.equal(resumed.migrations,0,label+' migration prompts');
    await resumed.sync.logout();
    const read=key=>JSON.parse(storage.getItem(key));
    assert.deepEqual(resumed.progress,expectedGuest,label+' guest data');
    assert.deepEqual(read(REVIEW_STORAGE_KEY),expectedGuest,label+' compatible guest copy');
    assert.equal(read(PROGRESS_OWNER_KEY),null,label+' legacy marker removed');
    assert.deepEqual(read(oldCountsKey),options.owner||options.guest?null:oldCounts,label+' guest count');
    assert.deepEqual(read(countsBackup),options.owner||options.guest?oldCounts:null,label+' count backup');
    assert.deepEqual(read(oldSharedBackup),options.guest&&!options.owner?original:null,label+' unknown owner backup');
  }
}
console.log(`Interrupted legacy migration recovered safely at ${restartBoundaries} write/removal boundaries.`);

const readers=harness();
const readerPage='y4-intermediate-1-l12-p-12';
await readers.sync.initialise();
assert.equal(await readers.sync.readLessonPage('A',readerPage),null);
await readers.emit({uid:'A'});
assert.equal(await readers.sync.readLessonPage('B',readerPage),null);
assert.equal(await readers.sync.readLessonPage('A','y4-intermediate-1-l05-p-12'),null);
assert.deepEqual(await readers.sync.readLessonPage('A',readerPage),{version:1});
assert.deepEqual(readers.readerReads,[{uid:'A',collection:'lessonReaders',key:readerPage}]);
const readerGate=deferred();readers.readerGate=readerGate;
const pendingReader=readers.sync.readLessonPage('A',readerPage);
await readers.emit({uid:'B'});
readerGate.resolve();
assert.equal(await pendingReader,null);
await readers.sync.logout();

console.log('Progress sync preserves scoped v1 data, offline changes, field clocks, and transaction and authentication races.');
