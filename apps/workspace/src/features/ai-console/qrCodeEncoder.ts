/**
 * Zero-dependency ISO/IEC 18004 QR Code Model 2 encoder (Byte Mode, EC Level M, Versions 1–12).
 * Generates deterministic dark/light module matrices and pure local inline SVG markup with
 * guaranteed white quiet zone and crisp black modules — zero network calls or external assets.
 */

export type QrErrorCorrectionLevel = "M"

export interface QrMatrix {
  version: number
  size: number
  ecLevel: QrErrorCorrectionLevel
  maskPattern: number
  modules: boolean[][]
}

export interface QrSvgOptions {
  quietZone?: number
  pixelSize?: number
  label?: string
}

export interface QrSvgResult {
  version: number
  size: number
  quietZone: number
  viewBoxSize: number
  pathData: string
  svgMarkup: string
}

interface QrVersionSpec {
  version: number
  totalCodewords: number
  dataCodewords: number
  ecCodewordsPerBlock: number
  group1Blocks: number
  group1DataCodewords: number
  group2Blocks: number
  group2DataCodewords: number
  remainderBits: number
  alignmentCoords: readonly number[]
}

// ISO/IEC 18004 Table 9 (Error Correction Level M) & Table E.1 (Alignment Pattern Locations)
const QR_VERSION_M_SPECS: readonly QrVersionSpec[] = [
  { version: 1, totalCodewords: 26, dataCodewords: 16, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 16, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 0, alignmentCoords: [] },
  { version: 2, totalCodewords: 44, dataCodewords: 28, ecCodewordsPerBlock: 16, group1Blocks: 1, group1DataCodewords: 28, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 7, alignmentCoords: [6, 18] },
  { version: 3, totalCodewords: 70, dataCodewords: 44, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 44, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 7, alignmentCoords: [6, 22] },
  { version: 4, totalCodewords: 100, dataCodewords: 64, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 32, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 7, alignmentCoords: [6, 26] },
  { version: 5, totalCodewords: 134, dataCodewords: 86, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 43, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 7, alignmentCoords: [6, 30] },
  { version: 6, totalCodewords: 172, dataCodewords: 108, ecCodewordsPerBlock: 16, group1Blocks: 4, group1DataCodewords: 27, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 7, alignmentCoords: [6, 34] },
  { version: 7, totalCodewords: 196, dataCodewords: 124, ecCodewordsPerBlock: 18, group1Blocks: 4, group1DataCodewords: 31, group2Blocks: 0, group2DataCodewords: 0, remainderBits: 0, alignmentCoords: [6, 22, 38] },
  { version: 8, totalCodewords: 242, dataCodewords: 154, ecCodewordsPerBlock: 22, group1Blocks: 2, group1DataCodewords: 38, group2Blocks: 2, group2DataCodewords: 39, remainderBits: 0, alignmentCoords: [6, 24, 42] },
  { version: 9, totalCodewords: 292, dataCodewords: 182, ecCodewordsPerBlock: 22, group1Blocks: 3, group1DataCodewords: 36, group2Blocks: 2, group2DataCodewords: 37, remainderBits: 0, alignmentCoords: [6, 26, 46] },
  { version: 10, totalCodewords: 346, dataCodewords: 216, ecCodewordsPerBlock: 26, group1Blocks: 4, group1DataCodewords: 43, group2Blocks: 1, group2DataCodewords: 44, remainderBits: 0, alignmentCoords: [6, 28, 50] },
  { version: 11, totalCodewords: 404, dataCodewords: 254, ecCodewordsPerBlock: 30, group1Blocks: 1, group1DataCodewords: 50, group2Blocks: 4, group2DataCodewords: 51, remainderBits: 0, alignmentCoords: [6, 30, 54] },
  { version: 12, totalCodewords: 466, dataCodewords: 290, ecCodewordsPerBlock: 22, group1Blocks: 6, group1DataCodewords: 36, group2Blocks: 2, group2DataCodewords: 37, remainderBits: 0, alignmentCoords: [6, 32, 58] },
]

// EC Level M format indicator bits per ISO/IEC 18004 Table 12: L=01, M=00, Q=11, H=10
const EC_FORMAT_BITS_M = 0b00
const FORMAT_MASK = 0x5412
const FORMAT_GENERATOR = 0x537
const VERSION_GENERATOR = 0x1f25

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)

// Initialize GF(2^8) tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
;(() => {
  let value = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value
    GF_LOG[value] = i
    value <<= 1
    if (value & 0x100) {
      value ^= 0x11d
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
})()

function gfMultiply(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMultiply(poly[j], root)
    }
    poly = next
  }
  return poly
}

function computeRsRemainder(data: Uint8Array, ecLength: number): Uint8Array {
  const generator = buildRsGenerator(ecLength)
  const remainder = new Uint8Array(ecLength)
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ remainder[0]
    for (let j = 0; j < ecLength - 1; j += 1) {
      remainder[j] = remainder[j + 1] ^ gfMultiply(generator[j + 1], factor)
    }
    remainder[ecLength - 1] = gfMultiply(generator[ecLength], factor)
  }
  return remainder
}

function selectVersionSpec(byteLength: number): QrVersionSpec {
  for (const spec of QR_VERSION_M_SPECS) {
    const countBits = spec.version <= 9 ? 8 : 16
    const headerBits = 4 + countBits
    const capacityBits = spec.dataCodewords * 8
    if (headerBits + byteLength * 8 <= capacityBits) {
      return spec
    }
  }
  throw new Error(`QR payload length (${byteLength} bytes) exceeds supported Version 1–12 Level M capacity`)
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = []
  const pushBits = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1)
    }
  }

  // Byte mode indicator (0100)
  pushBits(0b0100, 4)
  // Character count indicator (8 bits for V1-9, 16 bits for V10-26)
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16)
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8)
  }

  const totalDataBits = spec.dataCodewords * 8
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, totalDataBits - bits.length)
  for (let i = 0; i < terminatorLen; i += 1) {
    bits.push(0)
  }
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0)
  }

  const codewords = new Uint8Array(spec.dataCodewords)
  const byteCount = bits.length / 8
  for (let i = 0; i < byteCount; i += 1) {
    let byte = 0
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i * 8 + b]
    }
    codewords[i] = byte
  }

  // Pad codewords alternating 0xEC and 0x11
  for (let i = byteCount; i < spec.dataCodewords; i += 1) {
    codewords[i] = (i - byteCount) % 2 === 0 ? 0xec : 0x11
  }
  return codewords
}

function buildFinalBitStream(dataCodewords: Uint8Array, spec: QrVersionSpec): number[] {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0

  for (let i = 0; i < spec.group1Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords)
    offset += spec.group1DataCodewords
    dataBlocks.push(block)
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock))
  }
  for (let i = 0; i < spec.group2Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords)
    offset += spec.group2DataCodewords
    dataBlocks.push(block)
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock))
  }

  const interleaved: number[] = []
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords)
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i])
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const block of ecBlocks) {
      interleaved.push(block[i])
    }
  }

  const bits: number[] = []
  for (const byte of interleaved) {
    for (let b = 7; b >= 0; b -= 1) {
      bits.push((byte >>> b) & 1)
    }
  }
  for (let i = 0; i < spec.remainderBits; i += 1) {
    bits.push(0)
  }
  return bits
}

export function computeQrFormatBits(maskPattern: number): number {
  const data = (EC_FORMAT_BITS_M << 3) | (maskPattern & 0b111)
  let rem = data << 10
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= FORMAT_GENERATOR << (bit - 10)
    }
  }
  return ((data << 10) | rem) ^ FORMAT_MASK
}

export function computeQrVersionBits(version: number): number {
  let rem = version << 12
  for (let bit = 17; bit >= 12; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= VERSION_GENERATOR << (bit - 12)
    }
  }
  return (version << 12) | rem
}

function createEmptyGrid(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false))
}

function drawFinderPattern(modules: boolean[][], isFunction: boolean[][], topRow: number, leftCol: number, size: number) {
  for (let dr = -1; dr <= 7; dr += 1) {
    const r = topRow + dr
    if (r < 0 || r >= size) continue
    for (let dc = -1; dc <= 7; dc += 1) {
      const c = leftCol + dc
      if (c < 0 || c >= size) continue
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      const dark = inOuter && (
        dr === 0 || dr === 6 || dc === 0 || dc === 6
        || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      )
      modules[r][c] = dark
      isFunction[r][c] = true
    }
  }
}

function drawAlignmentPattern(modules: boolean[][], isFunction: boolean[][], centerRow: number, centerCol: number) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc))
      modules[centerRow + dr][centerCol + dc] = dist !== 1
      isFunction[centerRow + dr][centerCol + dc] = true
    }
  }
}

function drawFormatInfo(modules: boolean[][], isFunction: boolean[][], size: number, formatBits: number) {
  const bitAt = (index: number) => ((formatBits >>> index) & 1) !== 0

  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i += 1) {
    modules[i][8] = bitAt(i)
    isFunction[i][8] = true
  }
  modules[7][8] = bitAt(6)
  isFunction[7][8] = true
  modules[8][8] = bitAt(7)
  isFunction[8][8] = true
  modules[8][7] = bitAt(8)
  isFunction[8][7] = true
  for (let i = 9; i < 15; i += 1) {
    const col = 14 - i
    modules[8][col] = bitAt(i)
    isFunction[8][col] = true
  }

  // Copy 2: top-right horizontal (bits 0..7) & bottom-left vertical (bits 8..14)
  for (let i = 0; i < 8; i += 1) {
    const col = size - 1 - i
    modules[8][col] = bitAt(i)
    isFunction[8][col] = true
  }
  for (let i = 8; i < 15; i += 1) {
    const row = size - 15 + i
    modules[row][8] = bitAt(i)
    isFunction[row][8] = true
  }

  // Fixed dark module at (4 * version + 9, 8) = (size - 8, 8)
  modules[size - 8][8] = true
  isFunction[size - 8][8] = true
}

function drawVersionInfo(modules: boolean[][], isFunction: boolean[][], size: number, version: number) {
  if (version < 7) return
  const versionBits = computeQrVersionBits(version)
  for (let i = 0; i < 18; i += 1) {
    const dark = ((versionBits >>> i) & 1) !== 0
    const a = Math.floor(i / 3)
    const b = size - 11 + (i % 3)
    modules[b][a] = dark
    isFunction[b][a] = true
    modules[a][b] = dark
    isFunction[a][b] = true
  }
}

function drawFunctionPatterns(spec: QrVersionSpec, size: number): { modules: boolean[][]; isFunction: boolean[][] } {
  const modules = createEmptyGrid(size)
  const isFunction = createEmptyGrid(size)

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    modules[6][i] = i % 2 === 0
    isFunction[6][i] = true
    modules[i][6] = i % 2 === 0
    isFunction[i][6] = true
  }

  // 3 Finder patterns + 1-module separators
  drawFinderPattern(modules, isFunction, 0, 0, size)
  drawFinderPattern(modules, isFunction, 0, size - 7, size)
  drawFinderPattern(modules, isFunction, size - 7, 0, size)

  // Alignment patterns (skip corners overlapping finder patterns)
  for (const r of spec.alignmentCoords) {
    for (const c of spec.alignmentCoords) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) {
        continue
      }
      drawAlignmentPattern(modules, isFunction, r, c)
    }
  }

  // Reserve format & version areas (format bits overwritten per mask candidate)
  drawFormatInfo(modules, isFunction, size, computeQrFormatBits(0))
  drawVersionInfo(modules, isFunction, size, spec.version)

  return { modules, isFunction }
}

function placeDataBits(modules: boolean[][], isFunction: boolean[][], bits: number[], size: number) {
  let bitIndex = 0
  let upward = true
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step
      for (let offset = 0; offset < 2; offset += 1) {
        const col = rightCol - offset
        if (!isFunction[row][col]) {
          modules[row][col] = bitIndex < bits.length ? bits[bitIndex] === 1 : false
          bitIndex += 1
        }
      }
    }
    upward = !upward
  }
}

function shouldFlipMask(maskPattern: number, row: number, col: number): boolean {
  switch (maskPattern) {
    case 0: return (row + col) % 2 === 0
    case 1: return row % 2 === 0
    case 2: return col % 3 === 0
    case 3: return (row + col) % 3 === 0
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0
    default: return false
  }
}

function applyMask(baseModules: boolean[][], isFunction: boolean[][], size: number, maskPattern: number): boolean[][] {
  const masked = baseModules.map((row) => row.slice())
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && shouldFlipMask(maskPattern, r, c)) {
        masked[r][c] = !masked[r][c]
      }
    }
  }
  drawFormatInfo(masked, isFunction, size, computeQrFormatBits(maskPattern))
  return masked
}

function scoreLineRuns(line: boolean[]): number {
  let penalty = 0
  let runColor = line[0]
  let runLength = 1
  for (let i = 1; i < line.length; i += 1) {
    if (line[i] === runColor) {
      runLength += 1
    } else {
      if (runLength >= 5) penalty += 3 + (runLength - 5)
      runColor = line[i]
      runLength = 1
    }
  }
  if (runLength >= 5) penalty += 3 + (runLength - 5)

  // Rule N3: finder-like patterns 10111010000 or 00001011101
  for (let i = 0; i <= line.length - 11; i += 1) {
    const p1 = line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6]
      && !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10]
    const p2 = !line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6]
      && line[i + 7] && line[i + 8] && !line[i + 9] && line[i + 10]
    if (p1 || p2) penalty += 40
  }
  return penalty
}

function evaluatePenalty(modules: boolean[][], size: number): number {
  let penalty = 0

  // Rules N1 & N3 across rows and columns
  for (let r = 0; r < size; r += 1) {
    penalty += scoreLineRuns(modules[r])
  }
  const colBuf = new Array<boolean>(size)
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) colBuf[r] = modules[r][c]
    penalty += scoreLineRuns(colBuf)
  }

  // Rule N2: 2x2 uniform blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const color = modules[r][c]
      if (color === modules[r][c + 1] && color === modules[r + 1][c] && color === modules[r + 1][c + 1]) {
        penalty += 3
      }
    }
  }

  // Rule N4: dark module ratio deviation from 50%
  let darkCount = 0
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1
    }
  }
  const total = size * size
  const deviationSteps = Math.floor(Math.abs(darkCount * 20 - total * 10) / total)
  penalty += deviationSteps * 10

  return penalty
}

export function encodeQrCodeMatrix(text: string): QrMatrix {
  if (!text) {
    throw new Error("QR payload text must be non-empty")
  }
  const bytes = new TextEncoder().encode(text)
  const spec = selectVersionSpec(bytes.length)
  const size = 17 + spec.version * 4
  const dataCodewords = encodeDataCodewords(bytes, spec)
  const bits = buildFinalBitStream(dataCodewords, spec)
  const { modules: baseModules, isFunction } = drawFunctionPatterns(spec, size)
  placeDataBits(baseModules, isFunction, bits, size)

  let bestMask = 0
  let bestScore = Number.POSITIVE_INFINITY
  let bestModules = baseModules

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(baseModules, isFunction, size, mask)
    const score = evaluatePenalty(candidate, size)
    if (score < bestScore) {
      bestScore = score
      bestMask = mask
      bestModules = candidate
    }
  }

  return {
    version: spec.version,
    size,
    ecLevel: "M",
    maskPattern: bestMask,
    modules: bestModules,
  }
}

export function buildQrSvgPath(matrix: QrMatrix, quietZone = 4): string {
  const margin = Math.max(4, Math.floor(quietZone))
  const parts: string[] = []
  for (let r = 0; r < matrix.size; r += 1) {
    const row = matrix.modules[r]
    let c = 0
    while (c < matrix.size) {
      if (!row[c]) {
        c += 1
        continue
      }
      const start = c
      while (c < matrix.size && row[c]) {
        c += 1
      }
      const run = c - start
      parts.push(`M${start + margin} ${r + margin}h${run}v1h-${run}z`)
    }
  }
  return parts.join("")
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

export function renderQrCodeSvg(matrixOrText: QrMatrix | string, options: QrSvgOptions = {}): QrSvgResult {
  const matrix = typeof matrixOrText === "string" ? encodeQrCodeMatrix(matrixOrText) : matrixOrText
  const quietZone = Math.max(4, Math.floor(options.quietZone ?? 4))
  const pixelSize = Math.max(120, Math.floor(options.pixelSize ?? 180))
  const viewBoxSize = matrix.size + quietZone * 2
  const pathData = buildQrSvgPath(matrix, quietZone)
  const ariaLabel = escapeXmlAttr(options.label || "移动设备配对二维码")
  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" width="${pixelSize}" height="${pixelSize}" role="img" aria-label="${ariaLabel}" shape-rendering="crispEdges">`,
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#ffffff"/>`,
    `<path d="${pathData}" fill="#000000"/>`,
    "</svg>",
  ].join("")

  return {
    version: matrix.version,
    size: matrix.size,
    quietZone,
    viewBoxSize,
    pathData,
    svgMarkup,
  }
}
