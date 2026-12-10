import type { Glyphs, Keybinds, RailConfig } from "./types.js"

export const DEFAULT_GLYPHS: Glyphs = {
  marker: "•",
  markerCurrent: "▎",
  thumb: "█",
  overflowUp: "▴",
  overflowDown: "▾",
}

export const DEFAULT_KEYBINDS: Keybinds = {
  toggle: "alt+r",
  next: "alt+]",
  previous: "alt+[",
  outline: "alt+o",
}

const KNOWN_OPTIONS = new Set([
  "placement",
  "width",
  "markers",
  "showThumb",
  "autoEnableScrollbar",
  "clickToJump",
  "jumpAlign",
  "glyphs",
  "keybinds",
  "debug",
  "disableWhenNativePresent",
])

const KNOWN_GLYPHS = new Set(["marker", "markerCurrent", "thumb", "overflowUp", "overflowDown"])
const KNOWN_KEYBINDS = new Set(["toggle", "next", "previous", "outline"])

/**
 * Parse and validate plugin options. Never throws: a malformed option falls back
 * to its default and is reported through `invalidOptions`, because one typo must
 * not take the whole TUI plugin down.
 */
export function parseConfig(raw: Readonly<Record<string, unknown>> | undefined): RailConfig {
  const options = raw && typeof raw === "object" ? raw : {}
  const ignored: string[] = []
  const invalid: string[] = []

  for (const key of Object.keys(options)) {
    if (!KNOWN_OPTIONS.has(key)) ignored.push(key)
  }

  const placement = pickEnum(options.placement, ["gutter", "overlay"] as const, "placement", invalid)
  const markers = pickEnum(options.markers, ["user", "turn", "all"] as const, "markers", invalid)
  const jumpAlign = pickEnum(options.jumpAlign, ["start", "nearest"] as const, "jumpAlign", invalid)

  const width = pickInteger(options.width, 1, 4, "width", invalid)
  const showThumb = pickBoolean(options.showThumb, true, "showThumb", invalid)
  const autoEnableScrollbar = pickBoolean(options.autoEnableScrollbar, true, "autoEnableScrollbar", invalid)
  const clickToJump = pickBoolean(options.clickToJump, true, "clickToJump", invalid)
  const debug = pickBoolean(options.debug, false, "debug", invalid)
  const disableWhenNativePresent = pickBoolean(
    options.disableWhenNativePresent,
    true,
    "disableWhenNativePresent",
    invalid,
  )

  const glyphs = pickGlyphs(options.glyphs, invalid)
  const keybinds = pickKeybinds(options.keybinds, invalid)

  return {
    placement,
    width,
    markers,
    showThumb,
    autoEnableScrollbar,
    clickToJump,
    jumpAlign,
    glyphs,
    keybinds,
    debug,
    disableWhenNativePresent,
    ignoredOptions: ignored,
    invalidOptions: invalid,
  }
}

function pickEnum<const Values extends readonly string[]>(
  value: unknown,
  values: Values,
  name: string,
  invalid: string[],
): Values[number] {
  if (value === undefined) return values[0] as Values[number]
  if (typeof value === "string" && (values as readonly string[]).includes(value)) return value as Values[number]
  invalid.push(name)
  return values[0] as Values[number]
}

function pickInteger(value: unknown, min: number, max: number, name: string, invalid: string[]): number {
  if (value === undefined) return min
  if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) return value
  invalid.push(name)
  return min
}

function pickBoolean(value: unknown, fallback: boolean, name: string, invalid: string[]): boolean {
  if (value === undefined) return fallback
  if (typeof value === "boolean") return value
  invalid.push(name)
  return fallback
}

function pickGlyphs(value: unknown, invalid: string[]): Glyphs {
  if (value === undefined) return DEFAULT_GLYPHS
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    invalid.push("glyphs")
    return DEFAULT_GLYPHS
  }

  const source = value as Record<string, unknown>
  const result: Record<keyof Glyphs, string> = { ...DEFAULT_GLYPHS }
  for (const key of Object.keys(source)) {
    if (!KNOWN_GLYPHS.has(key)) continue
    const glyph = source[key]
    if (typeof glyph === "string" && isSingleCellGlyph(glyph)) {
      result[key as keyof Glyphs] = glyph
    } else {
      invalid.push(`glyphs.${key}`)
    }
  }
  return result
}

function pickKeybinds(value: unknown, invalid: string[]): Keybinds {
  if (value === undefined) return DEFAULT_KEYBINDS
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    invalid.push("keybinds")
    return DEFAULT_KEYBINDS
  }

  const source = value as Record<string, unknown>
  const result: Record<keyof Keybinds, string> = { ...DEFAULT_KEYBINDS }
  for (const key of Object.keys(source)) {
    if (!KNOWN_KEYBINDS.has(key)) continue
    const binding = source[key]
    if (typeof binding === "string" && binding.trim().length > 0) {
      result[key as keyof Keybinds] = binding.trim()
    } else {
      invalid.push(`keybinds.${key}`)
    }
  }
  return result
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/** The rail is one cell wide per column; reject glyphs that would clip or shift it. */
export function isSingleCellGlyph(value: string): boolean {
  if (value.length === 0) return false
  const graphemes = [...segmenter.segment(value)]
  if (graphemes.length !== 1) return false
  const codePoint = value.codePointAt(0)
  if (codePoint === undefined) return false
  if (codePoint === 0x0a || codePoint === 0x0d || codePoint === 0x09) return false
  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint < 0xa0)) return false
  // A lone combining mark / zero-width joiner occupies no cell of its own.
  if (codePoint >= 0x0300 && codePoint <= 0x036f) return false
  if (codePoint === 0x200b || codePoint === 0x200c || codePoint === 0x200d || codePoint === 0xfeff) return false
  return !isWideCodePoint(codePoint)
}

/** Minimal East Asian width check for the glyphs in the rail. */
export function isWideCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    codePoint === 0x2329 ||
    codePoint === 0x232a ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf && codePoint !== 0x303f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  )
}

export function describeConfig(config: RailConfig): string {
  const parts: string[] = []
  if (config.ignoredOptions.length > 0) parts.push(`ignored options: ${config.ignoredOptions.join(", ")}`)
  if (config.invalidOptions.length > 0) parts.push(`invalid options: ${config.invalidOptions.join(", ")}`)
  return parts.join("; ")
}