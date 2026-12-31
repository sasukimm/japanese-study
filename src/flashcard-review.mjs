export const REVIEW_FILTERS=['all','incorrect','correct','bookmarked'];
export const REVIEW_STORAGE_VERSION=1;
export const reviewClock=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:undefined;

export function reviewFieldClocks(record){
  const status=reviewClock(record.statusUpdatedAt),bookmark=reviewClock(record.bookmarkUpdatedAt);
  if(status||bookmark)return {status,bookmark};
  const legacy=reviewClock(record.lastReviewed);
  return {status:legacy,bookmark:legacy};
}

function nextClock(requested,previous){
  const next=Date.parse(requested),last=Date.parse(previous);
  return Number.isFinite(last)&&next<=last?new Date(last+1).toISOString():requested;
}
function superseded(requested,previous,observed,field){
  const clock=reviewFieldClocks(previous)[field];
  const requestedTime=Date.parse(requested),storedTime=Date.parse(clock);
  if(!Number.isFinite(storedTime)||requestedTime>storedTime)return false;
  if(!observed)return requestedTime<storedTime;
  const value=field==='status'?'status':'bookmarked';
  return reviewFieldClocks(observed)[field]!==clock||observed[value]!==previous[value];
}

export function reviewKeyFor(item){
  if(item?.id)return String(item.id);
  return [item?.schoolYear,item?.book,item?.lesson,item?.type,item?.kana||item?.pattern||item?.kanji].map(value=>String(value??'')).join('::');
}

export function normalizeReviewProgress(value){
  const cards=value&&typeof value==='object'&&!Array.isArray(value)&&value.cards&&typeof value.cards==='object'&&!Array.isArray(value.cards)?value.cards:{};
  const normalized=[];
  for(const [key,record] of Object.entries(cards)){
    if(!record||typeof record!=='object'||Array.isArray(record))continue;
    const status=['correct','incorrect'].includes(record.status)?record.status:null;
    const bookmarked=record.bookmarked===true;
    const {lastReviewed}=record;
    const statusUpdatedAt=reviewClock(record.statusUpdatedAt),bookmarkUpdatedAt=reviewClock(record.bookmarkUpdatedAt);
    if(status||bookmarked||typeof lastReviewed==='string'||statusUpdatedAt||bookmarkUpdatedAt)normalized.push([key,{
      ...(status?{status}:{}),...(bookmarked?{bookmarked:true}:{}),
      ...(typeof lastReviewed==='string'?{lastReviewed}:{}),
      ...(statusUpdatedAt?{statusUpdatedAt}:{}),...(bookmarkUpdatedAt?{bookmarkUpdatedAt}:{})
    }]);
  }
  return {version:REVIEW_STORAGE_VERSION,cards:Object.fromEntries(normalized)};
}

export function reviewRecordFor(progress,item){return progress.cards[reviewKeyFor(item)]||{};}

export function setReviewStatus(progress,item,status,timestamp=new Date().toISOString(),observed){
  if(!['correct','incorrect'].includes(status))throw new Error('Review status must be correct or incorrect');
  const key=reviewKeyFor(item),previous=reviewRecordFor(progress,item);
  const clocks=reviewFieldClocks(previous);
  if(superseded(timestamp,previous,observed,'status'))return progress;
  const stamp=nextClock(timestamp,clocks.status);
  return {version:REVIEW_STORAGE_VERSION,cards:{...progress.cards,[key]:{
    ...previous,status,lastReviewed:timestamp,statusUpdatedAt:stamp,
    ...(clocks.bookmark?{bookmarkUpdatedAt:clocks.bookmark}:{})
  }}};
}

export function toggleReviewBookmark(progress,item,timestamp=new Date().toISOString(),observed){
  const key=reviewKeyFor(item),previous=reviewRecordFor(progress,item),bookmarked=!previous.bookmarked;
  const clocks=reviewFieldClocks(previous);
  if(superseded(timestamp,previous,observed,'bookmark'))return progress;
  const next={...previous,...(bookmarked?{bookmarked:true}:{}),
    ...(clocks.status?{statusUpdatedAt:clocks.status}:{}),bookmarkUpdatedAt:nextClock(timestamp,clocks.bookmark)};
  if(!bookmarked)delete next.bookmarked;
  return {version:REVIEW_STORAGE_VERSION,cards:{...progress.cards,[key]:next}};
}

export function filterReviewDeck(items,progress,filter='all'){
  if(!REVIEW_FILTERS.includes(filter))return [...items];
  return items.filter(item=>{
    const record=reviewRecordFor(progress,item);
    if(filter==='all')return true;
    if(filter==='bookmarked')return record.bookmarked===true;
    return record.status===filter;
  });
}

export function reviewCounts(items,progress){
  return items.reduce((counts,item)=>{
    const record=reviewRecordFor(progress,item);
    counts.all++;
    if(record.status==='incorrect')counts.incorrect++;
    if(record.status==='correct')counts.correct++;
    if(record.bookmarked)counts.bookmarked++;
    return counts;
  },{all:0,incorrect:0,correct:0,bookmarked:0});
}

export function resetReviewStatuses(progress,items,timestamp=new Date().toISOString(),observed){
  const cards={...progress.cards};
  for(const key of new Set(items.map(reviewKeyFor))){
    const record=cards[key]||{},clocks=reviewFieldClocks(record);
    if(superseded(timestamp,record,observed?(observed.cards[key]||{}):undefined,'status'))continue;
    const stamp=nextClock(timestamp,clocks.status);
    cards[key]={...(record.bookmarked?{bookmarked:true}:{}),lastReviewed:timestamp,statusUpdatedAt:stamp,
      ...(clocks.bookmark?{bookmarkUpdatedAt:clocks.bookmark}:{})};
  }
  return {version:REVIEW_STORAGE_VERSION,cards};
}

export function shuffledSequence(items,random=Math.random){
  const sequence=[...items];
  for(let index=sequence.length-1;index>0;index--){
    const target=Math.floor(random()*(index+1));
    [sequence[index],sequence[target]]=[sequence[target],sequence[index]];
  }
  if(sequence.length>1&&sequence.every((item,index)=>reviewKeyFor(item)===reviewKeyFor(items[index])))[sequence[0],sequence[1]]=[sequence[1],sequence[0]];
  return sequence;
}

export function sequenceForReviewMode(items,mode='sequential',random=Math.random){
  return mode==='random'?shuffledSequence(items,random):[...items];
}
