const reasonLabels = {
  time: '時間或先後次序', polarity: '肯定、否定或條件', role: '人物角色或動作方向',
  action: '動作或對象', form: '指定詞形或句型', meaning: '意思相符，仍需練指定句型', blank: '未輸入作答'
};

export const validDailyReason = reason => typeof reason === 'string' && Object.hasOwn(reasonLabels, reason);
export const dailyReasonLabel = reason => validDailyReason(reason) ? reasonLabels[reason] : '';
