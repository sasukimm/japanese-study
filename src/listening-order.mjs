const ORDER_KEY_PREFIX = 'jp-study-listening-option-order-v1:';
const ANSWERS_KEY_PREFIX = 'jp-study-listening-answers-v1:';

export function readListeningAnswers(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(ANSWERS_KEY_PREFIX + key));
    return new Map(Object.entries(saved || {}).filter(([, value]) => Number.isInteger(value)));
  } catch {
    return new Map();
  }
}

export function writeListeningAnswers(key, answers) {
  try { localStorage.setItem(ANSWERS_KEY_PREFIX + key, JSON.stringify(Object.fromEntries(answers))); } catch { /* Keep the current answers in memory. */ }
}

function shuffle(values, random) {
  for (let index = values.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [values[index], values[other]] = [values[other], values[index]];
  }
  return values;
}

export function balancedListeningOrders(questions, random = Math.random) {
  const grouped = new Map();
  for (const question of questions) {
    const size = question.options.length;
    if (!grouped.has(size)) grouped.set(size, []);
    grouped.get(size).push(question);
  }
  const orders = Object.create(null);
  for (const [size, matching] of grouped) {
    const slots = shuffle(Array.from({length:size}, (_, index) => index), random);
    const positions = shuffle(matching.map((_, index) => slots[index % size]), random);
    matching.forEach((question, questionIndex) => {
      const distractors = shuffle(question.options.map((_, index) => index).filter(index => index !== question.answer), random);
      distractors.splice(positions[questionIndex], 0, question.answer);
      orders[question.id] = distractors;
    });
  }
  return orders;
}

function validOrder(values, size) {
  return Array.isArray(values) && values.length === size && new Set(values).size === size
    && values.every(index => Number.isInteger(index) && index >= 0 && index < size);
}

export function createListeningOrder(key, { storage = () => globalThis.localStorage, random = Math.random } = {}) {
  const storageKey = ORDER_KEY_PREFIX + key;
  let orders;

  function persist(questions) {
    orders = balancedListeningOrders(questions, random);
    try { storage().setItem(storageKey, JSON.stringify(orders)); } catch { /* Use the in-memory arrangement. */ }
  }

  return {
    load(questions, answers) {
      let saved;
      try { saved = JSON.parse(storage().getItem(storageKey)); } catch { /* Start with unsaved order. */ }
      if (saved && Object.keys(saved).length === questions.length && questions.every(q => validOrder(saved[q.id], q.options.length))) {
        orders = saved;
      } else if (questions.some(q => answers.has(q.id))) {
        // Older attempts stored the canonical index but had no shuffled order.
        orders = Object.create(null);
      } else {
        persist(questions);
      }
    },
    reset: persist,
    choices(question) {
      const indices = orders?.[question.id] || question.options.map((_, index) => index);
      return indices.map(index => ({ index, text:question.options[index] }));
    }
  };
}
