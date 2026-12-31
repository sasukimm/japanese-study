// Keep published readings and saved paragraph answers intact. These overlays
// apply to the text learners see and hear, and preserve the published wording.
const revisions = {
  'y4-intermediate-1-l05': {
    paragraph: {
      index: 1,
      ja: ['反対側に焼き鳥屋の赤い看板が見えた。', 'すぐ隣に焼き鳥屋の赤い看板が見えた。'],
      zh: ['我看見對面有串燒店的紅色招牌。', '我看見旁邊有烤雞串店的紅色招牌。'],
      tokens: ['反対', 2, ['すぐ', { text: '隣', reading: 'となり' }]]
    },
    explanation: '烤雞串店在「我」所在的一側，遙在馬路對面的便利店前。'
  },
  'y4-intermediate-1-l06': {
    title: ['会議の前の五分', '友人と五分間の練習'],
    titleTokens: [{ text: '友人', reading: 'ゆうじん' }, 'と', { text: '五分間', reading: 'ごふんかん' }, 'の', { text: '練習', reading: 'れんしゅう' }],
    paragraph: {
      index: 1,
      ja: ['受付の店員さんが', '受付の人が'],
      tokens: ['店員', 2, [{ text: '人', reading: 'ひと' }, 'が「']]
    },
    explanation: '短文寫的是作者與朋友每次見面練習五分鐘，第二段的說話者是研討會的接待人員。'
  }
};

export function readingDisplay(data) {
  const revision = revisions[data?.key];
  if (!revision) return data;
  const { paragraph, title, titleTokens, explanation } = revision;
  const original = data.paragraphs?.[paragraph.index];
  if (!original?.ja?.includes(paragraph.ja[0]) || title && data.title !== title[0]
      || paragraph.zh && !original.zh.includes(paragraph.zh[0])) return data;

  const tokens = Array.isArray(original.tokens) ? [...original.tokens] : undefined;
  if (tokens) {
    const [first, length, replacement] = paragraph.tokens;
    const start = tokens.findIndex(token => token?.text === first);
    if (start >= 0) tokens.splice(start, length, ...replacement);
  }
  const ja = original.ja.replace(...paragraph.ja);
  const zh = paragraph.zh ? original.zh.replace(...paragraph.zh) : original.zh;
  const correctedTokens = tokens?.map(token => typeof token === 'string' ? token : token.text).join('') === ja ? tokens : undefined;
  const paragraphs = [...data.paragraphs];
  paragraphs[paragraph.index] = { ...original, ja, zh, tokens: correctedTokens };
  return {
    ...data,
    ...(title ? { title: title[1], titleTokens } : {}),
    paragraphs,
    correction: {
      label: 'App 原創內容 · 校訂',
      originalLabel: '查看修訂前的 App 內容',
      ...(title ? { title: title[0] } : {}),
      index: paragraph.index,
      ja: { original: original.ja, corrected: ja },
      ...(paragraph.zh ? { zh: { original: original.zh, corrected: zh } } : {}),
      explanation
    }
  };
}
