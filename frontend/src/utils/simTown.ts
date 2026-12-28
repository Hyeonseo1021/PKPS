// A small town where only English is understood. An AI plays the people and picks what they do from the lists below; what comes
// of it is worked out here: money, prices, who walks where, and which train leaves with whom.
import { josa } from './josa.ts';
import { clamp, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export type PlaceId = 'park' | 'cafe' | 'shop' | 'station';
export type PersonId = 'lily' | 'mia' | 'omar' | 'reed';
export const PLACES: Record<PlaceId, { x: number; name: string }> = { park: { x: 100, name: '공원' }, cafe: { x: 290, name: '카페' }, shop: { x: 480, name: '가게' }, station: { x: 680, name: '역' } };
interface Thing { id: string; name: string; ko: string; price: number }
interface Act { id: string; when: string; needsThing?: boolean }
interface Person { name: string; at: PlaceId; job: string; hello: string; role: string; acts: Act[]; things: Thing[] }

const thing = (id: string, name: string, ko: string, price: number): Thing => ({ id, name, ko, price });
const SELL: Act = { id: 'sell', when: 'the visitor asks to have or buy things you sell, and can afford them' };
const SWAP: Act = { id: 'swap', when: 'the visitor wants to change what they bought here for another thing; the item is only the new thing they want instead' };
const REFUND: Act = { id: 'refund', when: 'the visitor wants to return a thing they bought here, or their money back. Not when they want another thing instead' };
export const PEOPLE: Record<PersonId, Person> = {
  lily: { name: 'Lily', at: 'park', job: '여행자', hello: 'Oh, hi there!', role: 'You are a friendly traveler who is lost. You are new here and know no places. Until you are at the station you need help: when someone offers help or asks how you are, say yes and ask the way to the train station.',
    acts: [{ id: 'walk', when: 'the visitor tells you where to go or how to get there; the item is only the one place where they end up, not the places on the way, even if it is the wrong place' }],
    things: [thing('park', 'the park', '공원', 0), thing('cafe', 'the café, the next building to the right of the park', '카페', 0), thing('shop', 'the shop, to the right of the café', '가게', 0), thing('station', 'the station, at the right end of the street, past the shop', '역', 0)] },
  mia: { name: 'Mia', at: 'cafe', job: '카페 직원', hello: 'Hi! What can I get for you?', role: 'You are a cheerful barista at the café.', acts: [SELL, SWAP, REFUND],
    things: [thing('coffee', 'hot coffee', '따뜻한 커피', 3), thing('iced-coffee', 'iced coffee', '아이스커피', 4), thing('tea', 'tea', '차', 2), thing('sandwich', 'sandwich', '샌드위치', 6), thing('cake', 'slice of cake', '케이크', 5)] },
  omar: { name: 'Omar', at: 'shop', job: '가게 주인', hello: 'Welcome! Take a look around.', role: 'You own a little shop. You like to chat and you can be talked into a lower price.', acts: [SELL, SWAP, REFUND, { id: 'cut', when: 'the visitor kindly asks you to lower the price and you have given no discount yet. Only saying that it is expensive is not asking. Never when they are rude or insult you', needsThing: false }],
    things: [thing('map', 'town map', '지도', 2), thing('umbrella', 'umbrella', '우산', 8), thing('hat', 'hat', '모자', 12), thing('guitar', 'guitar', '기타', 36)] },
  reed: { name: 'Mr. Reed', at: 'station', job: '역무원', hello: 'Good day. Where are you headed?', role: 'You sell train tickets at the station. You are polite and exact.', acts: [SELL, SWAP, REFUND],
    things: [thing('riverside', 'ticket to Riverside', '리버사이드행 표', 6), thing('lakeside', 'ticket to Lakeside', '레이크사이드행 표', 9)] },
};
export const PERSON_IDS = Object.keys(PEOPLE) as PersonId[];

export interface Turn { id: number; who: 'me' | 'them'; text: string; better?: string; why?: string }
export interface Held { id: string; from: PersonId; paid: number }
export interface TownState extends LabState {
  /** Minutes since midnight. */
  clock: number; money: number; bag: Held[]; cut: boolean;
  talks: Record<PersonId, Turn[]>; nextTurn: number;
  lily: { x: number; at: PlaceId | null; to: PlaceId | null };
}
/** What the AI sends back for a person. */
export interface TownReply { reply: string; act: string; items: { thing: string; count: number }[] }
export interface Correction { better: string; why: string }

export const TOWN_GOALS: LabGoal[] = [
  { id: 'buy', title: '카페에서 먹고 싶은 것 사기', hint: '미아를 누르고 영어로 말해 보세요. 말한 그대로 나와요.', learned: '주문할 때는 "Can I have ~, please?"나 "I\'d like ~, please."처럼 부탁하는 말로 한다. "I want ~"은 뜻은 통하지만 무뚝뚝하게 들린다.' },
  { id: 'back', title: '산 물건을 돌려주고 돈 받기', hint: '마음에 들지 않는 까닭을 말하고 돈을 돌려받을 수 있는지 물어보세요.', learned: '돌려줄 때는 "I\'d like to return this."나 "Could I get a refund?"라고 말하고, "It\'s not what I ordered."처럼 까닭을 붙인다.' },
  { id: 'deal', title: '값을 깎아서 사기', hint: '오마르의 기타는 가진 돈보다 비싸요.', learned: '값을 깎을 때는 "Could you give me a discount?"나 "Could you go any lower?"처럼 물어보는 말로 하고, "I only have 30 dollars."처럼 사정을 말한다.' },
  { id: 'guide', title: '릴리를 가고 싶은 곳까지 안내하기', hint: '먼저 도움이 필요한지 물어보세요. 길을 잘못 알려 주면 엉뚱한 곳으로 가요.', learned: '도움을 줄 때는 "Do you need any help?"라고 묻고, 길은 "Go straight past the café."나 "It\'s next to the shop."처럼 지나는 곳과 옆 건물로 알려 준다.' },
  { id: 'train', title: '표를 사서 기차 타기', hint: '기차는 30분마다 와요. 가는 곳에 맞는 표가 있어야 해요.', learned: '표는 "A ticket to Riverside, please."처럼 가는 곳을 to 뒤에 붙여 산다. 시간은 "What time does the next train leave?"라고 묻는다.' },
];
export const TOWN_SIM: LabInfo = { id: 'town', title: '영어 마을', goal: '영어만 통하는 마을을 다녀 보세요. 말한 대로 주문이 나오고, 값이 깎이고, 사람이 움직여요.' };

const PURSE = 30, MORNING = 9 * 60 + 10, NIGHT = 21 * 60, WALK = 60;
export const newTownState = (): TownState => ({
  time: 0, log: [], reached: [], clock: MORNING, money: PURSE, bag: [], cut: false,
  talks: Object.fromEntries(PERSON_IDS.map(id => [id, [{ id: 0, who: 'them', text: PEOPLE[id].hello }]])) as Record<PersonId, Turn[]>, nextTurn: 1, lily: { x: PLACES.park.x, at: 'park', to: null },
});

export const clockText = (minutes: number) => `${Math.floor(minutes / 60)}:${String(Math.floor(minutes % 60)).padStart(2, '0')}`;
/** Trains leave five minutes past the hour for Riverside and at 35 past for Lakeside, and stand for five minutes. */
export function trainAt(clock: number): { to: 'riverside' | 'lakeside'; leaves: number } | null {
  const into = clock % 30;
  return into < 5 ? { to: clock % 60 < 30 ? 'riverside' : 'lakeside', leaves: clock - into + 5 } : null;
}
export const itemOf = (from: PersonId, id: string) => PEOPLE[from].things.find(t => t.id === id);
const priceOf = (s: TownState, from: PersonId, price: number) => (from === 'omar' && s.cut ? Math.round(price * 0.8) : price);
/** "a tea", "two teas and an umbrella": for what people say. */
const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function english(name: string, count: number): string {
  if (count === 1) return `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`;
  const [, head, rest] = /^(slice|ticket)?(.*)$/.exec(name)!;
  return `${COUNTS[count]} ${head ? `${head}s${rest}` : name.endsWith('ch') ? `${name}es` : `${name}s`}`;
}
const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const RUDE = /\b(idiots?|stupid|dumb|fools?|morons?|jerk|crazy|shut up|damn|hell|fuck\w*|shit\w*|ass(hole)?|bitch|suck\w*)\b/i, ASKING = /\?|\b(can|could|would|will|may|please|discount|cheaper|lower|deal|less)\b/i;
const asksKindly = (said: string) => ASKING.test(said) && !RUDE.test(said);
/** Answered at once, without the AI. */
export const NO_ENGLISH: TownReply = { reply: "I'm sorry, I only understand English.", act: 'none', items: [] };
const TRAINS = { riverside: 'Riverside', lakeside: 'Lakeside' };

/** One second is a third of a minute. */
export function runTown(before: TownState, seconds: number): TownState {
  const s = { ...before, time: before.time + seconds, clock: before.clock + seconds / 3, lily: { ...before.lily } };
  if (s.clock >= NIGHT) { s.clock = MORNING; s.cut = false; s.money = Math.max(s.money, PURSE); say(s, 'day', '밤이 지나고 새 아침이 됐어요. 지갑이 비었으면 다시 채워져요.'); }
  const { lily } = s;
  if (lily.to) {
    const goal = PLACES[lily.to].x, step = WALK * seconds;
    if (Math.abs(goal - lily.x) > step) lily.x += Math.sign(goal - lily.x) * step;
    else {
      lily.x = goal; lily.at = lily.to; lily.to = null;
      if (lily.at === 'station') { say(s, 'guide', '릴리가 역에 잘 도착했어요.'); reach(s, 'guide'); } else say(s, 'lost', `릴리가 ${PLACES[lily.at].name}에 도착했는데, 가려던 곳이 아니에요.`);
    }
  }
  return s;
}

/** What the person knows, for the AI. */
export function sceneFor(s: TownState, id: PersonId) {
  const p = PEOPLE[id], bought = s.bag.filter(b => b.from === id).map(b => itemOf(id, b.id)?.name);
  const facts = [`It is ${clockText(s.clock)}.`];
  if (id === 'lily') facts.push(`You are standing at the ${s.lily.at ?? 'street'}.`, s.lily.at === 'station' ? 'You have found the station and you are thankful.' : s.lily.at === 'park' ? 'You have not found the station yet.' : 'Someone sent you here, but this is not the station.');
  else {
    facts.push(...p.things.map(t => { const price = priceOf(s, id, t.price); return `${t.name}: $${price}${price > s.money ? ', more than the visitor has, so you cannot sell it' : ''}`; }), bought.length ? `The visitor has bought from you: ${bought.join(', ')}.` : 'The visitor has bought nothing from you so far, so there is nothing to return.', `The visitor has $${s.money}.`);
    if (id === 'omar') facts.push(s.cut ? 'You have already taken 20% off everything for this visitor. You cannot go lower.' : 'You have given no discount yet. The most you can give is 20% off.');
    if (id === 'reed') facts.push('Trains to Riverside leave at 5 past every hour, trains to Lakeside at 35 past.');
  }
  return { name: p.name, role: p.role, facts, acts: p.acts, things: p.things.map(({ id: tid, name }) => ({ id: tid, name })), history: s.talks[id].slice(-8).map(({ who, text }) => ({ who, text })) };
}

/** A sentence of the learner. */
export const spoken = (s: TownState, id: PersonId, text: string): TownState => ({ ...s, nextTurn: s.nextTurn + 1, talks: { ...s.talks, [id]: [...s.talks[id], { id: s.nextTurn, who: 'me' as const, text }] } });
/** Taken back when no answer came. */
export const unspoken = (s: TownState, id: PersonId, turn: number): TownState => ({ ...s, talks: { ...s.talks, [id]: s.talks[id].filter(t => t.id !== turn) } });

/** What a person answers and what comes of it. When something happens, the words are set here too, so that they always fit it. */
export function answered(before: TownState, id: PersonId, r: TownReply): TownState {
  const s = { ...before, bag: [...before.bag], lily: { ...before.lily }, talks: { ...before.talks } }, p = PEOPLE[id];
  const items = r.items.flatMap(({ thing, count }) => { const item = itemOf(id, thing); return item ? [{ item, count: clamp(Math.round(count), 1, 9) }] : []; });
  const first = items[0]?.item, words = listed(items.map(({ item, count }) => english(item.name, count)));
  let reply = r.reply;
  if (r.act === 'sell' && first) {
    const what = items.map(({ item, count }) => (count > 1 ? `${item.ko} ${count}개` : item.ko)).join(', '), sum = items.reduce((all, { item, count }) => all + priceOf(s, id, item.price) * count, 0);
    if (sum > s.money) { reply = `I'm sorry, that's $${sum}, but you only have $${s.money}.`; say(s, 'short', `${what}, 모두 $${sum}인데 $${s.money}밖에 없어서 사지 못했어요.`); }
    else {
      s.money -= sum;
      for (const { item, count } of items) for (let i = 0; i < count; i++) s.bag.push({ id: item.id, from: id, paid: priceOf(s, id, item.price) });
      reply = `Here you go, ${words}. That's $${sum}. Thank you!`;
      say(s, 'buy', `${what}, $${sum}에 샀어요.`);
      if (id === 'mia') reach(s, 'buy');
      if (id === 'omar' && s.cut) reach(s, 'deal');
    }
  } else if (r.act === 'swap' && first) {
    // Both things may be named, the old one mostly first: they want the one they don't have.
    const want = (items.findLast(({ item }) => !s.bag.some(b => b.from === id && b.id === item.id)) ?? items[items.length - 1]).item;
    const at = s.bag.findLastIndex(b => b.from === id && b.id !== want.id), price = priceOf(s, id, want.price);
    if (at < 0) reply = "I'm sorry, you don't have anything from here to change.";
    else if (price - s.bag[at].paid > s.money) reply = `I'm sorry, that one is $${price}. You don't have enough for it.`;
    else {
      const [old] = s.bag.splice(at, 1), more = price - old.paid;
      s.money -= more; s.bag.push({ id: want.id, from: id, paid: price });
      reply = `No problem! Here's ${english(want.name, 1)} instead.${more > 0 ? ` That's $${more} more.` : more < 0 ? ` And here's $${-more} back.` : ''}`;
      say(s, 'swap', `${josa(itemOf(id, old.id)!.ko, '을/를')} 돌려주고 ${josa(want.ko, '을/를')} 받았어요.`);
    }
  } else if (r.act === 'refund' && first) {
    let paid = 0;
    const back: string[] = [];
    for (const { item, count } of items) for (let i = 0; i < count; i++) { const at = s.bag.findIndex(b => b.from === id && b.id === item.id); if (at >= 0) { paid += s.bag.splice(at, 1)[0].paid; back.push(item.ko); } }
    s.money += paid;
    if (paid) { reply = `I'm sorry about that. Here's your $${paid} back.`; say(s, 'back', `${josa([...new Set(back)].join(', '), '을/를')} 돌려주고 $${paid}를 받았어요.`); reach(s, 'back'); }
    else { reply = "I'm sorry, you don't have that with you."; say(s, 'none', `가방에 ${josa(first.ko, '이/가')} 없어서 돌려줄 수 없어요.`); }
  } else if (r.act === 'cut' && id === 'omar') {
    if (s.cut) reply = "Sorry, that's already my best price.";
    // The AI is too kind to rude people.
    else if (!asksKindly(s.talks[id].findLast(t => t.who === 'me')?.text ?? '')) reply = "That's the price, I'm afraid. You could ask me nicely, though.";
    else { s.cut = true; reply = 'All right, all right! Twenty percent off everything, just for you.'; say(s, 'cut', `${p.name}가 모든 값을 20% 깎아 줬어요.`); }
  } else if (r.act === 'walk' && id === 'lily' && first) {
    // Directions name the places on the way first.
    const to = items[items.length - 1].item;
    if (to.id === s.lily.at) reply = "Hmm, I think I'm already there.";
    else { s.lily.to = to.id as PlaceId; s.lily.at = null; reply = `Oh, thank you so much! I'll go to ${to.name.split(',')[0]}, then.`; say(s, 'walk', `릴리가 ${to.ko} 쪽으로 걸어가요.`); }
  }
  s.talks[id] = [...s.talks[id], { id: s.nextTurn++, who: 'them' as const, text: reply }].slice(-30);
  return s;
}

/** A better way to say something that was said, once it is known. */
export function corrected(before: TownState, id: PersonId, turn: number, { better, why }: Correction): TownState {
  const mine = before.talks[id].find(t => t.id === turn);
  if (!better || !mine) return before;
  const s = { ...before, talks: { ...before.talks, [id]: before.talks[id].map(t => (t.id === turn ? { ...t, better, why } : t)) } };
  say(s, 'better', `“${mine.text}”는 “${better}”라고도 해요. ${why}`.trim());
  return s;
}

export function board(before: TownState): TownState {
  const s = { ...before, bag: [...before.bag] }, train = trainAt(s.clock);
  if (!train) return before;
  const at = s.bag.findIndex(b => b.id === train.to);
  if (at < 0) { say(s, 'noticket', `이 기차는 ${TRAINS[train.to]}행이에요. 맞는 표가 없어서 타지 못했어요.`); return s; }
  s.bag.splice(at, 1); reach(s, 'train');
  // There and back again.
  s.clock = Math.min(NIGHT - 1, s.clock + 90);
  say(s, 'train', `기차를 타고 ${TRAINS[train.to]}에 다녀왔어요.`);
  return s;
}

export function townNews(s: TownState): string {
  const train = trainAt(s.clock);
  return train ? `${TRAINS[train.to]}행 기차가 역에 들어와 있어요.` : '';
}
