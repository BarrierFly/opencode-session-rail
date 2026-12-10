#!/usr/bin/env node
/**
 * Install the locally built plugin into OpenCode's global plugin directory.
 *
 * OpenCode discovers a directory under `<global-config>/plugins/<name>/` and
 * resolves its `package.json` `exports["./tui"]`. This script builds the package
 * and copies the published layout (package.json + dist + docs) there. It never
 * removes a directory it cannot prove it owns.
 *
 * Usage:
 *   node scripts/install.mjs                 copy build output into ~/.config/opencode/plugins
 *   node scripts/install.mjs --link          junction/symlink the source tree (development)
 *   node scripts/install.mjs --no-build      install the existing dist/
 *   node scripts/install.mjs --dest <dir>    custom destination directory
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
const has = (name) => args.includes(name)
const valueOf = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const NAME = "opencode-session-rail"
const link = has("--link")
const build = !has("--no-build")
const configDir = resolveConfigDir()
const dest = path.resolve(valueOf("--dest") ?? path.join(configDir, "plugins", NAME))

if (build) {
  console.log(`Building ${NAME}...`)
  const result =
    process.platform === "win32"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm run build"], {
          cwd: root,
          stdio: "inherit",
          windowsHide: true,
        })
      : spawnSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" })
  if (result.status !== 0) {
    console.error("Build failed. Nothing was installed.")
    process.exit(result.status ?? 1)
  }
}

if (!fs.existsSync(path.join(root, "dist", "tui.js"))) {
  console.error(`dist/tui.js is missing. Run "npm run build" first.`)
  process.exit(1)
}

fs.mkdirSync(path.dirname(dest), { recursive: true })

if (link) {
  installLink()
} else {
  installCopy()
}

console.log("")
console.log(`Installed ${NAME} to ${dest}`)
console.log("Restart OpenCode. Discovered plugins are loaded automatically.")
console.log("Verify with /rail diagnose in a session.")
const relative = path.relative(configDir, dest).split(path.sep).join("/")
const packageRef = relative.startsWith("..") || path.isAbsolute(relative) ? dest : `./${relative}`
console.log("")
console.log("To pass options, add this to cli.json:")
console.log(
  JSON.stringify(
    { plugins: [{ package: packageRef, options: { placement: "gutter", width: 1 } }] },
    null,
    2,
  ),
)
console.log("")
console.log("The default autoEnableScrollbar may turn on session.scrollbar in cli.json once.")

function resolveConfigDir() {
  const fromEnv = process.env.OPENCODE_CONFIG_DIR
  if (fromEnv) return path.resolve(fromEnv)
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg) return path.join(path.resolve(xdg), "opencode")
  return path.join(os.homedir(), ".config", "opencode")
}

function assertOwnedDirectory(directory) {
  const packageFile = path.join(directory, "package.json")
  if (!fs.existsSync(packageFile)) {
    console.error(`Refusing to replace ${directory}: it has no package.json.`)
    process.exit(1)
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(packageFile, "utf8"))
    if (parsed.name !== NAME) {
      console.error(`Refusing to replace ${directory}: package.json name is ${JSON.stringify(parsed.name)}.`)
      process.exit(1)
    }
  } catch {
    console.error(`Refusing to replace ${directory}: package.json is not valid JSON.`)
    process.exit(1)
  }
}

function installLink() {
  if (fs.existsSync(dest) || isSymlink(dest)) {
    const stat = fs.lstatSync(dest)
    if (!stat.isSymbolicLink()) {
      console.error(`Refusing to replace a real directory at ${dest}. Remove it manually if it is yours.`)
      process.exit(1)
    }
    fs.unlinkSync(dest)
  }
  const type = process.platform === "win32" ? "junction" : "dir"
  fs.symlinkSync(root, dest, type)
  console.log(`Linked ${dest} -> ${root}`)
}

function installCopy() {
  if (isSymlink(dest)) {
    // Replacing a development link with a real install must not write through it.
    fs.unlinkSync(dest)
  }
  if (fs.existsSync(dest)) {
    assertOwnedDirectory(dest)
    fs.rmSync(path.join(dest, "dist"), { recursive: true, force: true })
  } else {
    fs.mkdirSync(dest, { recursive: true })
  }

  const files = ["package.json", "README.md", "README.zh-CN.md", "CHANGELOG.md", "LICENSE", "dist"]
  for (const file of files) {
    const source = path.join(root, file)
    if (!fs.existsSync(source)) continue
    fs.cpSync(source, path.join(dest, file), { recursive: true, force: true })
  }
}

function isSymlink(target) {
  try {
    return fs.lstatSync(target).isSymbolicLink()
  } catch {
    return false
  }
}