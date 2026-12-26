import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDir = join(__dirname, "..", "src", "domain", "study", "data")
const hsPath = join(dataDir, "highschool-3500.txt")
const kyPath = join(dataDir, "kaoyan-5500.txt")
const generatedPath = join(dataDir, "wordlists.generated.ts")

const HEADWORD_RE = /^[a-z]+(?:-[a-z]+)*$/

function loadAndValidateList(filePath, label, minCount) {
  const raw = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n")
  if (raw.includes("\r")) throw new Error(`${label} contains bare CR line endings`)
  if (!raw.endsWith("\n")) throw new Error(`${label} must end with a trailing newline`)
  const lines = raw.slice(0, -1).split("\n")
  const seen = new Set()
  for (let i = 0; i < lines.length; i++) {
    const word = lines[i]
    if (!HEADWORD_RE.test(word)) {
      throw new Error(`${label} line ${i + 1} is not a pure lowercase ASCII headword: ${JSON.stringify(word)}`)
    }
    if (seen.has(word)) {
      throw new Error(`${label} contains duplicate headword: ${word}`)
    }
    if (i > 0 && lines[i - 1] >= word) {
      throw new Error(`${label} is not strictly sorted at line ${i + 1}: ${lines[i - 1]} >= ${word}`)
    }
    seen.add(word)
  }
  if (lines.length < minCount) {
    throw new Error(`${label} count ${lines.length} is below minimum ${minCount}`)
  }
  const sha256 = createHash("sha256").update(raw, "utf8").digest("hex")
  return { words: lines, set: seen, sha256 }
}

const hs = loadAndValidateList(hsPath, "highschool-3500.txt", 3000)
const ky = loadAndValidateList(kyPath, "kaoyan-5500.txt", 5000)

const intersection = ky.words.filter(w => hs.set.has(w))
const kaoyanCore = ky.words.filter(w => !hs.set.has(w))
const highschoolOnly = hs.words.filter(w => !ky.set.has(w))

if (kaoyanCore.length < 1500) {
  throw new Error(`kaoyan - highschool difference ${kaoyanCore.length} is below minimum 1500`)
}

const expectedTs = `// AUTO-GENERATED from apps/persona/src/domain/study/data/{highschool-3500,kaoyan-5500}.txt.
// Do NOT hand-edit. Run \`node apps/persona/scripts/sync-wordlists.mjs\` after updating the source .txt files.
// Compiled directly into dist/ by tsc so runtime and Docker never depend on source .txt paths, CWD, or network.

export const WORDLIST_METADATA = {
  highschool3500: {
    sourceRepo: "https://github.com/skywind3000/ECDICT",
    sourceCommit: "39cfb9672c0906b63569e0453c2e6abfb9ab182a",
    sourceUrl: "https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv",
    license: "MIT",
    attribution: "skywind3000/ECDICT (Copyright (c) 2025 Linwei, MIT License; filtered by tag 'gk', headwords only)",
    sha256: ${JSON.stringify(hs.sha256)},
  },
  kaoyan5500: {
    sourceRepo: "https://github.com/exam-data/NETEMVocabulary",
    sourceCommit: "f6e3898c4744dd8ccd32e5acf0662c104d7431e0",
    sourceUrl: "https://raw.githubusercontent.com/exam-data/NETEMVocabulary/f6e3898c4744dd8ccd32e5acf0662c104d7431e0/netem_full_list.json",
    license: "CC BY-NC-SA 4.0",
    attribution: "exam-data/NETEMVocabulary (CC BY-NC-SA 4.0; primary headwords only, no definitions/phonetics/examples)",
    sha256: ${JSON.stringify(ky.sha256)},
  },
} as const

export const HIGHSCHOOL_3500_WORDS_RAW = ${JSON.stringify(hs.words.join("\n"))}

export const KAOYAN_5500_WORDS_RAW = ${JSON.stringify(ky.words.join("\n"))}
`

const checkOnly = process.argv.includes("--check")
if (checkOnly) {
  const actualTs = readFileSync(generatedPath, "utf8").replace(/\r\n/g, "\n")
  if (actualTs !== expectedTs) {
    throw new Error("wordlists.generated.ts is out of sync with highschool-3500.txt / kaoyan-5500.txt")
  }
} else {
  writeFileSync(generatedPath, expectedTs, "utf8")
}

console.log(JSON.stringify({
  mode: checkOnly ? "check" : "sync",
  highschool3500: hs.words.length,
  kaoyan5500: ky.words.length,
  intersection: intersection.length,
  kaoyanCore: kaoyanCore.length,
  highschoolOnly: highschoolOnly.length,
  union: hs.words.length + kaoyanCore.length,
  hsSha256: hs.sha256,
  kySha256: ky.sha256,
}))
