export const politeNounNegatives = Object.freeze(['じゃありません', 'ではありません', 'じゃないです', 'ではないです']);

export function normalizeTyped(value) {
  return (typeof value === 'string' ? value.trim() : '')
    .normalize('NFKC').replace(/[\s。．.!！?？]+$/gu, '').replace(/\s+/gu, '');
}

export const foldKana = value => /^[ぁ-ゖァ-ヶー・]+$/u.test(value)
  ? value.replace(/[ァ-ヶ]/gu, char => String.fromCodePoint(char.codePointAt(0) - 0x60)) : value;

export function matchesStudyAnswer(value, answers) {
  const input = foldKana(normalizeTyped(value));
  return Boolean(input) && Boolean(answers?.some(answer => foldKana(normalizeTyped(answer)) === input));
}

const blankParts = value => value.trim().normalize('NFKC').split(/[\s/、,;・]+/u).filter(Boolean);

export function matchesStudyBlanks(value, answers, blankCount) {
  if (blankCount < 2) return matchesStudyAnswer(value, answers);
  const input = blankParts(value);
  return answers.some(answer => {
    const reference = blankParts(answer);
    if (reference.length === 1) {
      // A prompt can ask for the same expression in several blanks.
      return (input.length === 1 || input.length === blankCount)
        && input.every(part => matchesStudyAnswer(part, reference));
    }
    return input.length === blankCount && reference.length === blankCount
      && input.every((part, index) => matchesStudyAnswer(part, [reference[index]]));
  });
}
