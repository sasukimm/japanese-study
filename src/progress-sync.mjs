import {createAuthService} from './auth-service.mjs';
import {reviewFieldClocks} from './flashcard-review.mjs';
import {accountProgressKey,createReviewProgressStore,GUEST_PROGRESS_KEY,cloneProgress,firestoreRecord,
  hasProgress,mergeProgress,mergeReviewCard,progressFromFirestore,PROGRESS_SCHEMA_VERSION,sameReviewCard} from './progress-storage.mjs';
import {isOnlineReaderPage} from './course-catalog.mjs';

const migrationKey=uid=>`jp-study-sync-migration-${uid}`;
const guestRecoveryNoticeKey='jp-study-guest-recovery-notice';
const documentId=cardId=>encodeURIComponent(cardId);
const mergeRoutine=(local,cloud)=>mergeProgress(cloud,local,{preserveBookmarks:false}).progress;
const transientReadFailure=error=>{
  const code=typeof error?.code==='string'?error.code.split('/').at(-1):null;
  return code?['aborted','cancelled','deadline-exceeded','internal','resource-exhausted','unavailable','unknown'].includes(code)
    :error instanceof TypeError||/network|timeout|timed out|offline|connection/i.test(error?.message||'');
};

export function createProgressSync({setProgress,onStatus,onUser,onMigration,onError,onStorageError,authFactory=createAuthService,storage,locks}){
  if(!storage){try{storage=globalThis.localStorage;}catch{/* A disabled storage API is handled below. */}}
  storage||={getItem:()=>null,removeItem:()=>{},setItem:()=>{throw new Error('本機儲存不可用');}};
  const store=createReviewProgressStore(storage,{locks});
  const volatile=new Map();
  const guestFallbackWrites=new Set();
  let service,user=null,session=null,timer=null,pullTimer=null,generation=0,deferredUser,initialising=null;
  let authAttempt,guestRecoveryNotice=false;
  try{guestRecoveryNotice=globalThis.sessionStorage?.getItem(guestRecoveryNoticeKey)==='1';}catch{/* Keep the notice in memory. */}
  function rememberGuestRecoveryNotice(pending){
    guestRecoveryNotice=pending;
    try{
      if(pending)globalThis.sessionStorage?.setItem(guestRecoveryNoticeKey,'1');
      else globalThis.sessionStorage?.removeItem(guestRecoveryNoticeKey);
    }catch{/* Keep the notice in memory. */}
  }
  function finishAuthAttempt(outcome){
    if(authAttempt?.outcome!=='loading')return;
    authAttempt.outcome=outcome;
    if(outcome!=='guest'&&authAttempt.guestEdited)rememberGuestRecoveryNotice(true);
  }
  function status(state,message){
    if(volatile.has(session?.uid)){
      state='unsaved';
      message='閃卡紀錄尚未儲存。請在重新整理前重試。';
    }
    if(state==='synced'&&session?.returningAccount&&guestRecoveryNotice){
      session.guestChangesStayedLocal=true;
      rememberGuestRecoveryNotice(false);
    }
    const {damaged,canRecover,archived}=store.read(session?.uid);
    onStatus?.({state,message,damaged,canRecover,archived,lastFetched:session?.lastFetched,
      guestChangesStayedLocal:session?.guestChangesStayedLocal===true});
  }
  const current=target=>session===target&&target.generation===generation;
  const syncedMessage=target=>target.uploaded?'本機變更已上傳':'沒有待上傳的本機變更';
  const scopedProgress=(uid,progress=store.read(uid).progress)=>volatile.has(uid)
    ? mergeRoutine(volatile.get(uid),progress) : progress;

  function applyVolatile(uid,entry,progress=scopedProgress(uid,entry.progress)){
    if(uid)for(const key of Object.keys(volatile.get(uid)?.cards||{})){
      if(!sameReviewCard(entry.progress.cards[key],progress.cards[key]))entry.pending.add(key);
    }
    entry.progress=progress;
  }

  function saveVolatile(uid){
    if(!volatile.has(uid))return;
    return store.change(uid,entry=>{
      if(!volatile.has(uid))return false;
      applyVolatile(uid,entry);
    },()=>volatile.delete(uid));
  }

  function schedule(target){
    if(!current(target)||!target.active)return;
    status('pending','尚未上傳');
    clearTimeout(timer);
    timer=setTimeout(()=>void flush(),1200);
  }

  async function readCloud(target){
    const {collection,getDocs,getDocsFromServer}=service.firestoreSdk;
    const snapshot=await (getDocsFromServer||getDocs)(collection(service.db,'users',target.uid,'progress'));
    return progressFromFirestore(snapshot.docs.map(item=>item.data()));
  }

  async function writeCards(target,progress,keys){
    const {doc,runTransaction,serverTimestamp}=service.firestoreSdk;
    const refs=keys.map(key=>doc(service.db,'users',target.uid,'progress',documentId(key)));
    return runTransaction(service.db,async transaction=>{
      if(!current(target))return null;
      const snapshots=await Promise.all(refs.map(ref=>transaction.get(ref)));
      if(!current(target))return null;
      const records=snapshots.map(snapshot=>snapshot.exists()?snapshot.data():null);
      const cloud=progressFromFirestore(records);
      const entries=keys.map((key,index)=>{
        const record=records[index];
        if(record&&(record.schemaVersion!==PROGRESS_SCHEMA_VERSION||record.cardId!==key)){
          throw new Error('無法同步這個版本的溫習進度');
        }
        const merged=mergeReviewCard(cloud.cards[key],progress.cards[key])||{};
        if(!sameReviewCard(cloud.cards[key],merged)){
          transaction.set(refs[index],firestoreRecord(key,merged,serverTimestamp()));
        }
        return [key,merged];
      });
      return Object.fromEntries(entries);
    });
  }

  async function flush(){
    const target=session;
    if(!target?.active)return !volatile.has(target?.uid);
    if(target.inFlight)return target.inFlight;
    if(!volatile.has(target.uid)&&!store.read(target.uid).pending.size)return true;
    let successful=false;
    target.inFlight=(async()=>{
      try{
        const recovered=await saveVolatile(target.uid);
        if(!current(target))return false;
        const {pending,progress}=store.read(target.uid);
        const keys=[...pending];
        status('syncing','正在上傳本機變更…');
        let changed=false;
        for(let start=0;start<keys.length;start+=100){
          const batch=keys.slice(start,start+100);
          const committed=await writeCards(target,progress,batch);
          if(!committed||!current(target))return false;
          await store.change(target.uid,value=>{
            if(!current(target))return false;
            for(const key of batch){
              const latest=value.progress.cards[key];
              const merged=mergeReviewCard(committed[key],latest);
              if(!sameReviewCard(latest,merged))changed=true;
              if(merged)value.progress.cards[key]=merged;
              if(sameReviewCard(latest,progress.cards[key])||sameReviewCard(merged,committed[key]))value.pending.delete(key);
            }
          });
          if(!current(target))return false;
        }
        const entry=store.read(target.uid);
        if(keys.length)target.uploaded=true;
        if(changed||recovered)setProgress(scopedProgress(target.uid,entry.progress),{preserveView:true});
        status(entry.pending.size?'pending':'synced',entry.pending.size?'尚未上傳':syncedMessage(target));
        successful=true;
        return true;
      }catch(error){
        if(current(target)){status(globalThis.navigator?.onLine===false?'offline':'error',globalThis.navigator?.onLine===false?'等待網絡連線':'未能上傳本機變更，請重試');onError?.(error);}
        return false;
      }finally{
        target.inFlight=null;
        if(successful&&current(target)&&store.read(target.uid).pending.size)schedule(target);
      }
    })();
    return target.inFlight;
  }

  function update(edit,keys){
    const target=session,authGeneration=generation;
    const guestFallback=!target&&['loading','unavailable'].includes(authAttempt?.outcome)?authAttempt:null;
    const writing=applyEdit(target,authGeneration,edit,keys,guestFallback);
    const writes=target?.localWrites||(guestFallback?guestFallbackWrites:null);
    if(writes){
      const finished=()=>writes.delete(writing);
      writes.add(writing);
      void writing.then(finished,finished);
    }
    return writing;
  }

  async function applyEdit(target,authGeneration,edit,keys,guestFallback){
    const uid=target?.uid;
    let revised,applied=false,recovering=false;
    function stage(before){
      revised=cloneProgress(edit(before));
      const unsaved=volatile.get(uid)||cloneProgress({});
      for(const key of keys){
        if(sameReviewCard(before.cards[key],revised.cards[key]))continue;
        unsaved.cards[key]=revised.cards[key];
        applied=true;
      }
      if(applied)volatile.set(uid,unsaved);
    }
    try{
      await target?.ready;
      const entry=await store.change(uid,value=>{
        recovering=volatile.has(uid);
        stage(scopedProgress(uid,value.progress));
        if(!volatile.has(uid))return false;
        applyVolatile(uid,value,revised);
      },()=>volatile.delete(uid));
      if(applied&&guestFallback?.outcome==='loading')guestFallback.guestEdited=true;
      else if(applied&&guestFallback&&guestFallback.outcome!=='guest')rememberGuestRecoveryNotice(true);
      if(authGeneration!==generation)return null;
      setProgress(scopedProgress(uid),{preserveView:true});
      if(!target)status('guest','進度保存在此裝置');
      else if(target.active&&entry.pending.size)schedule(target);
      else if(recovering)status(target.active?'synced':'pending',target.active?syncedMessage(target):'尚未上傳');
      return applied?entry.progress:null;
    }catch(error){
      if(!revised)stage(scopedProgress(uid));
      if(authGeneration!==generation)return null;
      onError?.(error);
      onStorageError?.();
      setProgress(scopedProgress(uid),{preserveView:true});
      status('error','無法儲存閃卡紀錄');
      return applied?revised:null;
    }
  }

  function refresh(storageKey){
    const target=session,key=target?accountProgressKey(target.uid):GUEST_PROGRESS_KEY;
    if(storageKey!==undefined&&storageKey!==null&&storageKey!==key)return;
    const entry=store.read(target?.uid);
    setProgress(scopedProgress(target?.uid,entry.progress),{preserveView:storageKey!==undefined});
    if(target&&entry.pending.size)schedule(target);
    else if(!target)status('guest','進度保存在此裝置');
  }

  function beginMigration(target,local,cloud){
    if(target.migration)return target.migration;
    target.migration=chooseMigration(target,local,cloud).finally(()=>{target.migration=null;});
    return target.migration;
  }

  async function chooseMigration(target,local,cloud){
    storage.setItem(`jp-study-sync-backup-${target.uid}`,JSON.stringify({createdAt:new Date().toISOString(),local,cloud}));
    status('pending','請選擇進度處理方式');
    const choice=await onMigration({local:cloneProgress(local),cloud:cloneProgress(cloud),merge:mergeProgress(local,cloud)});
    if(!current(target))return;
    const entry=await store.change(target.uid,value=>{
      if(!current(target))return false;
      const marker=storage.getItem(migrationKey(target.uid));
      if(marker==='merged'||marker==='cloud')return false;
      if(choice!=='merge'&&choice!=='cloud'){
        storage.setItem(migrationKey(target.uid),'deferred');
        return false;
      }
      const previous=scopedProgress(target.uid,value.progress);
      value.progress=choice==='cloud'?cloneProgress(cloud):mergeProgress(previous,cloud).progress;
      value.pending.clear();
      const routine=mergeRoutine(previous,cloud);
      for(const [key,old] of Object.entries(previous.cards)){
        if(choice==='cloud'&&!sameReviewCard(old,local.cards[key])){
          value.progress.cards[key]=mergeReviewCard(cloud.cards[key],old);
        }
        const record=value.progress.cards[key],standard=routine.cards[key];
        if(choice==='merge'&&record&&standard&&(record.status!==standard.status||record.bookmarked!==standard.bookmarked)){
          const clocks=reviewFieldClocks(standard);
          const stamp=new Date(Math.max(Date.now(),Date.parse(clocks.status)||0,Date.parse(clocks.bookmark)||0)+1).toISOString();
          if(record.status!==standard.status){record.statusUpdatedAt=stamp;record.lastReviewed=stamp;}
          if(record.bookmarked!==standard.bookmarked)record.bookmarkUpdatedAt=stamp;
        }
        if(!sameReviewCard(value.progress.cards[key],cloud.cards[key]))value.pending.add(key);
      }
    },()=>{
      storage.setItem(migrationKey(target.uid),choice==='cloud'?'cloud':'merged');
      volatile.delete(target.uid);
      rememberGuestRecoveryNotice(false);
    });
    if(!current(target))return;
    target.active=['merged','cloud'].includes(storage.getItem(migrationKey(target.uid)));
    setProgress(scopedProgress(target.uid));
    if(!target.active){status('pending','尚未同步');return;}
    if(entry.pending.size)await flush();else status('synced',syncedMessage(target));
  }

  async function reconcile(target,cloud,automatic){
    const wasActive=target.active;
    const entry=await store.change(target.uid,value=>{
      if(!current(target))return false;
      applyVolatile(target.uid,value);
      const merged=mergeRoutine(value.progress,cloud);
      const candidates=wasActive?value.pending:Object.keys(merged.cards);
      const pending=new Set([...candidates].filter(key=>!sameReviewCard(merged.cards[key],cloud.cards[key])));
      if(wasActive&&!value.damaged&&!volatile.has(target.uid)&&pending.size===value.pending.size
        &&Object.entries(merged.cards).every(([key,record])=>sameReviewCard(record,value.progress.cards[key])))return false;
      value.progress=merged;
      value.pending=pending;
    },()=>{
      if(!storage.getItem(migrationKey(target.uid)))storage.setItem(migrationKey(target.uid),'cloud');
      volatile.delete(target.uid);
    });
    if(!current(target))return;
    target.active=true;
    setProgress(scopedProgress(target.uid),{preserveView:wasActive||automatic});
    if(entry.pending.size)await flush();else status('synced',syncedMessage(target));
  }

  function acceptCloud(target,{automatic=false}={}){
    if(target.pulling)return target.pulling;
    target.pulling=(async()=>{
      if(automatic&&storage.getItem(migrationKey(target.uid))==='deferred'){
        status('pending','已暫緩同步。可手動同步。');
        return;
      }
      await saveVolatile(target.uid);
      if(!current(target))return;
      let cloud;
      try{cloud=await readCloud(target);}
      catch(error){
        if(current(target))target.retryReadAt=transientReadFailure(error)?Date.now()+1000:undefined;
        throw error;
      }
      if(!current(target))return;
      target.retryReadAt=undefined;
      target.lastFetched=new Date().toISOString();
      const local=store.read(target.uid).progress;
      const marker=storage.getItem(migrationKey(target.uid));
      if(automatic&&marker==='deferred'){
        status('pending','已暫緩同步。可手動同步。');
        return;
      }
      if(marker==='deferred'||!marker&&target.needsMigration&&hasProgress(local))await beginMigration(target,local,cloud);
      else await reconcile(target,cloud,automatic);
    })().finally(()=>{target.pulling=null;});
    return target.pulling;
  }

  function foreground(){
    const target=session;
    if(!target||(!target.active&&!target.retryReadAt)||target.pulling||target.migration||globalThis.navigator?.onLine===false)return;
    clearTimeout(pullTimer);
    pullTimer=setTimeout(()=>{
      if(!current(target)||globalThis.navigator?.onLine===false)return;
      void acceptCloud(target,{automatic:true}).catch(error=>{
        if(!current(target))return;
        status('error','未能讀取最新雲端進度');
        onError?.(error);
      });
    },Math.max(350,(target.retryReadAt||0)-Date.now()));
  }

  async function handleUser(nextUser){
    const uid=nextUser?.uid;
    finishAuthAttempt(uid?'account':'guest');
    if(uid&&session?.uid===uid)return;
    clearTimeout(timer);
    clearTimeout(pullTimer);
    const authGeneration=++generation;
    session=null;
    user=nextUser;
    if(!uid){
      refresh();
      onUser?.(null);
      return;
    }
    const target={uid,generation,active:false,inFlight:null,needsMigration:false,localWrites:new Set()};
    session=target;
    setProgress(scopedProgress(uid));
    onUser?.(nextUser);
    status('syncing','正在讀取雲端進度…');
    try{
      target.ready=store.change(uid,entry=>{
        const marker=storage.getItem(migrationKey(uid));
        target.returningAccount=marker==='merged'||marker==='cloud';
        target.needsMigration=!marker&&(entry.exists?hasProgress(entry.progress):hasProgress(store.read(null).progress));
        if(entry.exists||marker||!current(target))return false;
        entry.progress=store.read(null).progress;
      });
      await target.ready;
      await Promise.all(guestFallbackWrites);
      if(!current(target))return;
      setProgress(scopedProgress(target.uid));
      await acceptCloud(target,{automatic:true});
    }catch(error){
      target.ready=undefined;
      if(authGeneration===generation){status('error','同步失敗，請重試');onError?.(error);}
    }
  }

  function initialise(){
    if(service)return Promise.resolve();
    if(initialising)return initialising;
    authAttempt={outcome:'loading',guestEdited:false};
    initialising=(async()=>{
      let loadingAuth=false;
      try{
        await store.initialise();
        loadingAuth=true;
        service=await authFactory(next=>{if(!service){deferredUser=next;return;}return handleUser(next);});
        if(deferredUser!==undefined){const next=deferredUser;deferredUser=undefined;await handleUser(next);}
      }catch(error){
        finishAuthAttempt(loadingAuth&&!service?'unavailable':'guest');
        status('unavailable','同步服務暫時不可用');onError?.(error);
      }
    })().finally(()=>{initialising=null;});
    return initialising;
  }
  return {
    initialise,update,refresh,flush,foreground,
    prepareStorage:store.initialise,
    async prepareLocal(){await store.initialise();refresh();},
    async recoverGuest(){
      const authGeneration=generation;
      if(session)return;
      await store.recoverGuest(()=>authGeneration===generation&&!session);
      if(authGeneration===generation)refresh(null);
    },
    async login(){if(!service)await initialise();if(!service)throw new Error('登入服務尚未準備好，請連線後再試。');return service.signIn();},
    async readLessonPage(uid,pageId){
      if(!service||!uid||user?.uid!==uid||!isOnlineReaderPage(pageId))return null;
      const requestedGeneration=generation;
      const {doc,getDocFromServer}=service.firestoreSdk;
      const snapshot=await getDocFromServer(doc(service.db,'users',uid,'lessonReaders',pageId));
      return generation===requestedGeneration&&snapshot.exists()?snapshot.data():null;
    },
    async logout(){
      const target=session;
      if(target)await Promise.all(target.localWrites);
      if(target&&current(target))await saveVolatile(target.uid);
      if(target?.active)while(current(target)&&store.read(target.uid).pending.size){
        if(!await flush())throw new Error('尚有未同步進度。');
      }
      if(!target||current(target))return service?.signOut();
    },
    async retry({localOnly=false,automatic=false}={}){
      const target=session,authGeneration=generation;
      if(target&&automatic){foreground();return;}
      try{
        if(!target){
          await saveVolatile(undefined);
          if(authGeneration!==generation)return;
          refresh();
          if(!localOnly&&!service)await initialise();
          return;
        }
        clearTimeout(pullTimer);
        await Promise.all(target.localWrites);
        if(current(target))await acceptCloud(target);
      }catch(error){
        if(authGeneration===generation)status('error','同步失敗，請重試');
        throw error;
      }
    },
    get user(){return user;},get active(){return session?.active===true;}
  };
}
