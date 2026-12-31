import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createLocalServer} from './serve-local.mjs';
import {GUEST_PROGRESS_KEY,PROGRESS_OWNER_KEY,REVIEW_STORAGE_KEY} from '../src/progress-storage.mjs';

const playwright=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const server=await createLocalServer({port:0});
const loopback=`http://127.0.0.1:${server.address().port}`;
const firstId='y1-l01-v001',secondId='y1-l01-v002';
const empty={version:1,cards:{}};
const savedGrade={status:'correct',bookmarked:true,lastReviewed:'2026-01-01T00:00:00.000Z'};
const skewTime='2026-12-31T14:00:00.000Z',future='2026-12-31T14:00:10.000Z';
const waitStatus=(page,status)=>page.waitForFunction(status=>document.querySelector('#sync-status')?.dataset.state===status,status);

async function openReview(context,origin){
  const page=await context.newPage();
  await page.goto(`${origin}/#/review`);
  await page.locator('#bookmark-button').waitFor();
  return page;
}
const read=(page,key)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
const waitPressed=(page,id,pressed)=>page.waitForFunction(([id,pressed])=>
  document.getElementById(id)?.getAttribute('aria-pressed')===String(pressed),[id,pressed]);
const waitCount=(page,count)=>page.waitForFunction(count=>document.querySelector('#today-count')?.textContent===`${count} 張`,count);
const waitGraded=(page,count)=>page.waitForFunction(count=>document.querySelector('#today-graded-count')?.textContent===`${count} 張`,count);

async function blockProgressWrite(page,blockedKey){
  await page.evaluate(blockedKey=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key===blockedKey)throw new DOMException('Simulated quota failure','QuotaExceededError');
      return original.call(this,key,value);
    };
    window.restoreProgressWrite=()=>{Storage.prototype.setItem=original;};
  },blockedKey);
}

async function retryAccount(page){
  await page.locator('#tools-button').click();
  await page.locator('#sync-now-button').click();
  await waitStatus(page,'synced');
  await page.keyboard.press('Escape');
}

function holdSdkResponses(){
  const requests=Promise.withResolvers(),response=Promise.withResolvers();
  let count=0;
  return {
    async ready(){
      const timeout=setTimeout(()=>requests.reject(new Error('Expected three Firebase SDK requests')),10000);
      try{await requests.promise;}finally{clearTimeout(timeout);}
    },
    release:response.resolve,
    wait(){
      if(++count===3)requests.resolve();
      return response.promise;
    }
  };
}

async function mockAccounts(context,origin,cloud,{restoreUid=null,initialGuest=false,beforeSdkResponse,shared,device,failFirstRead=false}={}){
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin){
      if(shared&&url.pathname==='/__progress-fixture'){
        const {action,uid,key,changes}=route.request().postDataJSON();
        const records=shared.cards[uid]||={};
        if(action==='list')shared.fetches.push(device);
        if(action==='write')for(const [id,record] of changes)records[id]=record;
        return route.fulfill({json:action==='get'?records[key]??null:records});
      }
      const response=await fetch(loopback+url.pathname+url.search);
      return route.fulfill({status:response.status,body:Buffer.from(await response.arrayBuffer()),
        contentType:response.headers.get('Content-Type')??undefined});
    }
    if(url.hostname!=='www.gstatic.com')return route.abort();
    const module={
      'firebase-app.js':'export const getApps = () => []; export const initializeApp = () => ({});',
      'firebase-auth.js':`export const getAuth = () => ({}); export const browserLocalPersistence = {};
        const restoreUid=${JSON.stringify(restoreUid)};
        export const setPersistence = async () => {
          if(restoreUid && !localStorage.getItem('progress-fixture-auth-ready')){
            throw new Error('Simulated initial sign-in service failure');
          }
        };
        export const onAuthStateChanged = (_, callback) => {
          window.testProgressUser = uid => callback(uid ? {uid} : null);
          if(restoreUid||${initialGuest})window.testProgressUser(restoreUid);
        };
        export const signOut = () => window.testProgressUser(null);`,
      'firebase-firestore.js':shared?`const request=(action,options)=>fetch('/__progress-fixture',{
        method:'POST',body:JSON.stringify({action,...options})
      }).then(response=>response.json());
      export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
      export const getDocs = async ([,uid]) => ({docs:Object.values(await request('list',{uid})).map(record=>({data:()=>record}))});
      export const doc = (_, ...path) => path; export const serverTimestamp = () => new Date();
      export const runTransaction = async (_,operation) => {
        let owner;
        const changes=[];
        const result=await operation({
          async get([,uid,,key]){const data=await request('get',{uid,key});return {exists:()=>Boolean(data),data:()=>data};},
          set([,uid,,key],record){owner=uid;changes.push([key,record]);}
        });
        if(changes.length)await request('write',{uid:owner,changes});
        return result;
      };`:`const cloudKey='progress-fixture-cloud';
        const imported=()=>JSON.parse(localStorage.getItem(cloudKey))||${JSON.stringify(cloud)};
        export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
        export const getDocs = async ([,uid]) => {
          window.fixtureProgressReads=(window.fixtureProgressReads||0)+1;
          if(${failFirstRead}&&window.fixtureProgressReads===1)throw Object.assign(new Error('Fixture cloud read timed out'),{code:'deadline-exceeded'});
          return {docs:Object.values(imported()[uid]||{}).map(record=>({data:()=>record}))};
        };
        export const doc = (_, ...path) => path; export const serverTimestamp = () => new Date();
        export const runTransaction = async (_, operation) => operation({
          get: async ([,uid,,key]) => {const data=imported()[uid]?.[key];return {exists:()=>Boolean(data),data:()=>data};},
          set: ([,uid,,key],record) => {const cloud=imported();(cloud[uid]||={})[key]=record;localStorage.setItem(cloudKey,JSON.stringify(cloud));}
        });`
    }[url.pathname.split('/').at(-1)];
    if(!module)return route.abort();
    await beforeSdkResponse?.();
    return route.fulfill({body:module,contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
  });
}

async function foregroundAcrossDevices(browser){
  const origin='https://progress-browser.test';
  const shared={cards:{},fetches:[]};
  const home=await browser.newContext({serviceWorkers:'block'});
  const travel=await browser.newContext({serviceWorkers:'block'});
  try{
    await mockAccounts(home,origin,{},{shared,device:'home'});
    await mockAccounts(travel,origin,{},{shared,device:'travel'});
    const left=await openReview(home,origin),right=await openReview(travel,origin);
    for(const page of [left,right]){
      await page.waitForFunction(()=>typeof window.testProgressUser==='function');
      await page.evaluate(()=>window.testProgressUser('A'));
      await waitStatus(page,'synced');
    }
    const priorFetch=await left.locator('#sync-last-fetched').textContent();
    await left.locator('#mark-correct-button').click();
    await waitGraded(left,1);
    await right.locator('#next-button').click();
    await waitCount(right,1);
    await waitGraded(right,0);
    await right.locator('#mark-incorrect-button').click();
    await waitGraded(right,1);
    for(const page of [left,right])await waitStatus(page,'synced');
    assert.equal(await left.locator('#sync-status').textContent(),'本機變更已上傳');
    assert.equal(await left.locator('#sync-last-fetched').textContent(),priorFetch);
    const key='jp-study-sync-account-A';
    assert.deepEqual(Object.keys((await read(left,key)).progress.cards),[firstId]);
    assert.deepEqual(Object.keys((await read(right,key)).progress.cards),[secondId]);
    assert.equal(shared.cards.A[firstId].status,'correct');
    assert.equal(shared.cards.A[secondId].status,'incorrect');
    await left.locator('#flashcard').click();
    await left.locator('#tools-button').click();
    const focus=await left.evaluate(()=>document.activeElement.id);
    const fetchCount=shared.fetches.length;
    for(const page of [left,right]){
      await page.evaluate(()=>{
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('pageshow'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
    for(const page of [left,right]){
      await page.waitForFunction(key=>Object.keys(JSON.parse(localStorage.getItem(key)).progress.cards).length===2,key);
      await waitGraded(page,1);
    }
    assert.equal(shared.fetches.length,fetchCount+2,'each foreground event burst results in one fetch on each device');
    assert.equal(await left.locator('#tools-dialog').evaluate(dialog=>dialog.open),true);
    assert.equal(await left.evaluate(()=>document.activeElement.id),focus);
    await left.keyboard.press('Escape');
    assert.equal(await left.locator('#flashcard.is-flipped').count(),1);
    await waitPressed(left,'mark-correct-button',true);
    await waitPressed(right,'mark-incorrect-button',true);
    await left.locator('#next-button').click();
    await waitPressed(left,'mark-incorrect-button',true);
    await right.locator('#previous-button').click();
    await waitPressed(right,'mark-correct-button',true);
  }finally{await home.close();await travel.close();}
}

async function damagedGuestProgress(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  const damaged='{"cards":';
  const backupKey=`jp-study-progress-damaged-v1:${GUEST_PROGRESS_KEY}`;
  await context.route('**/*',route=>route.request().url().startsWith(loopback+'/')?route.continue():route.abort());
  await context.addInitScript(({guest,compatible,damaged,firstId,savedGrade})=>{
    if(localStorage.getItem('progress-damage-fixture'))return;
    localStorage.setItem('progress-damage-fixture','1');
    localStorage.setItem('jp-study-progress-scope-v1','true');
    localStorage.setItem(guest,damaged);
    localStorage.setItem(compatible,JSON.stringify({version:1,cards:{[firstId]:savedGrade}}));
  },{guest:GUEST_PROGRESS_KEY,compatible:REVIEW_STORAGE_KEY,damaged,firstId,savedGrade});
  try{
    const page=await openReview(context,loopback);
    await waitPressed(page,'mark-correct-button',true);
    await waitGraded(page,0);
    await page.locator('#tools-button').click();
    await page.locator('#guest-progress-recover').click();
    await page.locator('#guest-progress-recover').waitFor({state:'hidden'});
    assert.deepEqual(await read(page,backupKey),[damaged]);
    assert.match(await page.locator('#progress-damage').innerText(),/保留受損的閃卡紀錄副本/u);
    await page.keyboard.press('Escape');
    await page.locator('#next-button').click();
    await waitCount(page,1);
    await waitGraded(page,0);
    await page.locator('#mark-incorrect-button').click();
    await waitGraded(page,1);
    await page.locator('#mark-correct-button').click();
    await waitGraded(page,1);
    await waitPressed(page,'mark-correct-button',true);
    await page.reload();
    await waitGraded(page,1);
    await waitCount(page,1);
    const restored=await read(page,GUEST_PROGRESS_KEY);
    assert.deepEqual(restored.cards[firstId],savedGrade);
    assert.equal(restored.cards[secondId].status,'correct');
    assert.deepEqual(await read(page,REVIEW_STORAGE_KEY),restored);
  }finally{await context.close();}
}

async function missingGuestProgress(browser){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  await context.addInitScript(()=>localStorage.setItem('jp-study-sync-migration-B','merged'));
  await mockAccounts(context,origin,{},{initialGuest:true});
  try{
    const page=await openReview(context,origin);
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await page.locator('#bookmark-button').click();
    await waitPressed(page,'bookmark-button',true);
    await page.locator('#mark-incorrect-button').click();
    await waitPressed(page,'mark-incorrect-button',true);
    await page.evaluate(key=>localStorage.removeItem(key),GUEST_PROGRESS_KEY);
    await page.reload();
    await waitPressed(page,'mark-incorrect-button',true);
    await waitPressed(page,'bookmark-button',true);
    await page.locator('#tools-button').click();
    await page.locator('#guest-progress-recover').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#next-button').click();
    await page.locator('#mark-correct-button').click();
    await waitPressed(page,'mark-correct-button',true);
    const saved=await read(page,GUEST_PROGRESS_KEY);
    assert.equal(saved.cards[firstId].status,'incorrect');
    assert.equal(saved.cards[firstId].bookmarked,true);
    assert.equal(saved.cards[secondId].status,'correct');
    assert.deepEqual(await read(page,REVIEW_STORAGE_KEY),saved);

    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#reset-review-progress').click();
    await page.waitForFunction(key=>Object.values(JSON.parse(localStorage.getItem(key)).cards)
      .every(card=>!card.status),GUEST_PROGRESS_KEY);
    await page.evaluate(key=>localStorage.removeItem(key),GUEST_PROGRESS_KEY);
    await page.reload();
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await waitPressed(page,'bookmark-button',true);
    await waitPressed(page,'mark-incorrect-button',false);
    await page.evaluate(()=>window.testProgressUser('B'));
    await waitStatus(page,'synced');
    await waitPressed(page,'bookmark-button',false);
    assert.deepEqual((await read(page,'jp-study-sync-account-B')).progress.cards,{});
    await page.locator('#tools-button').click();
    await page.locator('#logout-button').click();
    await page.keyboard.press('Escape');
    await waitPressed(page,'bookmark-button',true);
    await waitPressed(page,'mark-incorrect-button',false);
    assert.equal(await read(page,'progress-fixture-cloud'),null,'no guest state was uploaded to account B');
  }finally{await context.close();}
}

async function initialCloudRetry(browser,event){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  await context.addInitScript(()=>localStorage.setItem('jp-study-sync-migration-A','merged'));
  await mockAccounts(context,origin,{},{failFirstRead:true});
  try{
    const page=await openReview(context,origin);
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await page.evaluate(()=>window.testProgressUser('A'));
    await waitStatus(page,'error');
    const key='jp-study-sync-account-A';
    await page.locator('#next-button').click();
    await page.locator('#mark-incorrect-button').click();
    await waitPressed(page,'mark-incorrect-button',true);
    assert.equal(await page.evaluate(()=>window.fixtureProgressReads),1);
    assert.deepEqual((await read(page,key)).pending,[secondId]);
    await page.locator('#flashcard').click();
    await page.locator('#tools-button').click();
    const focused=await page.evaluate(()=>document.activeElement.id);
    await page.evaluate(type=>{
      window.dispatchEvent(new Event(type));
      window.dispatchEvent(new Event(type));
    },event);
    await waitStatus(page,'synced');
    assert.equal(await page.evaluate(()=>window.fixtureProgressReads),2);
    assert.equal((await read(page,'progress-fixture-cloud')).A[secondId].status,'incorrect');
    assert.deepEqual((await read(page,key)).pending,[]);
    assert.equal(await page.locator('#tools-dialog').evaluate(dialog=>dialog.open),true);
    assert.equal(await page.evaluate(()=>document.activeElement.id),focused);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#flashcard.is-flipped').count(),1);
    await waitPressed(page,'mark-incorrect-button',true);
  }finally{await context.close();}
}

async function deferredCloudRetry(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  await context.addInitScript(()=>localStorage.setItem('jp-study-sync-migration-A','deferred'));
  await mockAccounts(context,origin,{});
  try{
    const page=await openReview(context,origin);
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await page.evaluate(()=>window.testProgressUser('A'));
    await waitStatus(page,'pending');
    await page.evaluate(()=>{
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('focus'));
    });
    await page.locator('#tools-button').click();
    assert.equal(await page.locator('#migration-dialog').isVisible(),false);
    assert.equal(await page.evaluate(()=>window.fixtureProgressReads),undefined);
    await page.locator('#sync-now-button').click();
    await page.locator('#migration-dialog').waitFor();
    await page.locator('#migration-dialog button[value=later]').click();
    await waitStatus(page,'pending');
    assert.equal(await page.evaluate(()=>window.fixtureProgressReads),1);
  }finally{await context.close();}
}

async function recoveredSignIn(browser,{whileLoading=false}={}){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  const cloud={A:{[secondId]:{schemaVersion:1,cardId:secondId,...savedGrade}}};
  const sdk=whileLoading?holdSdkResponses():null;
  await context.addInitScript(()=>localStorage.setItem('jp-study-sync-migration-A','merged'));
  await mockAccounts(context,origin,cloud,{restoreUid:'A',beforeSdkResponse:sdk?.wait});
  const failed=context.waitForEvent('console',{predicate:message=>
    message.type()==='warning'&&message.text().includes('Simulated initial sign-in service failure')});
  void failed.catch(()=>{});
  try{
    const page=await openReview(context,origin);
    if(sdk)await sdk.ready();
    else await failed;
    await page.locator('#mark-incorrect-button').click();
    await waitPressed(page,'mark-incorrect-button',true);
    await page.locator('#bookmark-button').click();
    await waitPressed(page,'bookmark-button',true);
    const guest=await read(page,GUEST_PROGRESS_KEY);
    assert.equal(guest.cards[firstId].status,'incorrect');
    assert.equal(guest.cards[firstId].bookmarked,true);
    assert.equal(await page.locator('#guest-recovery-notice').count(),0);
    sdk?.release();
    if(sdk)await failed;
    await page.evaluate(()=>{
      localStorage.setItem('progress-fixture-auth-ready','1');
      window.dispatchEvent(new Event('online'));
    });
    await waitStatus(page,'synced');
    await waitPressed(page,'mark-incorrect-button',false);
    assert.deepEqual((await read(page,'jp-study-sync-account-A')).progress.cards,{[secondId]:savedGrade});
    assert.deepEqual(await read(page,GUEST_PROGRESS_KEY),guest);
    assert.equal(await read(page,'progress-fixture-cloud'),null,'the returning account does not upload guest changes');
    const notice=page.locator('#guest-recovery-notice');
    await page.locator('#tools-button').click();
    await notice.waitFor();
    assert.match(await notice.innerText(),/訪客的閃卡答題及收藏仍在此瀏覽器。登出後到「溫習」查看。/u);
    await page.reload();
    await waitStatus(page,'synced');
    await page.locator('#tools-button').click();
    await notice.waitFor({state:'hidden'});
    await page.locator('#logout-button').click();
    await page.keyboard.press('Escape');
    await waitPressed(page,'mark-incorrect-button',true);
    await waitPressed(page,'bookmark-button',true);
    await page.locator('#mark-correct-button').click();
    await waitPressed(page,'mark-correct-button',true);
    await page.evaluate(()=>window.testProgressUser('A'));
    await waitStatus(page,'synced');
    await page.locator('#tools-button').click();
    await notice.waitFor({state:'hidden'});
  }finally{sdk?.release();await context.close();}
}

async function healthyGuestStartup(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  const sdk=holdSdkResponses();
  await context.addInitScript(()=>localStorage.setItem('jp-study-sync-migration-A','merged'));
  await mockAccounts(context,origin,{},{initialGuest:true,beforeSdkResponse:sdk.wait});
  try{
    const page=await openReview(context,origin);
    await sdk.ready();
    await page.locator('#mark-incorrect-button').click();
    await waitPressed(page,'mark-incorrect-button',true);
    sdk.release();
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await page.evaluate(()=>window.testProgressUser('A'));
    await waitStatus(page,'synced');
    await waitPressed(page,'mark-incorrect-button',false);
    await page.locator('#tools-button').click();
    await page.locator('#guest-recovery-notice').waitFor({state:'hidden'});
    assert.equal((await read(page,GUEST_PROGRESS_KEY)).cards[firstId].status,'incorrect');
  }finally{sdk.release();await context.close();}
}

async function guests(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>route.request().url().startsWith(loopback+'/')?route.continue():route.abort());
  try{
    const first=await openReview(context,loopback),second=await openReview(context,loopback);
    await first.locator('#bookmark-button').click();
    await waitPressed(second,'bookmark-button',true);
    await second.locator('#next-button').click();
    await second.locator('#mark-correct-button').click();
    await second.waitForFunction(([key,id])=>JSON.parse(localStorage.getItem(key))?.cards[id]?.status==='correct',[GUEST_PROGRESS_KEY,secondId]);
    const both=await read(first,GUEST_PROGRESS_KEY);
    assert.equal(both.cards[firstId].bookmarked,true);
    assert.equal(both.cards[secondId].status,'correct');
    await first.reload();
    await waitPressed(first,'bookmark-button',true);
    await waitCount(first,1);
    await blockProgressWrite(first,GUEST_PROGRESS_KEY);
    await first.locator('#mark-incorrect-button').click();
    await waitPressed(first,'mark-incorrect-button',true);
    await first.locator('#tools-button [data-progress-unsaved]').waitFor();
    assert.equal((await read(first,GUEST_PROGRESS_KEY)).cards[firstId].status,undefined);
    await first.evaluate(()=>window.restoreProgressWrite());
    await first.locator('#tools-button').click();
    await first.locator('#guest-progress-retry').click();
    await first.locator('#guest-progress-retry').waitFor({state:'hidden'});
    await first.keyboard.press('Escape');
    await first.reload();
    await waitPressed(first,'mark-incorrect-button',true);
    await waitPressed(second,'mark-correct-button',true);
    assert.equal((await read(first,GUEST_PROGRESS_KEY)).cards[secondId].status,'correct');
  }finally{await context.close();}
}

async function interruptedMigration(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  const guest={version:1,cards:{[secondId]:{status:'incorrect',lastReviewed:savedGrade.lastReviewed}}};
  const account={version:1,cards:{[firstId]:savedGrade}};
  const counts={'2026-01-01':1},backup='jp-study-unscoped-today-backup-v1';
  await context.addInitScript(({ownerKey,guestKey,reviewKey,account,guest,counts,backup})=>{
    if(!localStorage.getItem('migration-recovery-fixture')){
      localStorage.setItem('migration-recovery-fixture','blocked');
      localStorage.setItem(ownerKey,JSON.stringify('A'));
      localStorage.setItem(guestKey,JSON.stringify(guest));
      localStorage.setItem(reviewKey,JSON.stringify(account));
      localStorage.setItem('jp-study-sync-migration-A','merged');
      localStorage.setItem('jp-study-today',JSON.stringify(counts));
    }
    if(localStorage.getItem('migration-recovery-fixture')==='blocked'){
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key===backup){
          window.migrationBackupFailed=true;
          throw new DOMException('Simulated migration quota failure','QuotaExceededError');
        }
        return original.call(this,key,value);
      };
    }
  },{ownerKey:PROGRESS_OWNER_KEY,guestKey:GUEST_PROGRESS_KEY,reviewKey:REVIEW_STORAGE_KEY,account,guest,counts,backup});
  await mockAccounts(context,origin,{});
  try{
    const page=await openReview(context,origin);
    await page.waitForFunction(()=>window.migrationBackupFailed===true);
    await waitPressed(page,'mark-correct-button',false);
    assert.equal(await page.evaluate(()=>typeof window.testProgressUser),'undefined','no sign-in or upload while the migration is interrupted');
    await page.evaluate(()=>localStorage.setItem('migration-recovery-fixture','recover'));
    await page.reload();
    await page.waitForFunction(()=>typeof window.testProgressUser==='function');
    await page.evaluate(()=>window.testProgressUser('A'));
    await waitStatus(page,'synced');
    assert.deepEqual(Object.keys((await read(page,'progress-fixture-cloud')).A),[firstId]);
    assert.deepEqual((await read(page,'jp-study-sync-account-A')).progress,account);
    assert.deepEqual(await read(page,backup),counts);
    await page.evaluate(()=>window.testProgressUser(null));
    await waitPressed(page,'mark-correct-button',false);
    assert.deepEqual(await read(page,GUEST_PROGRESS_KEY),guest);
    await page.locator('#next-button').click();
    await waitPressed(page,'mark-incorrect-button',true);
  }finally{await context.close();}
}

async function accounts(browser,reverse){
  const context=await browser.newContext({serviceWorkers:'block'});
  const origin='https://progress-browser.test';
  await context.addInitScript(({ownerKey,guestKey,reviewKey,firstId,empty,savedGrade})=>{
    if(localStorage.getItem('progress-fixture-seeded'))return;
    localStorage.setItem('progress-fixture-seeded','1');
    localStorage.setItem(ownerKey,JSON.stringify('A'));
    localStorage.setItem(guestKey,JSON.stringify(empty));
    localStorage.setItem(reviewKey,JSON.stringify({version:1,cards:{[firstId]:savedGrade}}));
    const date=new Date();
    const day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    localStorage.setItem('jp-study-today',JSON.stringify({[day]:7}));
    localStorage.setItem('jp-study-sync-migration-A','merged');
    localStorage.setItem('jp-study-sync-migration-B','merged');
  },{ownerKey:PROGRESS_OWNER_KEY,guestKey:GUEST_PROGRESS_KEY,reviewKey:REVIEW_STORAGE_KEY,firstId,empty,savedGrade});
  await mockAccounts(context,origin,{
    A:{[firstId]:{schemaVersion:1,cardId:firstId,...savedGrade}},
    C:{[firstId]:{schemaVersion:1,cardId:firstId,status:'incorrect',bookmarked:true,lastReviewed:future,
      statusUpdatedAt:future,bookmarkUpdatedAt:future}}
  });
  try{
    const left=await openReview(context,origin),right=await openReview(context,origin);
    for(const page of [left,right]){
      await page.waitForFunction(()=>typeof window.testProgressUser==='function');
      await waitPressed(page,'bookmark-button',false);
      await waitCount(page,0);
      await page.evaluate(()=>window.testProgressUser('A'));
      await waitPressed(page,'bookmark-button',true);
    }
    await left.locator('#next-button').click();
    await waitCount(right,1);
    await waitGraded(right,0);
    for(const page of reverse?[right,left]:[left,right]){
      await page.evaluate(()=>window.testProgressUser(null));
      await waitPressed(page,'mark-correct-button',false);
      await waitCount(page,0);
      await waitGraded(page,0);
    }
    assert.deepEqual((await read(right,GUEST_PROGRESS_KEY)).cards,{});
    assert.deepEqual(Object.values(await read(right,'jp-study-unscoped-today-backup-v1')),[7]);
    await right.evaluate(()=>window.testProgressUser('B'));
    await waitPressed(right,'bookmark-button',false);
    await waitCount(right,0);
    if(!reverse)await blockProgressWrite(right,'jp-study-sync-account-B');
    await right.locator('#mark-incorrect-button').click();
    await waitPressed(right,'mark-incorrect-button',true);
    await waitGraded(right,1);
    if(!reverse){
      await waitStatus(right,'unsaved');
      await right.locator('#tools-button [data-progress-unsaved]').waitFor();
      await right.locator('#tools-button').click();
      await right.locator('#sync-now-button').click();
      await right.waitForFunction(()=>document.querySelector('#toast')?.textContent==='同步失敗，請重試。');
      assert.equal(await right.locator('#sync-status').getAttribute('data-state'),'unsaved');
      assert.equal((await read(right,'jp-study-sync-account-B'))?.progress.cards[firstId],undefined);
      await right.evaluate(()=>window.restoreProgressWrite());
      await right.locator('#sync-now-button').click();
      await waitStatus(right,'synced');
      await right.locator('#tools-button [data-progress-unsaved]').waitFor({state:'hidden'});
      assert.equal((await read(right,'progress-fixture-cloud')).B[firstId].status,'incorrect');
      assert.equal((await read(right,'jp-study-sync-account-B')).progress.cards[firstId].status,'incorrect');
      await right.reload();
      await right.waitForFunction(()=>typeof window.testProgressUser==='function');
      await waitPressed(right,'mark-incorrect-button',false);
      await right.evaluate(()=>window.testProgressUser('B'));
      await waitPressed(right,'mark-incorrect-button',true);
    }
    await right.locator('#next-button').click();
    await waitCount(right,1);
    await waitCount(left,0);
    await right.evaluate(()=>window.testProgressUser('A'));
    await waitCount(right,1);
    await waitGraded(right,0);
    await right.locator('#previous-button').click();
    await waitPressed(right,'mark-correct-button',true);
    assert.deepEqual((await read(right,GUEST_PROGRESS_KEY)).cards,{});
    if(!reverse){
      await right.clock.setFixedTime(new Date(skewTime));
      await right.evaluate(()=>window.testProgressUser('C'));
      await waitPressed(right,'mark-incorrect-button',true);
      await waitPressed(right,'bookmark-button',true);
      await right.locator('#mark-correct-button').click();
      await waitPressed(right,'mark-correct-button',true);
      await right.locator('#bookmark-button').click();
      await waitPressed(right,'bookmark-button',false);
      await retryAccount(right);
      const revised=(await read(right,'progress-fixture-cloud')).C[firstId];
      assert.equal(revised.status,'correct');
      assert.equal(revised.bookmarked,false);
      assert.equal(revised.lastReviewed,skewTime);
      assert.ok(Date.parse(revised.statusUpdatedAt)>Date.parse(future));
      assert.ok(Date.parse(revised.bookmarkUpdatedAt)>Date.parse(future));
      right.once('dialog',dialog=>dialog.accept());
      await right.locator('#reset-review-progress').click();
      await waitPressed(right,'mark-correct-button',false);
      await retryAccount(right);
      const reset=(await read(right,'progress-fixture-cloud')).C[firstId];
      assert.equal(reset.status,null);
      assert.equal(reset.bookmarked,false);
      assert.ok(Date.parse(reset.statusUpdatedAt)>Date.parse(revised.statusUpdatedAt));
    }
  }finally{await context.close();}
}

try{
  const engines=process.env.PROGRESS_WEBKIT==='1'?['chromium','webkit']:['chromium'];
  for(const engine of engines){
    const browser=await playwright[engine].launch({headless:true});
    try{
      await recoveredSignIn(browser);
      await recoveredSignIn(browser,{whileLoading:true});
      await healthyGuestStartup(browser);
      await interruptedMigration(browser);
      await guests(browser);
      await damagedGuestProgress(browser);
      await missingGuestProgress(browser);
      await foregroundAcrossDevices(browser);
      await initialCloudRetry(browser,'focus');
      await initialCloudRetry(browser,'online');
      await deferredCloudRetry(browser);
      await accounts(browser,false);
      await accounts(browser,true);
      console.log(`${engine}: missing and damaged guest recovery, foreground and online cloud retries, deferred migration, device progress, scoped counts, sign-in notices, two-tab isolation, quota and future revisions passed.`);
    }finally{await browser.close();}
  }
}finally{await new Promise(resolve=>server.close(resolve));}
