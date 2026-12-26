import {
  HIGHSCHOOL_3500_WORDS_RAW,
  KAOYAN_5500_WORDS_RAW,
  WORDLIST_METADATA,
} from "./data/wordlists.generated.js"

export { WORDLIST_METADATA }

export type LexiconTrack = "highschool_3500" | "kaoyan_core" | "extended"
export type MasteredLexiconTrack = Exclude<LexiconTrack, "extended">
export type LexiconMatchKind =
  | "exact"
  | "hyphen"
  | "spelling_variant"
  | "irregular"
  | "inflection"
  | "unmatched"

export interface LexiconClassification {
  raw: string
  normalized: string
  canonical: string | null
  track: LexiconTrack
  matchedBy: LexiconMatchKind
}

export interface LexiconStats {
  highschoolTotal: number
  kaoyanTotal: number
  intersectionCount: number
  kaoyanCoreTotal: number
  highschoolOnlyCount: number
}

export interface LexiconTrackBreakdown {
  lexiconTotal: number
  todayTotal: number
  todayFinished: number
  todayKnown: number
  todayTrueNew: number
  cumulativeMastered: number
}

export interface ExtendedLexiconBreakdown {
  todayTotal: number
  todayFinished: number
}

export interface LexiconBreakdown {
  highschool3500: LexiconTrackBreakdown
  kaoyanCore: LexiconTrackBreakdown
  extended: ExtendedLexiconBreakdown
}

export interface CumulativeMasteredCounts {
  highschool3500: number
  kaoyanCore: number
}

const HIGHSCHOOL_WORDS = HIGHSCHOOL_3500_WORDS_RAW.split("\n")
const KAOYAN_WORDS = KAOYAN_5500_WORDS_RAW.split("\n")

export const HIGHSCHOOL_3500_SET: ReadonlySet<string> = new Set(HIGHSCHOOL_WORDS)
export const KAOYAN_5500_SET: ReadonlySet<string> = new Set(KAOYAN_WORDS)

const kaoyanCoreList = KAOYAN_WORDS.filter(word => !HIGHSCHOOL_3500_SET.has(word))
const intersectionCount = KAOYAN_WORDS.length - kaoyanCoreList.length

export const KAOYAN_CORE_SET: ReadonlySet<string> = new Set(kaoyanCoreList)

export const LEXICON_STATS: Readonly<LexiconStats> = Object.freeze({
  highschoolTotal: HIGHSCHOOL_3500_SET.size,
  kaoyanTotal: KAOYAN_5500_SET.size,
  intersectionCount,
  kaoyanCoreTotal: KAOYAN_CORE_SET.size,
  highschoolOnlyCount: HIGHSCHOOL_3500_SET.size - intersectionCount,
})

// Bidirectional US <-> UK spelling pairs for irregular or non-suffix cases.
const US_UK_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["aging", "ageing"],
  ["airplane", "aeroplane"],
  ["acknowledgment", "acknowledgement"],
  ["aluminum", "aluminium"],
  ["analog", "analogue"],
  ["anemia", "anaemia"],
  ["anesthesia", "anaesthesia"],
  ["archaeology", "archeology"],
  ["artifact", "artefact"],
  ["canceled", "cancelled"],
  ["canceling", "cancelling"],
  ["catalog", "catalogue"],
  ["check", "cheque"],
  ["counselor", "counsellor"],
  ["cozy", "cosy"],
  ["curb", "kerb"],
  ["defense", "defence"],
  ["dialog", "dialogue"],
  ["diarrhea", "diarrhoea"],
  ["donut", "doughnut"],
  ["draft", "draught"],
  ["encyclopedia", "encyclopaedia"],
  ["enroll", "enrol"],
  ["enrollment", "enrolment"],
  ["epilog", "epilogue"],
  ["esthetic", "aesthetic"],
  ["fetus", "foetus"],
  ["focused", "focussed"],
  ["focusing", "focussing"],
  ["fueled", "fuelled"],
  ["fueling", "fuelling"],
  ["fulfill", "fulfil"],
  ["fulfillment", "fulfilment"],
  ["gray", "grey"],
  ["installment", "instalment"],
  ["jewelry", "jewellery"],
  ["judgment", "judgement"],
  ["labeled", "labelled"],
  ["labeling", "labelling"],
  ["leukemia", "leukaemia"],
  ["leveled", "levelled"],
  ["leveling", "levelling"],
  ["license", "licence"],
  ["maneuver", "manoeuvre"],
  ["marveled", "marvelled"],
  ["marveling", "marvelling"],
  ["medieval", "mediaeval"],
  ["modeled", "modelled"],
  ["modeling", "modelling"],
  ["mold", "mould"],
  ["molt", "moult"],
  ["monolog", "monologue"],
  ["mustache", "moustache"],
  ["offense", "offence"],
  ["pajamas", "pyjamas"],
  ["pediatric", "paediatric"],
  ["plow", "plough"],
  ["practice", "practise"],
  ["pretense", "pretence"],
  ["program", "programme"],
  ["prolog", "prologue"],
  ["quarreled", "quarrelled"],
  ["quarreling", "quarrelling"],
  ["signaled", "signalled"],
  ["signaling", "signalling"],
  ["skeptic", "sceptic"],
  ["skillful", "skilful"],
  ["smolder", "smoulder"],
  ["story", "storey"],
  ["tire", "tyre"],
  ["traveled", "travelled"],
  ["traveler", "traveller"],
  ["traveling", "travelling"],
  ["willful", "wilful"],
  ["worshiped", "worshipped"],
  ["worshiping", "worshipping"],
]

const SPELLING_VARIANT_MAP = new Map<string, string[]>()
for (const [a, b] of US_UK_PAIRS) {
  const listA = SPELLING_VARIANT_MAP.get(a) ?? []
  listA.push(b)
  SPELLING_VARIANT_MAP.set(a, listA)
  const listB = SPELLING_VARIANT_MAP.get(b) ?? []
  listB.push(a)
  SPELLING_VARIANT_MAP.set(b, listB)
}

// Dictionary-backed irregular inflections (only consulted AFTER exact whole-word match misses).
const IRREGULAR_LEMMAS: Readonly<Record<string, string>> = {
  // Irregular verbs (past tense & past participle)
  arose: "arise", arisen: "arise",
  awoke: "awake", awoken: "awake",
  was: "be", were: "be", been: "be", am: "be", is: "be", are: "be",
  bore: "bear", borne: "bear", born: "bear",
  beaten: "beat",
  became: "become",
  began: "begin", begun: "begin",
  beheld: "behold",
  bent: "bend",
  bound: "bind",
  bit: "bite", bitten: "bite",
  bled: "bleed",
  blew: "blow", blown: "blow",
  broke: "break", broken: "break",
  bred: "breed",
  brought: "bring",
  built: "build",
  burnt: "burn",
  bought: "buy",
  caught: "catch",
  chose: "choose", chosen: "choose",
  clung: "cling",
  came: "come",
  crept: "creep",
  dealt: "deal",
  dug: "dig",
  did: "do", done: "do", does: "do",
  drew: "draw", drawn: "draw",
  dreamt: "dream",
  drank: "drink", drunk: "drink",
  drove: "drive", driven: "drive",
  ate: "eat", eaten: "eat",
  fell: "fall", fallen: "fall",
  fed: "feed",
  felt: "feel",
  fought: "fight",
  found: "find",
  fled: "flee",
  flung: "fling",
  flew: "fly", flown: "fly",
  forbade: "forbid", forbidden: "forbid",
  foresaw: "foresee", foreseen: "foresee",
  forgot: "forget", forgotten: "forget",
  forgave: "forgive", forgiven: "forgive",
  forsook: "forsake", forsaken: "forsake",
  froze: "freeze", frozen: "freeze",
  got: "get", gotten: "get",
  gave: "give", given: "give",
  went: "go", gone: "go", goes: "go",
  grew: "grow", grown: "grow",
  ground: "grind",
  hung: "hang",
  had: "have", has: "have",
  heard: "hear",
  hid: "hide", hidden: "hide",
  held: "hold",
  kept: "keep",
  knelt: "kneel",
  knew: "know", known: "know",
  laid: "lay",
  led: "lead",
  leant: "lean",
  leapt: "leap",
  learnt: "learn",
  left: "leave",
  lent: "lend",
  lain: "lie",
  lit: "light",
  lost: "lose",
  made: "make",
  meant: "mean",
  met: "meet",
  mistook: "mistake", mistaken: "mistake",
  overcame: "overcome",
  overtook: "overtake", overtaken: "overtake",
  paid: "pay",
  proven: "prove",
  rebuilt: "rebuild",
  rewrote: "rewrite", rewritten: "rewrite",
  rode: "ride", ridden: "ride",
  rang: "ring", rung: "ring",
  rose: "rise", risen: "rise",
  ran: "run",
  said: "say",
  saw: "see", seen: "see",
  sought: "seek",
  sold: "sell",
  sent: "send",
  sewn: "sew",
  shook: "shake", shaken: "shake",
  shone: "shine",
  shot: "shoot",
  shown: "show",
  shrank: "shrink", shrunk: "shrink",
  sang: "sing", sung: "sing",
  sank: "sink", sunk: "sink",
  sat: "sit",
  slew: "slay", slain: "slay",
  slept: "sleep",
  slid: "slide",
  slung: "sling",
  smelt: "smell",
  sown: "sow",
  spoke: "speak", spoken: "speak",
  sped: "speed",
  spent: "spend",
  spilt: "spill",
  spun: "spin",
  spoilt: "spoil",
  sprang: "spring", sprung: "spring",
  stood: "stand",
  stole: "steal", stolen: "steal",
  stuck: "stick",
  stung: "sting",
  stank: "stink", stunk: "stink",
  strode: "stride", stridden: "stride",
  struck: "strike", stricken: "strike",
  strove: "strive", striven: "strive",
  swore: "swear", sworn: "swear",
  swept: "sweep",
  swollen: "swell",
  swam: "swim", swum: "swim",
  swung: "swing",
  took: "take", taken: "take",
  taught: "teach",
  tore: "tear", torn: "tear",
  told: "tell",
  thought: "think",
  threw: "throw", thrown: "throw",
  trod: "tread", trodden: "tread",
  underwent: "undergo", undergone: "undergo",
  understood: "understand",
  undertook: "undertake", undertaken: "undertake",
  upheld: "uphold",
  woke: "wake", woken: "wake",
  wore: "wear", worn: "wear",
  wove: "weave", woven: "weave",
  wept: "weep",
  won: "win",
  wound: "wind",
  withdrew: "withdraw", withdrawn: "withdraw",
  withstood: "withstand",
  wrung: "wring",
  wrote: "write", written: "write",

  // Irregular plurals (common & academic)
  children: "child",
  men: "man",
  women: "woman",
  feet: "foot",
  teeth: "tooth",
  geese: "goose",
  mice: "mouse",
  lice: "louse",
  oxen: "ox",
  people: "person",
  calves: "calf",
  halves: "half",
  knives: "knife",
  leaves: "leaf",
  lives: "life",
  loaves: "loaf",
  scarves: "scarf",
  selves: "self",
  shelves: "shelf",
  thieves: "thief",
  wives: "wife",
  wolves: "wolf",
  analyses: "analysis",
  appendices: "appendix",
  axes: "axis",
  bacteria: "bacterium",
  bases: "basis",
  cacti: "cactus",
  criteria: "criterion",
  crises: "crisis",
  curricula: "curriculum",
  data: "datum",
  diagnoses: "diagnosis",
  foci: "focus",
  formulae: "formula",
  fungi: "fungus",
  hypotheses: "hypothesis",
  indices: "index",
  larvae: "larva",
  loci: "locus",
  matrices: "matrix",
  media: "medium",
  memoranda: "memorandum",
  nuclei: "nucleus",
  oases: "oasis",
  parentheses: "parenthesis",
  phenomena: "phenomenon",
  radii: "radius",
  stimuli: "stimulus",
  strata: "stratum",
  syllabi: "syllabus",
  synopses: "synopsis",
  theses: "thesis",
  vertebrae: "vertebra",
  vertices: "vertex",
  alumni: "alumnus",
  antennae: "antenna",

  // Irregular comparatives & superlatives
  better: "good",
  best: "good",
  worse: "bad",
  worst: "bad",
  farther: "far",
  farthest: "far",
  further: "far",
  furthest: "far",
  elder: "old",
  eldest: "old",
  less: "little",
  least: "little",
  more: "much",
  most: "much",
}

const VALID_ASCII_WORD = /^[a-z]+(?:-[a-z]+)*$/
const CONSONANT_RE = /[bcdfghjklmnpqrstvwxz]/

// Lexicalized words ending in -er/-est that are NOT comparative/superlative inflections of a shorter stem.
const NON_COMPARATIVE_ER_EST = new Set([
  "attest", "banister", "batter", "bequest", "blister", "bolster", "canister",
  "chatter", "clatter", "cluster", "clutter", "coaster", "conquest", "contest",
  "detest", "digest", "divest", "duster", "earnest", "fester", "flatter",
  "fluster", "flutter", "forest", "gutter", "harvest", "holster", "honest",
  "infest", "ingest", "inquest", "invest", "jester", "lobster", "luster",
  "manifest", "modest", "monster", "muster", "mutter", "patter", "pester",
  "platter", "protest", "request", "rooster", "sequester", "shatter", "shutter",
  "sinister", "spatter", "sputter", "stutter", "suggest", "tatter", "tempest",
  "toaster",
])

function lookupExact(candidate: string): { track: MasteredLexiconTrack; canonical: string } | null {
  if (HIGHSCHOOL_3500_SET.has(candidate)) {
    return { track: "highschool_3500", canonical: candidate }
  }
  if (KAOYAN_CORE_SET.has(candidate)) {
    return { track: "kaoyan_core", canonical: candidate }
  }
  return null
}

function lookupBest(candidates: Iterable<string>): { track: MasteredLexiconTrack; canonical: string } | null {
  let kaoyanHit: { track: MasteredLexiconTrack; canonical: string } | null = null
  for (const candidate of candidates) {
    if (!candidate) continue
    if (HIGHSCHOOL_3500_SET.has(candidate)) {
      return { track: "highschool_3500", canonical: candidate }
    }
    if (!kaoyanHit && KAOYAN_CORE_SET.has(candidate)) {
      kaoyanHit = { track: "kaoyan_core", canonical: candidate }
    }
  }
  return kaoyanHit
}

function generateSpellingVariants(word: string): string[] {
  const out = new Set<string>()
  const direct = SPELLING_VARIANT_MAP.get(word)
  if (direct) {
    for (const v of direct) out.add(v)
  }

  // -our <-> -or (e.g., colour <-> color, behaviour <-> behavior)
  if (word.length >= 5 && word.endsWith("our")) {
    out.add(word.slice(0, -3) + "or")
  } else if (word.length >= 4 && word.endsWith("or")) {
    out.add(word.slice(0, -2) + "our")
  }

  // -re <-> -er after consonant (e.g., centre <-> center, theatre <-> theater)
  if (word.length >= 5 && word.endsWith("re") && CONSONANT_RE.test(word[word.length - 3])) {
    out.add(word.slice(0, -2) + "er")
  } else if (word.length >= 5 && word.endsWith("er") && CONSONANT_RE.test(word[word.length - 3])) {
    out.add(word.slice(0, -2) + "re")
  }

  // -ize <-> -ise (e.g., organize <-> organise, realize <-> realise)
  if (word.length >= 5 && word.endsWith("ize")) {
    out.add(word.slice(0, -3) + "ise")
  } else if (word.length >= 5 && word.endsWith("ise")) {
    out.add(word.slice(0, -3) + "ize")
  }

  // -yze <-> -yse (e.g., analyze <-> analyse, paralyze <-> paralyse)
  if (word.length >= 5 && word.endsWith("yze")) {
    out.add(word.slice(0, -3) + "yse")
  } else if (word.length >= 5 && word.endsWith("yse")) {
    out.add(word.slice(0, -3) + "yze")
  }

  // -ization <-> -isation
  if (word.length >= 8 && word.endsWith("ization")) {
    out.add(word.slice(0, -7) + "isation")
  } else if (word.length >= 8 && word.endsWith("isation")) {
    out.add(word.slice(0, -7) + "ization")
  }

  // -ogue <-> -og (e.g., catalogue <-> catalog, dialogue <-> dialog)
  if (word.length >= 6 && word.endsWith("ogue")) {
    out.add(word.slice(0, -2))
  } else if (word.length >= 5 && word.endsWith("og")) {
    out.add(word + "ue")
  }

  out.delete(word)
  return [...out]
}

function generateInflectionCandidates(word: string): string[] {
  const candidates = new Set<string>()
  const add = (base: string, minLen = 3) => {
    if (base.length >= minLen && base !== word) candidates.add(base)
  }

  // Plural / 3rd-person singular: -ies, -ves, -es, -s
  if (word.length >= 5 && word.endsWith("ies")) {
    add(word.slice(0, -3) + "y", 3)
  }
  if (word.length >= 4 && word.endsWith("ies")) {
    // ties -> tie, lies -> lie, dies -> die
    add(word.slice(0, -1), 3)
  }
  if (word.length >= 5 && word.endsWith("ves")) {
    add(word.slice(0, -3) + "f", 3)
    add(word.slice(0, -3) + "fe", 3)
  }
  if (word.length >= 4 && word.endsWith("es")) {
    const stemEs = word.slice(0, -2)
    if (/(?:s|x|z|ch|sh|o)$/.test(stemEs)) {
      add(stemEs, 2)
    }
    // Regular silent-e + s (e.g. makes -> make, alleviates -> alleviate)
    add(word.slice(0, -1), 3)
  }
  if (
    word.length >= 4 &&
    word.endsWith("s") &&
    !word.endsWith("ss") &&
    !word.endsWith("us") &&
    !word.endsWith("is") &&
    !word.endsWith("ous") &&
    !word.endsWith("ics")
  ) {
    add(word.slice(0, -1), 3)
  }

  // Past tense / past participle: -ied, -ed
  if (word.length >= 5 && word.endsWith("ied")) {
    add(word.slice(0, -3) + "y", 3)
  }
  if (word.length >= 4 && word.endsWith("ed")) {
    // Silent-e verb: alleviated -> alleviate, generated -> generate, loved -> love
    add(word.slice(0, -1), 3)
    // Regular verb: abandoned -> abandon, worked -> work
    add(word.slice(0, -2), 3)
    // -cked: panicked -> panic, mimicked -> mimic
    if (word.length >= 6 && word.endsWith("cked")) {
      add(word.slice(0, -3), 3)
    }
    // Doubled final consonant: stopped -> stop, planned -> plan, travelled -> travel
    if (word.length >= 6) {
      const c1 = word[word.length - 4]
      const c2 = word[word.length - 3]
      if (c1 === c2 && CONSONANT_RE.test(c1)) {
        add(word.slice(0, -3), 3)
      }
    }
  }

  // Present participle / gerund: -ing
  if (word.length >= 5 && word.endsWith("ing")) {
    // -ying: dying -> die, lying -> lie, tying -> tie
    if (word.endsWith("ying")) {
      add(word.slice(0, -4) + "ie", 3)
    }
    // Regular: abandoning -> abandon, studying -> study
    add(word.slice(0, -3), 3)
    // Silent-e restoration: alleviating -> alleviate, making -> make, organizing -> organize
    add(word.slice(0, -3) + "e", 3)
    // -cking: panicking -> panic
    if (word.length >= 7 && word.endsWith("cking")) {
      add(word.slice(0, -4), 3)
    }
    // Doubled final consonant: running -> run, stopping -> stop, travelling -> travel
    if (word.length >= 6) {
      const c1 = word[word.length - 5]
      const c2 = word[word.length - 4]
      if (c1 === c2 && CONSONANT_RE.test(c1)) {
        add(word.slice(0, -4), 3)
      }
    }
  }

  // Comparatives & superlatives: -ier, -iest, -er, -est (guarded against non-comparative lexical words)
  if (!NON_COMPARATIVE_ER_EST.has(word)) {
    if (word.length >= 5 && word.endsWith("ier")) {
      add(word.slice(0, -3) + "y", 3)
    }
    if (word.length >= 6 && word.endsWith("iest")) {
      add(word.slice(0, -4) + "y", 3)
    }
    if (word.length >= 5 && word.endsWith("er") && !word.endsWith("eer")) {
      // faster -> fast, larger -> large, bigger -> big
      add(word.slice(0, -2), 3)
      add(word.slice(0, -1), 3)
      if (word.length >= 6) {
        const c1 = word[word.length - 4]
        const c2 = word[word.length - 3]
        if (c1 === c2 && CONSONANT_RE.test(c1)) {
          add(word.slice(0, -3), 3)
        }
      }
    }
    if (word.length >= 6 && word.endsWith("est")) {
      // fastest -> fast, largest -> large, biggest -> big
      add(word.slice(0, -3), 3)
      add(word.slice(0, -2), 3)
      if (word.length >= 7) {
        const c1 = word[word.length - 5]
        const c2 = word[word.length - 4]
        if (c1 === c2 && CONSONANT_RE.test(c1)) {
          add(word.slice(0, -4), 3)
        }
      }
    }
  }

  return [...candidates]
}

function normalizeInputSpelling(raw: string): string {
  return raw
    .trim()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .toLowerCase()
}

export function classifyWord(spelling: string): LexiconClassification {
  const raw = typeof spelling === "string" ? spelling : ""
  const normalized = normalizeInputSpelling(raw)

  if (!normalized) {
    return { raw, normalized: "", canonical: null, track: "extended", matchedBy: "unmatched" }
  }

  // Handle space-separated compounds that correspond to hyphenated headwords (e.g. "well known" -> "well-known").
  if (normalized.includes(" ")) {
    const hyphenated = normalized.replace(/ /g, "-")
    if (VALID_ASCII_WORD.test(hyphenated)) {
      const hit = lookupExact(hyphenated)
      if (hit) {
        return { raw, normalized, canonical: hit.canonical, track: hit.track, matchedBy: "hyphen" }
      }
    }
    return { raw, normalized, canonical: null, track: "extended", matchedBy: "unmatched" }
  }

  if (!VALID_ASCII_WORD.test(normalized)) {
    return { raw, normalized, canonical: null, track: "extended", matchedBy: "unmatched" }
  }

  // 1. Exact whole-word match ALWAYS takes priority (intersection -> highschool_3500).
  const exact = lookupExact(normalized)
  if (exact) {
    return { raw, normalized, canonical: exact.canonical, track: exact.track, matchedBy: "exact" }
  }

  // 2. Hyphen normalization (e.g. "co-operate" -> "cooperate", "e-mail" -> "email").
  const dehyphenated = normalized.includes("-") ? normalized.replace(/-/g, "") : null
  if (dehyphenated && VALID_ASCII_WORD.test(dehyphenated)) {
    const hit = lookupExact(dehyphenated)
    if (hit) {
      return { raw, normalized, canonical: hit.canonical, track: hit.track, matchedBy: "hyphen" }
    }
  }

  // 3. Common British / American spelling variants (dictionary-backed).
  const baseForms = dehyphenated ? [normalized, dehyphenated] : [normalized]
  const spellingCandidates: string[] = []
  for (const form of baseForms) {
    spellingCandidates.push(...generateSpellingVariants(form))
  }
  const spellingHit = lookupBest(spellingCandidates)
  if (spellingHit) {
    return { raw, normalized, canonical: spellingHit.canonical, track: spellingHit.track, matchedBy: "spelling_variant" }
  }

  // 4. Dictionary-backed irregular morphology.
  for (const form of [normalized, ...spellingCandidates]) {
    const lemma = IRREGULAR_LEMMAS[form]
    if (!lemma) continue
    const hit = lookupBest([lemma, ...generateSpellingVariants(lemma)])
    if (hit) {
      return { raw, normalized, canonical: hit.canonical, track: hit.track, matchedBy: "irregular" }
    }
  }

  // 5. Dictionary-backed inflectional suffix lemmatization (-s/-es/-ies, -ed/-ied, -ing, -er/-est).
  const inflectionCandidates: string[] = []
  for (const form of [...baseForms, ...spellingCandidates]) {
    for (const lemma of generateInflectionCandidates(form)) {
      inflectionCandidates.push(lemma)
      inflectionCandidates.push(...generateSpellingVariants(lemma))
    }
  }
  const inflectionHit = lookupBest(inflectionCandidates)
  if (inflectionHit) {
    return { raw, normalized, canonical: inflectionHit.canonical, track: inflectionHit.track, matchedBy: "inflection" }
  }

  return { raw, normalized, canonical: null, track: "extended", matchedBy: "unmatched" }
}

export function emptyLexiconBreakdown(cumulative: CumulativeMasteredCounts = { highschool3500: 0, kaoyanCore: 0 }): LexiconBreakdown {
  return {
    highschool3500: {
      lexiconTotal: LEXICON_STATS.highschoolTotal,
      todayTotal: 0,
      todayFinished: 0,
      todayKnown: 0,
      todayTrueNew: 0,
      cumulativeMastered: Math.max(0, Math.round(cumulative.highschool3500)),
    },
    kaoyanCore: {
      lexiconTotal: LEXICON_STATS.kaoyanCoreTotal,
      todayTotal: 0,
      todayFinished: 0,
      todayKnown: 0,
      todayTrueNew: 0,
      cumulativeMastered: Math.max(0, Math.round(cumulative.kaoyanCore)),
    },
    extended: {
      todayTotal: 0,
      todayFinished: 0,
    },
  }
}

export interface ClassifiableWordItem {
  voc_spelling: string
  first_response: string
  is_finished: boolean
}

export interface MasteredWordEntry {
  track: MasteredLexiconTrack
  canonical: string
  masteryState: "familiar" | "finished"
}

export function isKnownResponse(response: string): boolean {
  return response === "WELL_FAMILIAR" || response === "FAMILIAR"
}

export function isTrueNewResponse(response: string): boolean {
  return response === "VAGUE" || response === "FORGET"
}

export function classifyTodayItems(
  words: ReadonlyArray<ClassifiableWordItem>,
  cumulative: CumulativeMasteredCounts = { highschool3500: 0, kaoyanCore: 0 },
): { breakdown: LexiconBreakdown; masteredEntries: MasteredWordEntry[] } {
  const breakdown = emptyLexiconBreakdown(cumulative)
  const masteredByKey = new Map<string, MasteredWordEntry>()

  for (const item of words) {
    const cls = classifyWord(item.voc_spelling)
    const known = isKnownResponse(item.first_response)
    const trueNew = isTrueNewResponse(item.first_response)
    const finished = Boolean(item.is_finished)

    if (cls.track === "highschool_3500") {
      breakdown.highschool3500.todayTotal++
      if (finished) breakdown.highschool3500.todayFinished++
      if (known) breakdown.highschool3500.todayKnown++
      if (trueNew) breakdown.highschool3500.todayTrueNew++
    } else if (cls.track === "kaoyan_core") {
      breakdown.kaoyanCore.todayTotal++
      if (finished) breakdown.kaoyanCore.todayFinished++
      if (known) breakdown.kaoyanCore.todayKnown++
      if (trueNew) breakdown.kaoyanCore.todayTrueNew++
    } else {
      breakdown.extended.todayTotal++
      if (finished) breakdown.extended.todayFinished++
    }

    if ((cls.track === "highschool_3500" || cls.track === "kaoyan_core") && cls.canonical && (finished || known)) {
      const key = `${cls.track}:${cls.canonical}`
      const nextState: "familiar" | "finished" = finished ? "finished" : "familiar"
      const existing = masteredByKey.get(key)
      if (!existing || (existing.masteryState === "familiar" && nextState === "finished")) {
        masteredByKey.set(key, { track: cls.track, canonical: cls.canonical, masteryState: nextState })
      }
    }
  }

  return { breakdown, masteredEntries: [...masteredByKey.values()] }
}
