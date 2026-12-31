const goal = (id, stage, check, evidence) => ({ id, stage, check, evidence });

const goals = {
  'y4-intermediate-1-l05': [
    goal('destination', 0, '說出要去市立圖書館，再問路。車站是你現在出發的地方。', 'l05-d06'),
    goal('stranger', 0, '對陌生路人用禮貌問句，例如先打招呼，再用「どう行ったらいいでしょうか」問路。', 'l05-d06'),
    goal('turns', 1, '覆述兩次轉彎。過橋後向左，到了郵局轉角才向右。', 'l05-d10'),
    goal('retell', 2, '向朋友按相同次序交代橋、郵局及兩個方向，可以用較自然的朋友口吻。', 'l05-d14')
  ],
  'y4-intermediate-1-l06': [
    goal('request', 0, '交代商務日語如何幫助工作，再用「～させていただきたい」等禮貌說法向上司提出申請。', 'l06-d11'),
    goal('funding', 1, '承接上司的半額補助條件，交代何時提交申請。', 'l06-d16'),
    goal('handover', 1, '提出具體交接安排，說明何時交接或由誰接手。', 'l06-d14'),
    goal('retell', 2, '向同事分開說明交接、半額補助和提交文件，保留會影響同事的時間。', 'l06-d15')
  ],
  'y4-intermediate-1-l07': [
    goal('accept', 0, '明確答應陶藝班，覆述一點半在車站前集合，再表達期待。', 'l07-d06'),
    goal('decline', 1, '先感謝學長邀請，再交代要準備星期一的發表，清楚婉拒晚上聚餐。', 'l07-d18'),
    goal('retell', 2, '轉述時分開兩項邀請，保留陶藝班的集合時間與地點，說明你為何不能出席聚餐。', 'l07-d16')
  ],
  'y4-intermediate-1-l08': [
    goal('identification', 0, '提供姓名和年齡，並把黃上衣和黑長褲說清楚。', 'l08-d05'),
    goal('uncertainty', 1, '把灰色背包說成記憶中的線索。可用「確か」「～と思います」等說法。', 'l08-d11'),
    goal('language', 1, '說明表弟不懂日語，再禮貌請職員加用中文廣播。', 'l08-d14'),
    goal('retell', 2, '向下一位職員分開說明已確認的衣着、未確認的背包顏色和廣播語言。', 'l08-d12')
  ],
  'y4-intermediate-1-l09': [
    goal('needs', 0, '告訴店員你需要手寫查字和足夠例句，再問兩款的差異。', 'l09-d08'),
    goal('choice', 1, '選有手寫及較多例句的 B 款。辭典數量較少，但不影響你的主要用途。', 'l09-d11'),
    goal('confirm', 1, '向店員禮貌查問尚未知道的購買條件，如價錢或保養。', 'l09-d12'),
    goal('retell', 2, '向朋友說清楚少了甚麼、保留了甚麼，以及你的例句或查字需求。', 'l09-d13')
  ],
  'y4-intermediate-1-l10': [
    goal('explain', 0, '先平靜問對方怎樣判斷，再交代你的行李在車站寄存，並提到收據。', 'l10-d12'),
    goal('resolve', 1, '接受道歉，提出一起核對行李牌，避免在欠缺證據時指認別人。', 'l10-d16'),
    goal('retell', 2, '向負責人分開交代顏色造成的猜測、寄存反證和核對行李牌的下一步。', 'l10-d13')
  ],
  'y4-intermediate-1-l11': [
    goal('season', 0, '按八月可以出遊及想看自然景色提出地點。把北海道的冬季看點留在另一個季節。', 'l11-d08'),
    goal('budget', 1, '提出一個合預算的做法，說清套裝包括甚麼，以及餘下時間怎樣安排。', 'l11-d12'),
    goal('retell', 2, '用建議語氣整理八月地點、冬季選擇及控制預算的方法。', 'l11-d10')
  ],
  'y4-intermediate-1-l12': [
    goal('apology', 0, '先就孩子被吵醒道歉。用「～ものですから」等說法簡短解釋，仍然承認造成困擾。', 'l12-d10'),
    goal('deadline', 1, '說清對方要在九點半前洗完，並提出你可做到的最遲完成時間。', 'l12-d15'),
    goal('alternative', 1, '說出加班時改在何時洗，最後以禮貌問句確認對方接受。', 'l12-d16'),
    goal('retell', 2, '向室友交代最遲完成時間及加班時的做法。「洗完」指結束，並非開始。', 'l12-d18')
  ]
};

export function speakingGoals(key) {
  return Object.hasOwn(goals, key) ? goals[key] : [];
}

// Match a direction stated as a turn instruction, including the abbreviated
// form learners use when checking a route. A landmark off to one side is not a turn.
const turnEnding = '(?:(?:に|へ)(?:曲が(?:って(?:ください)?|ります|る(?:ん)?(?:です(?:ね)?)?)|進(?:んで(?:ください)?|みます|む)|行(?:って(?:ください)?|きます|く))?|です(?:ね|よ)?|ね)?';
const direction = (landmark, side) => new RegExp(`${landmark}[、,]*${side}${turnEnding}(?=[、,。.!?！？→]|$)`, 'u');
const bridgeRight = direction('橋(?:を渡(?:って|ったら|ると)|の先(?:で)?|を)', '右');
const postLeft = direction('郵便局(?:の(?:角|前)(?:で|を)?|を)', '左');
const negatedDirection = /曲がら(?:ない|ず)|曲がりません|行か(?:ない|ず)|行きません|進ま(?:ない|ず)|進みません|右(?:じゃ|では)ない|左(?:じゃ|では)ない/u;
const reversedDirection = text => {
  const phrase = text.replace(/\s+/gu, '');
  return !negatedDirection.test(phrase) && (bridgeRight.test(phrase) || postLeft.test(phrase));
};
const payVerb = '(?:払って|支払って|出して|負担して|補助して|支給して)';
const casualFundingRequest = new RegExp(`(?:^|[。、])(?:会社(?:が|は|で)|会社のほうで)(?:受講料を)?${payVerb}(?:よ|よね)(?=$|[。!?！？])`, 'u');
const fullFunding = new RegExp(`(?:^|[。、.!?！？]|(?:会社が|会社で|費用は|受講料は))全額(?:` +
  `(?:の補助|の支給|負担)?(?:で|を)(?:お願い(?:します|いたします)|申請します)|` +
  `を?${payVerb}(?:ください|いただけますか|もらえますか|いただきたい(?:です)?))(?=$|[。、.!?！？])`, 'gu');
const halfFunding = /(?:半額|半分)(?:の補助)?で(?:お願い(?:します|いたします)|結構です|大丈夫です)/u;
const stillRequestingFullFunding = text => {
  const compact = text.replace(/\s+/gu, '');
  const requests = [...compact.matchAll(fullFunding)];
  const last = requests.at(-1);
  if (!last) return false;
  const after = compact.slice(last.index + last[0].length);
  return !/^[。、]*と(?:言|頼|思|伝|聞)/u.test(after) && !halfFunding.test(after);
};
const uncertainty = /たしか|確か|と思[いうっ]|かもしれ|ような|記憶|はっきり|自信/u;
const checks = {
  'y4-intermediate-1-l05': [
    ['destination', 0, /^(?:すみません[、。\s]*)?駅(?:は|って)?[、\s]*どこ(?:ですか|にありますか)?[？?。]?$/u,
      '你的問句指向車站。今次你已出站，要問的是怎樣到市立圖書館。'],
    ['stranger', 0, /^(?:すみません[、。\s]*)?(?:駅|市立図書館|図書館)(?:は|って)?[、\s]*どこ[？?。]?$/u,
      '「～どこ？」是較隨意的短問句。今次對方是陌生路人，可先打招呼，再用完整的禮貌問句請對方指路。'],
    ['turns', 1, reversedDirection, '你的說法有方向不符。對方說的是過橋向左、郵局轉角向右。'],
    ['retell', 2, reversedDirection, '覆述時要保留兩個地標的方向。過橋後向左，郵局轉角向右。']
  ],
  'y4-intermediate-1-l06': [
    ['request', 0, text => casualFundingRequest.test(text.replace(/\s+/gu, '')),
      '「払ってよ」這類說法像在催促熟人。向上司申請時，先交代進修怎樣幫助工作，再用「受講料を補助していただけないでしょうか」禮貌提出請求。'],
    ['funding', 1, stillRequestingFullFunding,
      '你仍在請公司付全額。上司只提出半額補助，可先用「半額の補助でお願いします」確認，再交代何時提交申請。']
  ],
  'y4-intermediate-1-l07': [
    ['decline', 1, /(?:夜の)?食事会に(?:も)?(?:行きます|参加します)[。！!]?$/u, '你答應出席聚餐。今次晚上要準備星期一的發表，需要婉拒晚上這項邀請。']
  ],
  'y4-intermediate-1-l08': [
    ['uncertainty', 1, text => /(?:リュック(?:の色)?(?:は|が))?灰色(?:です|でした)[。！!]?$/u.test(text) && !uncertainty.test(text),
      '你的句尾把灰色說成已確認。這個情境只憑記憶，可改用「～だったと思います」。']
  ],
  'y4-intermediate-1-l09': [
    ['choice', 1, /^(?:では[、,\s]*)?A(?:のほう|の方)?(?:にします|を買います|を選びます)[。！!]?$/u, '你選了 A。按店員給的資料，A 不能手寫查字，兩項需求都符合的是 B。']
  ],
  'y4-intermediate-1-l10': [
    ['explain', 0, /^(?:廊下の|廊下にある)(?:黒い)?(?:荷物|スーツケース)は(?:私|わたし)のです[。！!]?$/u,
      '你確認走廊上的行李是自己的。情境中你的行李已寄存在車站，可用寄存和收據作反證。']
  ],
  'y4-intermediate-1-l11': [
    ['season', 0, /^八月(?:は|なら|に)北海道で(?:流氷|雪祭り|雪まつり)(?:が見られます|を見ましょう|が見えます)[。！!]?$/u,
      '你把雪祭或流冰放入八月行程。課文把它們作為冬季的建議。']
  ],
  'y4-intermediate-1-l12': [
    ['deadline', 1, /(?:九|9)時半から洗濯(?:します|を始めます)[。！!]?$/u, '你說九點半才開始洗。對方希望在九點半前已經洗完。'],
    ['deadline', 1, /(?:十|10)時(?:ごろ)?までに(?:洗濯(?:を)?)?終(?:えます|わります|わらせます)[。！!]?$/u, '你提出十點前洗完。這次情境的住戶要求較早，希望九點半前已完成。']
  ]
};

export function speakingAdvice(key, drafts) {
  const advice = new Map();
  for (const [id, stage, match, message] of Object.hasOwn(checks, key) ? checks[key] : []) {
    const draft = (drafts[stage] || '').normalize('NFKC').trim();
    if (!draft || /[「」『』“”‘’"']|ではなく|じゃなく|と言(?:い|っ)|と思(?:った|っていた)/u.test(draft)) continue;
    if (typeof match === 'function' ? match(draft) : match.test(draft)) advice.set(id, message);
  }
  return advice;
}
