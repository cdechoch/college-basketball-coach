import type { GameState, Mail } from './types';
import { Rng, hashSeed } from '../lib/rng';
export function mail(s: GameState, from: string, subj: string, body: string, tag: Mail['tag'], link?: string) {
  s.mail.unshift({ id: s.nextId++, season: s.season, day: s.day, from, subj, body, tag, read: false, ...(link ? { link } : {}) }); if (s.mail.length > 140) s.mail.length = 140;
}
const FUN: [string, string, string][] = [
  ['Facilities', 'About the whistle', 'Someone left a whistle in the ice machine. If it is yours, we have it. If it is not yours, we have questions.'],
  ['Mom', 'Saw the game', 'You looked tired. Are you eating? Also, why did number 12 not play more? He seems like a nice boy.'],
  ['Pep band', 'Song request form', 'We have learned exactly one new song. Please act surprised.'],
  ['Equipment', 'Socks', 'We are down eleven pairs of socks since October. Nobody is in trouble. We just want to understand.'],
  ['Season-ticket holder, Row 6', 'A suggestion', 'Have you considered scoring more points than the other team? Happy to discuss. I am in Row 6.'],
  ['Campus parking', 'Final notice', 'The head coach spot is the one with your name on it. The other three were not for you.'],
  ['Team manager', 'Practice film', 'The camera was pointed at the snack table for forty minutes. The snack table looked great.'],
  ['Radio show', 'Tuesday call-in', 'Three callers, one of whom was asking for the pizza place. We told him about the zone defense anyway.'],
  ['Academic services', 'Good news', 'Two players used the word "syllabus" correctly this week. We wanted you to hear it from us.'],
  ['Bus company', 'Lost and found', 'Found: one left sneaker, size 17. We assume this narrows it down.'],
];
export function funMail(s: GameState) { const r = new Rng(hashSeed(s.seed, 'fun', s.season, s.day)); if (r.chance(0.3)) { const [f, a, b] = r.pick(FUN); if (!s.mail.slice(0, 40).some((m) => m.subj === a)) mail(s, f, a, b, 'fun'); } }
