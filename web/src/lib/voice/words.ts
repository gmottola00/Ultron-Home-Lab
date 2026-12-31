/** The words of an answer as they stand on the page, and what the slats show of them. */

import type { Slat } from "./renderer";

export interface Word {
  node: Text;
  from: number;
  to: number;
  text: string;
  /** Names a failure, or something that is broken right now. */
  trouble: boolean;
  /** Its sentence, counted from the start of the answer. */
  sentence: number;
}

/** The slats at rest: one per word, or per few words in a long answer. */
const MOST = 40;
/** While he speaks: the latest words, so that the mouth moves with the text. */
const SPOKEN = 32;

/** What Kubernetes and ArgoCD call a failure, and the few words that hardly mean anything else. */
const FAILURE =
  /^(crashloopbackoff|imagepullbackoff|errimagepull|oomkilled|createcontainer\w*error|evicted|failedscheduling|unhealthy|degraded|offline|crash(ed|ing)|failed|failing|fallit[aoie]|broken|rott[aoie])$/i;
/** "No errors" is good news. */
const NEGATION = /^(no|not|non|nessun[ao]?|senza|without|zero|0|never|mai|né|nor)$/i;

const bare = (text: string) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** `broken`: names of what is down now, lower case. */
export function wordsOf(root: HTMLElement, broken: ReadonlySet<string>): Word[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest("button, [data-chrome]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const words: Word[] = [];
  let sentence = 0;
  let block: Element | null = null;
  let ended = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const home = node.parentElement?.closest("p, li, h1, h2, h3, td, th, pre") ?? null;
    if (home !== block) ended = words.length > 0;
    block = home;
    for (const match of node.data.matchAll(/\S+/g)) {
      const name = bare(match[0]);
      if (name) {
        if (ended) sentence++;
        ended = false;
        const denied = words.slice(-3).some((w) => w.sentence === sentence && NEGATION.test(bare(w.text)));
        const trouble = broken.has(name.toLowerCase()) || (FAILURE.test(name) && !denied);
        words.push({ node, from: match.index, to: match.index + match[0].length, text: match[0], trouble, sentence });
      }
      if (/[.!?:…]["'”»)]*$/.test(match[0])) ended = true;
    }
  }
  return words;
}

export function rangeOf(first: Word, last: Word = first): Range | null {
  // The text may have been written again since the words were read.
  if (first.to > first.node.length || last.to > last.node.length || !first.node.isConnected || !last.node.isConnected) return null;
  const range = document.createRange();
  range.setStart(first.node, first.from);
  range.setEnd(last.node, last.to);
  return range;
}

/** Which words each slat stands for: from, and up to but not including. */
export function groupsOf(count: number): [number, number][] {
  const slats = Math.min(count, MOST);
  return Array.from({ length: slats }, (_, i) => [Math.floor((i * count) / slats), Math.floor(((i + 1) * count) / slats)]);
}

const tall = (letters: number) => 0.34 + 0.66 * Math.min(1, letters / 10);

/** A slat is as tall as its longest word. */
export function atRest(words: Word[]): Slat[] {
  return groupsOf(words.length).map(([from, to]) => {
    const own = words.slice(from, to);
    return { height: tall(Math.max(...own.map((w) => bare(w.text).length))), red: own.some((w) => w.trouble) };
  });
}

export function speaking(words: Word[]): Slat[] {
  const last = words.slice(-SPOKEN);
  return Array.from({ length: SPOKEN }, (_, i) => (last[i] ? { height: tall(bare(last[i].text).length), red: last[i].trouble } : { height: 0, red: false }));
}
