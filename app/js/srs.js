// Review scheduling. Wraps the FSRS library (vendor/) so nothing else depends on it.

const { fsrs, createEmptyCard, Rating, State } = globalThis.FSRS;

const scheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: true, // spreads cards out so they don't all return on one day
  learning_steps: ["1m", "10m"],
  relearning_steps: ["10m"],
});

export const DIRECTIONS = {
  write: "Pinyin to character",
  read: "Character to meaning",
};
export const GRADES = [
  { id: "forgot", label: "Forgot", rating: Rating.Again, write: "I couldn't write it", read: "I didn't know it" },
  { id: "shaky", label: "Shaky", rating: Rating.Hard, write: "I needed help or made mistakes", read: "I was slow or partly right" },
  { id: "got", label: "Got it", rating: Rating.Good, write: "I wrote it from memory", read: "I knew it" },
];
const DAY = 86400000;
const KNOWN_DAYS = [21, 35];

// Cards are stored as plain JSON: dates as ISO text, and no undefined values.
function pack(card, extra = {}) {
  const plain = { ...extra };
  for (const [key, value] of Object.entries(card))
    if (value !== undefined) plain[key] = value instanceof Date ? value.toISOString() : value;
  return plain;
}

const isNew = (card) => !card || card.state === State.New;
export { isNew };

/** The schedule after grading a card. A missing card is treated as brand new. */
export function grade(card, gradeId, now = new Date()) {
  const { rating } = GRADES.find((g) => g.id === gradeId);
  const before = card ?? createEmptyCard(now);
  const { card: after } = scheduler.next(before, now, rating);
  return pack(after, { introduced: card?.introduced ?? now.toISOString() });
}

/** What the due date would be for each grade, for the labels under the buttons. */
export function preview(card, now = new Date()) {
  return Object.fromEntries(GRADES.map((g) => [g.id, new Date(grade(card, g.id, now).due) - now]));
}

/** Schedule for an entry marked "know": first review in a few weeks. */
export function knownCard(card, now = new Date()) {
  const [low, high] = KNOWN_DAYS;
  const due = new Date(now.getTime() + (low + Math.random() * (high - low)) * DAY);
  if (isNew(card))
    return pack({ ...createEmptyCard(now), due, stability: 28, difficulty: 5, scheduled_days: 28, state: State.Review, last_review: now },
      { introduced: now.toISOString(), assumed: true });
  if (new Date(card.due) >= due && card.state === State.Review) return card;
  return { ...card, due: due.toISOString(), stability: Math.max(card.stability, 28), learning_steps: 0,
    scheduled_days: Math.max(card.scheduled_days, 28), state: State.Review, last_review: now.toISOString() };
}

/** Going back to "want to learn": undo a schedule that was only assumed, never graded. */
export function learningCard(card) {
  return card?.assumed && card.reps === 0 ? null : card ?? null;
}

const dayKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export { dayKey };

/**
 * Cards to study now. Reviews are those due before the end of today.
 * New cards come from two lines, each with its own daily limit: words the person added (own) and words from books.
 * In both, the oldest entry comes first; built-in textbook words follow, in the order they are taught (rank).
 * An entry's two directions start on different days.
 * limits: {own, book}. isOwn(entry) says which line an entry is in.
 */
export function buildQueue(entries, directions, limits, isOwn = () => false, now = new Date()) {
  const today = dayKey(now);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const startedToday = (card) => card && !card.assumed && card.introduced && dayKey(card.introduced) === today;

  // unseen: cards never studied, in either direction
  const line = () => ({ started: 0, unseen: 0, fresh: [] });
  const lines = { own: line(), book: line() };
  const due = [];
  for (const entry of entries) {
    const started = Object.keys(DIRECTIONS).filter((d) => startedToday(entry.cards?.[d]));
    const mine = lines[isOwn(entry) ? "own" : "book"];
    mine.started += started.length;
    let offered = started.length > 0;
    for (const direction of directions) {
      const card = entry.cards?.[direction];
      if (isNew(card)) mine.unseen++;
      if (!isNew(card)) {
        // Steps of minutes wait their turn; whole-day reviews are due all day.
        const limit = card.state === State.Review ? endOfDay : now;
        if (new Date(card.due) <= limit) due.push({ id: entry.id, direction, due: card.due });
      } else if (!offered) {
        mine.fresh.push({ id: entry.id, direction, created: entry.createdAt, rank: entry.rank ?? -1 });
        offered = true;
      }
    }
  }
  due.sort((a, b) => (a.due < b.due ? -1 : 1));
  const finish = ({ started, unseen, fresh }, perDay) => {
    // Only entries without a rank go by date: a textbook word gets its date when it's first studied.
    fresh.sort((a, b) => a.rank - b.rank || (a.rank >= 0 ? 0 : a.created < b.created ? -1 : a.created > b.created ? 1 : 0));
    const room = Math.max(0, perDay - started);
    const offered = fresh.slice(0, room);
    // next: the first entry that has to wait. days: how long until every card has been started.
    return { fresh: offered, waiting: fresh.length - offered.length, next: fresh[room]?.id ?? null, perDay,
      days: perDay > 0 ? Math.ceil((unseen - offered.length) / perDay) : Infinity };
  };
  const [own, book] = [finish(lines.own, limits.own), finish(lines.book, limits.book)];
  return { due, fresh: [...own.fresh, ...book.fresh], own, book };
}

/** "10 min", "3 days", "2 months" */
export function gapLabel(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.round(ms / DAY);
  if (days < 45) return days === 1 ? "1 day" : `${days} days`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} months`;
  const years = Math.round(days / 36.5) / 10;
  return years === 1 ? "1 year" : `${years} years`;
}
