import { materialUrl } from './course-catalog.mjs';
import { matchesStudyAnswer, normalizeTyped } from './study-answers.mjs';

// Only these source-identified headwords are expanded. The group is reviewed
// per verb, since the spelling or the ます ending cannot establish the group.
const entries = [
  ['y1-l14-v004', '入る', 'はいる', 'I', 'enter'],
  ['y1-l07-v001', '切る', 'きる', 'I', 'cut'],
  ['y2-l22-v001', '着る', 'きる', 'II', 'wear'],
  ['y1-l07-v006', '借りる', 'かりる', 'II', 'borrow'],
  ['y1-l04-v001', '起きる', 'おきる', 'II', 'wake up'],
  ['y1-l04-v002', '終わる', 'おわる', 'I'],
  ['y1-l04-v003', '寝る', 'ねる', 'II'],
  ['y1-l04-v004', '働く', 'はたらく', 'I'],
  ['y1-l04-v005', '勉強する', 'べんきょうする', 'III'],
  ['y1-l04-v006', '休む', 'やすむ', 'I'],
  ['y1-l05-v001', '行く', 'いく', 'I', 'go'],
  ['y1-l05-v002', '帰る', 'かえる', 'I', 'return'],
  ['y1-l05-v003', '来る', 'くる', 'III', 'come'],
  ['y1-l06-v001', '食べる', 'たべる', 'II', 'eat'],
  ['y1-l06-v002', '飲む', 'のむ', 'I', 'drink'],
  ['y1-l06-v003', '吸う', 'すう', 'I'],
  ['y1-l06-v004', '見る', 'みる', 'II', 'see'],
  ['y1-l06-v005', '聞く', 'きく', 'I'],
  ['y1-l06-v006', '読む', 'よむ', 'I', 'read'],
  ['y1-l06-v007', '書く', 'かく', 'I', 'write'],
  ['y1-l06-v008', '買う', 'かう', 'I'],
  ['y1-l06-v009', '撮る', 'とる', 'I'],
  ['y1-l06-v010', 'する', 'する', 'III', 'do'],
  ['y1-l06-v011', '会う', 'あう', 'I'],
  ['y1-l07-v002', '送る', 'おくる', 'I'],
  ['y1-l07-v003', 'あげる', 'あげる', 'II'],
  ['y1-l07-v004', 'もらう', 'もらう', 'I'],
  ['y1-l07-v005', '貸す', 'かす', 'I'],
  ['y1-l07-v007', '教える', 'おしえる', 'II'],
  ['y1-l07-v008', '習う', 'ならう', 'I'],
  ['y1-l09-v001', '分かる', 'わかる', 'I'],
  ['y1-l10-v001', 'ある', 'ある', 'I'],
  ['y1-l10-v002', 'いる', 'いる', 'II'],
  ['y1-l13-v001', '遊ぶ', 'あそぶ', 'I'],
  ['y1-l13-v002', '泳ぐ', 'およぐ', 'I', 'swim'],
  ['y1-l13-v003', '迎える', 'むかえる', 'II'],
  ['y1-l13-v004', '疲れる', 'つかれる', 'II'],
  ['y1-l13-v005', '結婚する', 'けっこんする', 'III'],
  ['y1-l14-v001', '座る', 'すわる', 'I'],
  ['y1-l14-v002', '立つ', 'たつ', 'I'],
  ['y1-l14-v003', '出る', 'でる', 'II'],
  ['y1-l14-v005', '使う', 'つかう', 'I'],
  ['y1-l14-v007', '消す', 'けす', 'I'],
  ['y1-l14-v008', '開ける', 'あける', 'II'],
  ['y1-l14-v009', '閉める', 'しめる', 'II'],
  ['y1-l14-v010', '急ぐ', 'いそぐ', 'I'],
  ['y1-l14-v011', '待つ', 'まつ', 'I'],
  ['y1-l14-v012', '止める', 'とめる', 'II'],
  ['y1-l14-v013', '持つ', 'もつ', 'I'],
  ['y1-l14-v014', '取る', 'とる', 'I'],
  ['y1-l14-v015', '手伝う', 'てつだう', 'I'],
  ['y1-l14-v016', '呼ぶ', 'よぶ', 'I'],
  ['y1-l14-v017', '話す', 'はなす', 'I', 'speak'],
  ['y1-l14-v018', '見せる', 'みせる', 'II'],
  ['y1-l14-v020', '降る', 'ふる', 'I'],
  ['y1-l14-v021', 'コピーする', 'コピーする', 'III'],
  ['y1-l15-v001', '置く', 'おく', 'I'],
  ['y1-l15-v002', '作る', 'つくる', 'I'],
  ['y1-l15-v003', '売る', 'うる', 'I'],
  ['y1-l15-v004', '知る', 'しる', 'I'],
  ['y1-l15-v005', '住む', 'すむ', 'I'],
  ['y1-l16-v001', '乗る', 'のる', 'I'],
  ['y1-l16-v002', '降りる', 'おりる', 'II'],
  ['y1-l16-v003', '乗り換える', 'のりかえる', 'II'],
  ['y1-l16-v004', '浴びる', 'あびる', 'II'],
  ['y1-l16-v005', '入れる', 'いれる', 'II'],
  ['y1-l16-v006', '出す', 'だす', 'I'],
  ['y1-l16-v011', '押す', 'おす', 'I'],
  ['y1-l17-v001', '覚える', 'おぼえる', 'II'],
  ['y1-l17-v002', '忘れる', 'わすれる', 'II'],
  ['y1-l17-v004', '払う', 'はらう', 'I'],
  ['y1-l17-v005', '返す', 'かえす', 'I'],
  ['y1-l17-v006', '出かける', 'でかける', 'II'],
  ['y1-l17-v007', '脱ぐ', 'ぬぐ', 'I'],
  ['y1-l18-v001', 'できる', 'できる', 'II'],
  ['y1-l18-v002', '洗う', 'あらう', 'I'],
  ['y1-l18-v003', '弾く', 'ひく', 'I'],
  ['y1-l18-v004', '歌う', 'うたう', 'I'],
  ['y1-l18-v005', '集める', 'あつめる', 'II'],
  ['y1-l18-v006', '捨てる', 'すてる', 'II'],
  ['y1-l18-v007', '換える', 'かえる', 'II'],
  ['y1-l18-v008', '運転する', 'うんてんする', 'III'],
  ['y1-l18-v009', '予約する', 'よやくする', 'III'],
  ['y1-l19-v001', '登る', 'のぼる', 'I'],
  ['y1-l19-v002', '泊まる', 'とまる', 'I'],
  ['y1-l19-v005', 'なる', 'なる', 'I'],
  ['y1-l20-v001', '要る', 'いる', 'I', 'need'],
  ['y1-l20-v002', '調べる', 'しらべる', 'II'],
  ['y2-l21-v001', '思う', 'おもう', 'I'],
  ['y2-l21-v003', '言う', 'いう', 'I'],
  ['y2-l21-v005', '勝つ', 'かつ', 'I'],
  ['y2-l21-v007', '負ける', 'まける', 'II'],
  ['y2-l21-v013', '留学する', 'りゅうがくする', 'III'],
  ['y2-l22-v004', 'かぶる', 'かぶる', 'I'],
  ['y2-l22-v003', 'かける', 'かける', 'II'],
  ['y2-l22-v006', '生まれる', 'うまれる', 'II'],
  ['y2-l23-v003', '引く', 'ひく', 'I'],
  ['y2-l23-v004', '変える', 'かえる', 'II'],
  ['y2-l23-v007', '歩く', 'あるく', 'I'],
  ['y2-l23-v008', '渡る', 'わたる', 'I'],
  ['y2-l24-v001', 'くれる', 'くれる', 'II'],
  ['y2-l24-v006', '紹介する', 'しょうかいする', 'III'],
  ['y2-l25-v001', '考える', 'かんがえる', 'II'],
  ['y2-l25-v002', '着く', 'つく', 'I'],
  ['y2-l26-v003', '遅れる', 'おくれる', 'II'],
  ['y2-l26-v004', '間に合う', 'まにあう', 'I'],
  ['y2-l27-v002', '走る', 'はしる', 'I', 'run'],
  ['y2-l27-v003', '見える', 'みえる', 'II'],
  ['y2-l27-v004', '聞こえる', 'きこえる', 'II'],
  ['y2-l28-v004', '選ぶ', 'えらぶ', 'I'],
  ['y2-l28-v005', '通う', 'かよう', 'I'],
  ['y2-l29-v001', '開く', 'ひらく', 'I'],
  ['y2-l29-v002', '閉まる', 'しまる', 'I'],
  ['y2-l29-v004', '消える', 'きえる', 'II'],
  ['y2-l29-v005', '壊れる', 'こわれる', 'II'],
  ['y2-l30-v008', 'しまう', 'しまう', 'I'],
  ['y2-l30-v009', '決める', 'きめる', 'II'],
  ['y2-l31-v001', '続ける', 'つづける', 'II'],
  ['y2-l31-v005', '申し込む', 'もうしこむ', 'I'],
  ['y2-l32-v006', '晴れる', 'はれる', 'II'],
  ['y2-l33-v006', '始まる', 'はじまる', 'I'],
  ['y2-l33-v008', '伝える', 'つたえる', 'II'],
  ['y2-l35-v001', '咲く', 'さく', 'I'],
  ['y2-l36-v005', '腐る', 'くさる', 'I'],
  ['y2-l37-v002', '叱る', 'しかる', 'I'],
  ['y2-l37-v011', '行う', 'おこなう', 'I'],
  ['y2-l38-v003', '運ぶ', 'はこぶ', 'I'],
  ['y2-l39-v004', '死ぬ', 'しぬ', 'I'],
  ['y2-l40-v003', '確かめる', 'たしかめる', 'II'],
  ['y3-l43-v001', '増える', 'ふえる', 'II'],
  ['y3-l43-v002', '減る', 'へる', 'I'],
  ['y3-l43-v007', '落ちる', 'おちる', 'II', 'fall'],
  ['y3-l47-v001', '吹く', 'ふく', 'I'],
  ['y3-l47-v004', '集まる', 'あつまる', 'I'],
  ['y3-l48-v002', '届ける', 'とどける', 'II'],
  ['y3-l49-v004', '過ごす', 'すごす', 'I'],
  ['y3-l1-v044', '断る', 'ことわる', 'I'],
  ['y3-l1-v045', '引き受ける', 'ひきうける', 'II'],
  ['y3-l2-v029', '飛ぶ', 'とぶ', 'I'],
  ['y3-l3-v007', '話し合う', 'はなしあう', 'I'],
  ['y3-l3-v030', 'しゃべる', 'しゃべる', 'I'],
  ['y3-l4-v048', '取り消す', 'とりけす', 'I'],
  ['y4-l5-v011', '切れる', 'きれる', 'II'],
  ['y4-l6-v003', '学ぶ', 'まなぶ', 'I'],
  ['y4-l6-v040', '延期する', 'えんきする', 'III'],
  ['y4-l7-v044', '待ち合わせる', 'まちあわせる', 'II'],
  ['y4-l8-v001', '眠る', 'ねむる', 'I'],
  ['y4-l9-v001', '決まる', 'きまる', 'I'],
  ['y4-l9-v028', '生きる', 'いきる', 'II'],
  ['y4-l10-v040', '転ぶ', 'ころぶ', 'I'],
  ['y4-l11-v027', '落ち着く', 'おちつく', 'I'],
  ['y4-l12-v020', '鳴る', 'なる', 'I'],
  ['y4-l12-v027', '乗り遅れる', 'のりおくれる', 'II']
];

const endings = {
  う: ['い', 'わ', 'って', 'った'],
  く: ['き', 'か', 'いて', 'いた'],
  ぐ: ['ぎ', 'が', 'いで', 'いだ'],
  す: ['し', 'さ', 'して', 'した'],
  つ: ['ち', 'た', 'って', 'った'],
  ぬ: ['に', 'な', 'んで', 'んだ'],
  ぶ: ['び', 'ば', 'んで', 'んだ'],
  む: ['み', 'ま', 'んで', 'んだ'],
  る: ['り', 'ら', 'って', 'った']
};

export const basicVerbForms = { masu: 'ます形', dictionary: '辞書形', nai: 'ない形', te: 'て形', ta: 'た形' };
export const practiceVerbForms = { ...basicVerbForms, potential: '可能形', passive: '受身形', causative: '使役形', causativePassive: '使役受身形' };
export const causativePassiveSource = '#/lesson/y3-intermediate-1-l04/grammar?item=y3-l4-g004';
export const advancedFormSources = {
  potential: '#/lesson/y2-beginner-2-l27/grammar?item=y2-l27-g001',
  passive: '#/lesson/y2-beginner-2-l37/grammar?item=y2-l37-g001',
  causative: '#/lesson/y3-beginner-2-l48/grammar?item=y3-l48-g001',
  causativePassive: causativePassiveSource
};

const chartPracticeScenes = {
  書く: ['學會書寫自己的日本地址。', '答案被別人先寫在白板上。', '老師叫學生把答案寫在白板上。'],
  泳ぐ: ['孩子終於能游到泳池另一端。', '', '教練讓選手游多兩個來回。'],
  帰る: ['今天可以早點回家。', '朋友提早回去，留下你一個人善後。', '領隊讓身體不適的隊員早點回家。'],
  行く: ['明天可以去看展覽。', '同伴先走一步，你只好獨自找路。', '主管派員工去銀行。'],
  食べる: ['牙痛好轉，終於可以吃固體食物。', '弟弟把你留起的蛋糕吃掉了。', '家長讓孩子先吃點東西。'],
  見る: ['持票者可以觀看直播。', '朋友看了你私人的日記，令你不高興。', '導賞員讓參加者看一段影片。'],
  来る: ['朋友可以在星期六過來。', '你正忙時有人突然來訪，令你措手不及。', '主管叫同事回辦公室一趟。'],
  する: ['已學會這項作業，可以自己做。', '面試時被人問了一道難題。', '老師叫學生做練習。']
};

const causativePassivePractice = {
  'y1-l06-v007': [['書かせられる', 'かかせられる'], ['書かされる', 'かかされる'],
    '名前を間違えて、申込書を最初から書かされました。', '我寫錯了姓名，被要求由頭再填一次申請表。'],
  'y1-l13-v002': [['泳がせられる', 'およがせられる'], ['泳がされる', 'およがされる'],
    '練習の最後に、コーチにもう二往復泳がされました。', '練習結束前，教練還要我再游兩個來回。'],
  'y1-l05-v002': [['帰らせられる', 'かえらせられる'], ['帰らされる', 'かえらされる'],
    '熱があったので、部活に出られず家に帰らされました。', '因為發了燒，參加不了社團活動，還被叫回家。'],
  'y1-l05-v001': [['行かせられる', 'いかせられる'], ['行かされる', 'いかされる'],
    '取引先との打ち合わせに、急に一人で行かされました。', '我突然被派獨自去跟客戶開會。'],
  'y1-l06-v001': [['食べさせられる', 'たべさせられる'], null,
    '子どものころ、給食で苦手な野菜も食べさせられました。', '小時候吃學校午餐時，連不愛吃的蔬菜也被要求吃下去。'],
  'y1-l06-v004': [['見させられる', 'みさせられる'], null,
    '研修で同じビデオを三回も見させられました。', '培訓時，我被要求看了同一段影片足足三遍。'],
  'y1-l05-v003': [['来させられる', 'こさせられる'], null,
    '部長の指示で、休日なのに会社に来させられました。', '明明是休息日，卻奉部長指示被叫回公司。'],
  'y1-l06-v010': [['させられる', 'させられる'], null,
    '家ではお皿洗いを毎晩させられました。', '在家時，我每晚都被叫去洗碗。'],
  'y1-l14-v017': [['話させられる', 'はなさせられる'], null,
    '急に指名されて、みんなの前で話させられました。', '我突然被點名，要在大家面前發言。'],
  'y1-l06-v006': [['読ませられる', 'よませられる'], ['読まされる', 'よまされる'],
    '小学生のころ、毎晩父に新聞を声に出して読まされました。', '讀小學時，爸爸每晚都要我朗讀報紙。'],
  'y1-l14-v011': [['待たせられる', 'またせられる'], ['待たされる', 'またされる'],
    '予約したのに、店の外で三十分も待たされました。', '明明訂了位，卻要在店外等足三十分鐘。'],
  'y2-l27-v002': [['走らせられる', 'はしらせられる'], ['走らされる', 'はしらされる'],
    '練習に遅刻して、グラウンドを五周も走らされました。', '我練習遲到，結果被罰繞運動場跑足五個圈。'],
  'y1-l06-v002': [['飲ませられる', 'のませられる'], ['飲まされる', 'のまされる'],
    '子どものころ、風邪をひくたびに苦い薬を飲まされました。', '小時候每次感冒，都要被迫喝很苦的藥。'],
  'y2-l38-v003': [['運ばせられる', 'はこばせられる'], ['運ばされる', 'はこばされる'],
    '引っ越しの日、兄に重い箱を一人で運ばされました。', '搬家那天，哥哥要我獨自搬沉重的箱子。'],
  'y1-l04-v001': [['起きさせられる', 'おきさせられる'], null,
    '合宿では、毎朝五時に起きさせられました。', '集訓期間，每天清晨五點就被叫起床。'],
  'y1-l04-v005': [['勉強させられる', 'べんきょうさせられる'], null,
    '子どものころ、夏休みも毎朝二時間勉強させられました。', '小時候連暑假也被要求每天早上溫習兩小時。']
};
export const politeVerbForm = {
  id: 'masu', japaneseName: 'ます形', lesson: 4, editorial: true,
  source: '#/lesson/y1-beginner-1-l04/grammar?item=y1-l04-g001',
  description: '用作禮貌表達的基本詞形，可以從辭書形改出來。',
  rules: [
    ['I組', '把詞尾變成同行的い段，再加「ます」。', '書く → 書きます'],
    ['II組', '把詞尾的「る」換成「ます」。', '食べる → 食べます'],
    ['III組', '「来る」變「来ます」，「する」變「します」。', '来る（くる） → 来ます（きます）']
  ]
};
const godanRuContrast = new Set(['入る', '帰る', '切る', '借りる', '見る', '着る', '要る', 'いる', '走る', '知る', 'しゃべる', '減る']);
const verbKey = ([written, kana]) => written + '/' + kana;

function formsFor(dictionary, group) {
  if (group === 'III') {
    const prefix = dictionary.slice(0, -2);
    if (dictionary.endsWith('くる')) {
      return { masu: prefix + 'きます', dictionary, nai: prefix + 'こない', te: prefix + 'きて', ta: prefix + 'きた' };
    }
    const stem = prefix + (dictionary.endsWith('来る') ? '来' : 'し');
    return { masu: stem + 'ます', dictionary, nai: stem + 'ない', te: stem + 'て', ta: stem + 'た' };
  }
  const stem = dictionary.slice(0, -1);
  if (group === 'II') return { masu: stem + 'ます', dictionary, nai: stem + 'ない', te: stem + 'て', ta: stem + 'た' };
  const [i, a, te, ta] = endings[dictionary.at(-1)];
  const go = dictionary.endsWith('行く') || dictionary === 'いく' || /[てで]いく$/u.test(dictionary);
  return { masu: stem + i + 'ます', dictionary, nai: dictionary === 'ある' ? 'ない' : stem + a + 'ない',
    te: stem + (go ? 'って' : te), ta: stem + (go ? 'った' : ta) };
}

const courseVerbEntries = new Map(entries.map(([id, written, kana, group]) => [id, [written, kana, group]]));

export function pairedCourseVerbForms(written, kana, group) {
  const accepts = word => group === 'I' ? Boolean(endings[word.at(-1)])
    : group === 'II' ? word.endsWith('る')
    : group === 'III' && /(?:来る|くる|する)$/u.test(word);
  if (!accepts(written) || !accepts(kana)) return null;
  const spelled = formsFor(written, group);
  const reading = formsFor(kana, group);
  return Object.fromEntries(Object.entries(spelled).map(([id, form]) => [id, [form, reading[id]]]));
}

export function reviewedCourseVerbForms(sourceId) {
  const entry = courseVerbEntries.get(sourceId);
  return entry ? pairedCourseVerbForms(...entry) : null;
}

const foldSearch = value => normalizeTyped(value).toLocaleLowerCase()
  .replace(/[ァ-ヶ]/gu, char => String.fromCodePoint(char.codePointAt(0) - 0x60));

export function buildCourseVerbs(items, originals) {
  const byId = new Map(items.filter(item => item.type === 'vocabulary').map(item => [item.id, item]));
  const additions = entries.flatMap(([sourceId, written, kana, group, english]) => {
    const item = byId.get(sourceId);
    if (!item) return [];
    const forms = pairedCourseVerbForms(written, kana, group);
    return [{ id: sourceId, group, masu: forms.masu, forms, meaning: item.meaningZh, english,
      source: materialUrl(item), year: item.schoolYear, lesson: item.lesson, supplemental: true }];
  });
  const byWord = new Map(additions.map(entry => [verbKey(entry.forms.dictionary), entry]));
  const originalWords = new Set(originals.map(entry => verbKey(entry.forms.dictionary)));
  const reference = originals.map(entry => {
    const matched = byWord.get(verbKey(entry.forms.dictionary));
    return { ...matched, ...entry, forms: { ...entry.forms, masu: entry.masu }, id: matched?.id || entry.id,
      english: entry.meaning, supplemental: false };
  });
  return [...reference, ...additions.filter(entry => !originalWords.has(verbKey(entry.forms.dictionary)))].map(entry => {
    const practice = causativePassivePractice[entry.id];
    const forms = practice && !entry.forms.causativePassive ? { ...entry.forms, causativePassive: practice[0] } : entry.forms;
    return { ...entry, forms, causativePassivePractice: practice,
      search: [...entry.masu, ...Object.values(forms).flat(), ...practice?.[1] || [], entry.meaning, entry.english, entry.group].map(foldSearch) };
  });
}

export function findCourseVerbs(verbs, query, group = 'ALL') {
  const key = foldSearch(query);
  const applicable = group === 'ALL' ? verbs : verbs.filter(verb => verb.group === group);
  if (!key) return applicable;
  const exact = applicable.filter(verb => verb.search.includes(key));
  return [...exact, ...applicable.filter(verb => !verb.search.includes(key) && verb.search.some(value => value.includes(key)))];
}

export function conjugationPracticeUrl(id, form) {
  return `#/conjugation?section=basic&verb=${encodeURIComponent(id)}&form=${encodeURIComponent(form)}`;
}

export function canPracticeConjugation(verb, form) {
  if (!verb || !Object.hasOwn(practiceVerbForms, form)) return false;
  if (form === 'causativePassive') return Boolean(verb.causativePassivePractice);
  if (Object.hasOwn(basicVerbForms, form)) return Boolean(verb.forms[form]);
  return Boolean(verb.forms[form] && advancedPracticeScene(verb, form));
}

export function advancedPracticeScene(verb, form) {
  if (form === 'causativePassive') return verb.causativePassivePractice?.[3];
  const position = ['potential', 'passive', 'causative'].indexOf(form);
  return chartPracticeScenes[verb.forms.dictionary[0]]?.[position];
}

function causativePassiveExplanation(verb) {
  const [word, kana] = verb.forms.dictionary;
  if (word === '来る') return '「来る」是第 III 組。使役受身是「来させられる」，開頭讀「こ」。';
  if (verb.group === 'II') return `「${word}」是第 II 組。把詞尾的「る」換成「させられる」。`;
  if (verb.group === 'III') return '第 III 組的「する」變成「させられる」。如果前面有名詞，保留該名詞。';
  const end = kana.at(-1);
  const a = endings[end][1];
  const start = `第 I 組把詞尾「${end}」換成「${a}」，再接「せられる」。`;
  if (end === 'す') return start + '以「す」結尾的動詞用完整形。';
  return start + '這個動詞亦可用較短的口語形式，詞尾換成同一行的あ段再接「される」。';
}

function chartFormExplanation(verb, form) {
  const [word, kana] = verb.forms.dictionary;
  const suffix = { potential: 'られる', passive: 'られる', causative: 'させる' }[form];
  if (word === '来る') {
    const context = form === 'passive' ? '以受來訪影響的人為主語。' : '';
    return `「来る」是第 III 組。${practiceVerbForms[form]}是「来${suffix}」，開頭讀「こ」。${context}`;
  }
  if (word === 'する') return `「する」是第 III 組。${practiceVerbForms[form]}是「${verb.forms[form][0]}」。`;
  if (verb.group === 'II') return `第 II 組把辭書形的「る」換成「${suffix}」。${form === 'causative' ? '' : '可能形和受身形的詞形相同，靠句中的角色和情境區分。'}`;
  const end = kana.at(-1);
  const ending = verb.forms[form][1].slice(kana.length - 1);
  const context = form === 'passive' && ['行く', '帰る'].includes(word) ? '這句由受對方離去影響的人說起。' : '';
  return `第 I 組把辭書形的末尾「${end}」換成「${ending}」。${context}`;
}

export function conjugationExplanation(verb, form) {
  if (form === 'causativePassive') return causativePassiveExplanation(verb);
  if (Object.hasOwn(advancedFormSources, form)) return chartFormExplanation(verb, form);
  const [dictionary, kana] = verb.forms.dictionary;
  const sound = godanRuContrast.has(dictionary) ? `「${dictionary}（${kana}）」屬第 ${verb.group} 組。要按動詞組別判斷，單看「る」前的音未能確定。` : '';
  if (dictionary === 'ある' && form === 'nai') return '「ある」是第 I 組動詞。它的ない形是例外，直接用「ない」。';
  if (dictionary === '来る') return '「来る」是第 III 組不規則動詞。原形讀「くる」，「来ます／来て／来た」的開頭讀「き」，「来ない」讀「こない」。';
  if (verb.group === 'III') return '第 III 組的「します」對應「する、しない、して、した」。如果前面有名詞，保留該名詞。';
  if (verb.group === 'II') {
    if (form === 'masu') return sound + '第 II 組去掉辭書形末尾的「る」，再加「ます」。';
    const suffix = { dictionary: 'る', nai: 'ない', te: 'て', ta: 'た' }[form];
    return sound + `第 II 組去掉「ます」後，直接接「${suffix}」。`;
  }
  if (dictionary === '行く' && ['te', 'ta'].includes(form)) {
    return `「行く」有特別的音變。去掉「ます」後，把「き」換成「${form === 'te' ? 'って' : 'った'}」。可跟「書く」比較。`;
  }
  const [i, a, te, ta] = endings[kana.at(-1)];
  if (form === 'masu') return sound + `第 I 組先把辭書形末音「${kana.at(-1)}」換成同一行的「${i}」，再加「ます」。`;
  if (form === 'dictionary') return sound + `第 I 組先去掉「ます」，再把詞幹末音「${i}」換成同一行的「${kana.at(-1)}」。`;
  const suffix = { nai: a + 'ない', te, ta }[form];
  const contrast = form === 'te' && ['入る', '帰る'].includes(dictionary)
    ? '「入る」和「帰る」都用「って」。第 II 組的「見る」直接變成「見て」。' : '';
  return sound + `第 I 組去掉「ます」後，把「${i}」換成「${suffix}」。` + contrast;
}

export function checkConjugation(verb, form, draft) {
  if (!canPracticeConjugation(verb, form)) return { result: 'unavailable' };
  const value = normalizeTyped(draft);
  if (!value) return { result: 'blank' };
  const explanation = conjugationExplanation(verb, form);
  if (matchesStudyAnswer(value, verb.forms[form])) return { result: 'match', explanation };
  if (form === 'causativePassive') return checkCausativePassive(verb, value, explanation);
  if (Object.hasOwn(advancedFormSources, form)) {
    if (form === 'potential' && (verb.group === 'II' || verb.forms.dictionary[0] === '来る')
      && matchesStudyAnswer(value, verb.forms.potential.map(word => word.replace(/られる$/u, 'れる')))) {
      return { result: 'retry', explanation: '日常會話可以聽到省去「ら」的說法。這題練習課程的標準形，保留「ら」。' };
    }
    const related = Object.keys(advancedFormSources).filter(kind => kind !== form && matchesStudyAnswer(value, verb.forms[kind]));
    const hint = related.length ? `你寫的詞形可用作${related.map(kind => practiceVerbForms[kind]).join('或')}。這題練${practiceVerbForms[form]}。` : '';
    return { result: 'retry', explanation: hint + explanation };
  }
  const otherForm = Object.keys(basicVerbForms).find(kind => kind !== form && matchesStudyAnswer(value, verb.forms[kind]));
  if (otherForm) return { result: 'retry', explanation: `你寫的是${basicVerbForms[otherForm]}。這題要改成${basicVerbForms[form]}。${explanation}` };
  const stemSuffix = { dictionary: 'る', nai: 'ない', te: 'て', ta: 'た' }[form];
  if (stemSuffix && verb.group === 'I' && matchesStudyAnswer(value, verb.masu.map(word => word.slice(0, -2) + stemSuffix))) {
    return { result: 'retry', explanation: `你保留了「ます」前的末音，再直接加「${stemSuffix}」。${explanation}` };
  }
  return { result: 'retry', explanation };
}

function checkCausativePassive(verb, value, explanation) {
  const [full, short] = verb.causativePassivePractice;
  if (short && matchesStudyAnswer(value, short)) return { result: 'match', explanation: '這是自然的口語縮短形。' + explanation };
  if (matchesStudyAnswer(value, full.map(word => word.replace(/られる$/u, 'る')))) {
    return { result: 'retry', explanation: '這是使役形，表示讓別人做。題目要以被要求做事的人為主語，加入受身的形式。' + explanation };
  }
  const [word] = verb.forms.dictionary;
  const passive = verb.forms.passive || (verb.group === 'II' ? verb.forms.dictionary.map(base => base.replace(/る$/u, 'られる'))
    : full.map(base => base.replace(verb.group === 'I' ? /せられる$/u : /させられる$/u, verb.group === 'I' ? 'れる' : 'される')));
  if (matchesStudyAnswer(value, passive)) {
    return { result: 'retry', explanation: '這個詞形有受身的用法。題目描述被要求親自做這個動作，還需要使役的成分。' + explanation };
  }
  if (!short && matchesStudyAnswer(value, full.map(base => base.replace(/せられる$/u, 'される')))) {
    const rule = word.endsWith('す') && verb.group === 'I' ? '第 I 組以「す」結尾的動詞保留「せられる」。' : '這個動詞保留完整的「させられる」。';
    return { result: 'retry', explanation: '這裏用完整形。' + rule };
  }
  return { result: 'retry', explanation };
}
