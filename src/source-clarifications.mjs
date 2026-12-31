export const sourceClarificationLabel = 'AI 補充說明 · 校訂';

const spellings = {
  'y1-l02-v046': {
    field: 'kana',
    original: '[どうも」ありがとう ［ございます]。',
    corrected: '[どうも]ありがとう[ございます]。',
    speech: 'どうもありがとうございます。',
    explanation: '「どうも」加強謝意。「ございます」令說法更有禮貌，較隨意的會話也可說「どうもありがとう」或「ありがとう」。'
  },
  'y1-l02-v047': {
    original: 'こちらこそ [どうぞ」よろしく [お願いします]。',
    corrected: 'こちらこそ[どうぞ]よろしく[お願いします]。',
    reading: { original: 'こちらこそ [どうぞ」よろしく [おねがいします]。', corrected: 'こちらこそ[どうぞ]よろしく[おねがいします]。' },
    speech: 'こちらこそ、どうぞよろしくおねがいします。',
    explanation: '「こちらこそ」用來回應對方的問候。「どうぞ」可省略。較隨意的會話亦可省略「お願いします」。'
  },
  'y1-l05-v060': {
    field: 'kana',
    original: '[どうも」ありがとう ございました。',
    corrected: '[どうも]ありがとうございました。',
    speech: 'どうもありがとうございました。',
    explanation: '對已經做完的事情道謝，可說「ありがとうございました」。「どうも」用來加強謝意。'
  },
  'y1-l06-v051': {
    field: 'kana',
    original: 'じゃ、また [あした]。',
    corrected: 'じゃ、またあした。',
    speech: 'じゃ、またあした。',
    explanation: '「明天見」要說「あした」。只說「じゃ、また」時，意思是「那麼，下次見」。'
  },
  'y1-l08-v009': {
    original: '[お」仕事',
    corrected: '[お]仕事',
    explanation: '方括號內的「お」可省略，詞形為「仕事」或「お仕事」。'
  },
  'y1-l11-v057': {
    original: 'ちょっと [郵便局] まで。',
    corrected: 'ちょっと郵便局まで。',
    reading: { original: 'ちょっと [ゆうびんきょく] まで。', corrected: 'ちょっとゆうびんきょくまで。' },
    meaning: { original: '我去一下(郵局)。', corrected: '我去一下郵局。' },
    speech: 'ちょっとゆうびんきょくまで。',
    explanation: '「ちょっと～まで」可用來說明短暫外出的目的地。把「郵便局」換成另一個地方，例如「ちょっとコンビニまで」。'
  },
  'y2-l40-v033': {
    original: '[－] 便',
    corrected: '～便',
    reading: { original: '[－] びん', corrected: '～びん' },
    speech: 'だいにびん',
    explanation: '「～便」可接航班的班次，例如「第２便（だいにびん）」。'
  },
  'y4-l9-v075': {
    original: '［お］お年寄り',
    corrected: '［お］年寄り',
    speech: 'おとしより',
    explanation: '前面的「お」可省略，常見詞形是「年寄り」和「お年寄り」。'
  },
  'y4-l11-v031': {
    original: '［電話が～］',
    corrected: 'つながる［電話が～］',
    speech: 'でんわがつながる',
    explanation: '這裏的動詞是「つながる」，常用於「電話がつながる」。'
  },
  'y4-l11-v065': {
    original: '［費用を～］',
    corrected: 'かける［費用を～］',
    speech: 'ひようをかける',
    explanation: '這裏的動詞是「かける」，用於「費用をかける」時表示花費。'
  },
  'y4-l12-v025': {
    original: '［迷惑を～］',
    corrected: 'かける［迷惑を～］',
    speech: 'めいわくをかける',
    explanation: '這裏的動詞是「かける」，用於「迷惑をかける」時表示給別人添麻煩。'
  }
};

const categories = {
  'y4-l12-v027': {
    original: '名詞 Ⅱ 自',
    corrected: '動詞Ⅱ・自動詞',
    explanation: '「乗り遅れる」是第二類（一段）自動詞。未趕上的交通工具用「に」標示，例如「電車に乗り遅れる」。'
  }
};

const editorialNotes = {
  'y4-l12-v027': ['來源異常：學校 PDF 的品詞欄原文印作「名詞 Ⅱ 自」。App 按來源保留，不自行改成動詞。'],
  'y4-l12-g008': [
    '來源異常：學校 PDF 標題原文印作「どちらかというば、～ほうだ」；正文則使用「どちらかといえば」。App 的 pattern 按標題原文保留。',
    '來源保留：例④原文為「食事ながらお酒を飲みますか。」；不要自行改寫。'
  ]
};

const patterns = {
  'y4-l10-g005': {
    original: 'はずが/はない',
    corrected: 'はずがない／はずはない'
  },
  'y4-l12-g008': {
    original: 'どちらかというば、～ほうだ',
    corrected: 'どちらかといえば、～ほうだ'
  }
};

const exampleEdits = {
  'y4-l7-g003': [{
    ja: 'ミラーさんがあんなに歌がうまいなんて、知りませんでした。',
    zh: ['我還不知道米勒先生唱歌唱的那麼好。', '原來米勒先生唱得那麼好，我之前真不知道！'],
    explanation: '「なんて」帶出得知這件事時的驚訝。「知りませんでした」表示知道之前並不知情。'
  }],
  'y3-l1-g002': [{
    ja: '田中さんはホテルのような病院に入院している。',
    zh: ['田中先生住在像酒店的醫院裡。', '田中先生正在一間像酒店一樣的醫院住院。'],
    explanation: '「入院している」表示目前仍在住院。'
  }, {
    ja: '田中さんが入院している病院はホテルのようにきれいだ。',
    zh: ['田中先生住的醫院像酒店一樣漂亮。', '田中先生住院的那間醫院像酒店一樣漂亮。'],
    explanation: '「入院している」表示目前仍在住院。'
  }],
  'y3-l49-g002': [{
    ja: '5) 先生は研究室にいらっしゃいますか。\n…いらっしゃらないと思います。',
    zh: ['老師在研究室媽？\n…我想他應該不在。', '老師在研究室嗎？\n…我想他應該不在。']
  }],
  'y4-l6-g003': [
    {
      ja: '弟はいつもコンピューターゲームーをしてばかりいる。',
      replaceJa: ['ゲームー', 'ゲーム']
    },
    {
      ja: '弟はいつもコンピューターゲームーばかりしている。',
      replaceJa: ['ゲームー', 'ゲーム']
    }
  ],
  'y4-l6-g004': [{
    ja: '今日のテストは「難しい」とか「問題が多すぎる」とか思った学生が多いようです。',
    zh: ['我想瘦下來。怎麼辦才好呢？…可以每天游泳、慢跑之類的。', '似乎有不少學生覺得今天的測驗「很難」或「題目太多」等等。'],
    explanation: '原譯提到的減肥、游泳和慢跑，是下一個例句的內容。'
  }],
  'y4-l6-g007': [{
    ja: '新聞にこんなことが書いてあった。最近の日本人は家族みんなで休日にコンピューターゲームーを楽しむそうだ。',
    replaceJa: ['ゲームー', 'ゲーム']
  }],
  'y4-l10-g005': [{
    ja: '階段の前に1週間から赤い自転車が置いてある。ワットさんが赤い自転車を持っているが、今修理に出してある。だからこの自転車はワットさんの自転車のはずがない。',
    replaceJa: ['1週間から', '1週間前から']
  }],
  'y4-l11-g004': [{
    ja: '春らしい色のバックですね。',
    replaceJa: ['バック', 'バッグ']
  }],
  'y4-l12-g008': [
    {
      ja: 'この町はわたしの国ではどちらかと言えば、にぎやかなほうです。',
      zh: ['在我們國家，這條街還算是熱鬧的。', '在我們國家，這個城鎮算是比較熱鬧的。'],
      explanation: '「町」在這句指和國內其他地方相比的城鎮。'
    },
    {
      ja: '食事ながらお酒を飲みますか。…そうですね。いつもではありませんが、どちらかと言えば、飲むほうですね。',
      replaceJa: ['食事ながら', '食事をしながら'],
      zh: ['你是邊吃飯邊喝酒嗎？…嗯，也不總是這樣，但我也算得上是能喝的。', '你吃飯時會喝酒嗎？…嗯，雖然不是每次都喝，但算是比較常喝的。'],
      explanation: '「飲むほう」指吃飯時比較常喝酒。'
    }
  ]
};

const noteEdits = {
  'y4-l11-g005': {
    original: '參考「Nらしい（比喻、舉例）」：春らしい色のバックですね。',
    corrected: '參考「Nらしい（比喻、舉例）」：春らしい色のバッグですね。'
  },
  'y4-l12-g007': {
    original: '參考「…ようだ（從某狀態得出的判斷）」：隣の部屋にだれかいるようです。（→『みんなの日本語中級 I』第47課）',
    corrected: '參考「…ようだ（從情況作出判斷）」：隣の部屋にだれかいるようです。',
    reference: { href: '#/lesson/y3-beginner-2-l47/grammar?item=y3-l47-g002', label: '初級 II 第 47 課「～ようです」' }
  }
};

export function sourceSpellingClarification(item) {
  const clarification = spellings[item?.id];
  if (!clarification || clarification.original !== item[clarification.field || 'kanji']) return undefined;
  if (clarification.reading && clarification.reading.original !== item.kana) return undefined;
  return clarification;
}

export function sourceSpelling(item) {
  return sourceSpellingClarification(item)?.corrected || item?.kanji;
}

export function sourceReading(item) {
  const clarification = sourceSpellingClarification(item);
  return clarification?.reading?.corrected || (clarification?.field === 'kana' ? clarification.corrected : item?.kana);
}

export function sourcePronunciation(item) {
  return sourceSpellingClarification(item)?.speech;
}

export function sourceMeaningClarification(item) {
  const clarification = sourceSpellingClarification(item)?.meaning;
  return clarification?.original === item?.meaningZh ? clarification : undefined;
}

export function sourceMeaning(item) {
  return sourceMeaningClarification(item)?.corrected || item?.meaningZh;
}

export function sourcePatternClarification(item) {
  const clarification = patterns[item?.id];
  return clarification?.original === item?.pattern ? clarification : undefined;
}

export function sourcePattern(item) {
  return sourcePatternClarification(item)?.corrected || item?.pattern;
}

export function sourceCategoryClarification(item) {
  const clarification = categories[item?.id];
  return clarification?.original === item?.category ? clarification : undefined;
}

export function sourceCategory(item) {
  return sourceCategoryClarification(item)?.corrected || item?.category;
}

export function sourceEditorialNotes(item) {
  const hidden = editorialNotes[item?.id] || [];
  const notes = Array.isArray(item?.notes) ? item.notes : [item?.notes];
  return notes.filter(note => hidden.includes(note));
}

export function visibleSourceNotes(item) {
  const hidden = editorialNotes[item?.id];
  if (!hidden) return item?.notes;
  if (Array.isArray(item.notes)) {
    const notes = item.notes.filter(note => !hidden.includes(note));
    return notes.length ? notes : undefined;
  }
  return hidden.includes(item.notes) ? undefined : item.notes;
}

export function sourceExampleClarification(itemOrId, example) {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
  const spelling = spellings[id];
  if (spelling?.meaning && example?.ja === spelling.original && example.zh === spelling.meaning.original) {
    return { ja:spelling, zh:spelling.meaning, explanation:spelling.explanation };
  }
  const edit = exampleEdits[id]?.find(candidate => candidate.ja === example?.ja);
  if (!edit) return undefined;
  const ja = edit.replaceJa ? { original: edit.ja, corrected: edit.ja.replace(...edit.replaceJa) } : undefined;
  const zh = edit.zh?.includes(example.zh) ? { original: edit.zh[0], corrected: edit.zh[1] } : undefined;
  return ja || zh ? { ja, zh, explanation: zh ? edit.explanation : undefined } : undefined;
}

export function clarifiedSourceExample(itemOrId, example) {
  const clarification = sourceExampleClarification(itemOrId, example);
  return clarification ? {
    ...example,
    ja: clarification.ja?.corrected ?? example.ja,
    zh: clarification.zh?.corrected ?? example.zh
  } : example;
}

export function sourceNoteClarification(item, note) {
  const clarification = noteEdits[item?.id];
  return clarification?.original === note ? clarification : undefined;
}

export function sourceClarificationSearchText(item) {
  const examples = (exampleEdits[item.id] || []).flatMap(edit => [
    edit.replaceJa ? edit.ja.replace(...edit.replaceJa) : undefined,
    edit.zh?.[1]
  ]);
  const note = noteEdits[item.id];
  const spelling = sourceSpellingClarification(item);
  return [sourcePatternClarification(item)?.corrected, sourceCategoryClarification(item)?.corrected,
    spelling?.corrected, spelling?.reading?.corrected, spelling?.speech, sourceMeaningClarification(item)?.corrected,
    note?.corrected, note?.reference?.label, ...examples]
    .filter(Boolean).join(' ');
}

const questionTranslationSources = {
  'y3-beginner-2-l49': 'y3-l49-g002',
  'y4-intermediate-1-l06': 'y4-l6-g004',
  'y4-intermediate-1-l12': 'y4-l12-g008'
};

export function questionOptionText(question, option) {
  const spelling = spellings[question.sourceId];
  if (spelling && option?.text === spelling.original) return spelling.corrected;
  const meaning = question.lessonKey === 'y1-beginner-1-l11' && spellings['y1-l11-v057'].meaning;
  if (meaning && option?.text === meaning.original) return meaning.corrected;
  const sourceId = questionTranslationSources[question.lessonKey];
  const edit = exampleEdits[sourceId]?.find(candidate => candidate.zh?.[0] === option?.text);
  return edit?.zh?.[1] ?? option?.text;
}

export function questionPromptText(question) {
  const pattern = patterns[question.sourceId] || spellings[question.sourceId];
  const example = sourceExampleClarification(question.exampleSourceId, question.example)?.ja;
  let prompt = question.prompt;
  if (pattern) prompt = prompt.replace(pattern.original, pattern.corrected);
  if (example) prompt = prompt.replace(example.original, example.corrected);
  return prompt;
}

export function questionExplanationText(question) {
  // This legacy explanation already appears with the example correction.
  if (question.sourceId === 'y4-l12-g008' && sourceExampleClarification(question.exampleSourceId, question.example)?.ja) return '';
  const pattern = patterns[question.sourceId] || spellings[question.sourceId];
  let explanation = question.explanationZh || '';
  if (pattern) explanation = explanation.replace(pattern.original, pattern.corrected);
  if (pattern?.meaning) {
    explanation = explanation.replace(pattern.meaning.original, pattern.meaning.corrected);
    if (pattern.reading) explanation = explanation.replace(pattern.reading.original, pattern.reading.corrected);
  }
  return explanation;
}
