/**
 * freehand-like 工具输出日志的扫描与清理。
 *
 * 只识别本插件生成的作业日志命名，并跳过仍在写入的活动文件；
 * 清理后尝试移除空的 jobs/ 与 session 目录，不触碰会话和其他缓存。
 */

import { readdir, rmdir, stat, unlink } from 'node:fs/promises'
import { readdirSync, rmdirSync, statSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// 包根目录：用于解析相对 outputDir。
export const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** 解析 DSH_HOME；未配置时退回 ~/.dsh。 */
export function resolveDshHome(env = process.env) {
  const configured = env?.DSH_HOME
  if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
  return join(homedir(), '.dsh')
}

// 默认日志根目录：$DSH_HOME/freehand-like/logs。
export const DEFAULT_OUTPUT_DIR = join(resolveDshHome(), 'freehand-like', 'logs')

// 仅匹配本插件生成的日志名，避免误删同目录下的其他文件。
export const OWNED_LOG_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$/

/** 判断文件名是否为本插件拥有的日志。 */
export function isOwnedLogName(name) {
  return typeof name === 'string' && OWNED_LOG_NAME.test(name)
}

// 合并显式登记的日志目录与默认目录。
function ownedRoots(outputDirs) {
  const roots = new Set()
  if (Array.isArray(outputDirs)) {
    for (const dir of outputDirs) {
      if (typeof dir === 'string' && dir.length > 0) roots.add(dir)
    }
  }
  if (roots.size === 0) roots.add(DEFAULT_OUTPUT_DIR)
  return [...roots]
}

// 遍历 <root>/<session>/jobs/*.log，返回路径、大小和所属目录。
function collectOwnedLogs(outputDirs) {
  const found = []
  for (const root of ownedRoots(outputDirs)) {
    let sessions
    try {
      sessions = readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      const sessionDir = join(root, session.name)
      const jobsDir = join(sessionDir, 'jobs')
      let entries
      try {
        entries = readdirSync(jobsDir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isFile() || !isOwnedLogName(entry.name)) continue
        const path = join(jobsDir, entry.name)
        let size = 0
        try {
          const stat = statSync(path)
          if (!stat.isFile()) continue
          size = stat.size
        } catch {
          continue
        }
        found.push({ path, size, jobsDir, sessionDir })
      }
    }
  }
  return found
}

/**
 * 统计日志文件数、总字节数以及仍在写入的活动文件数。
 */
export function scanOwnedLogs(outputDirs, activePaths) {
  const roots = ownedRoots(outputDirs)
  const entries = collectOwnedLogs(roots)
  let bytes = 0
  let activeFiles = 0
  for (const entry of entries) {
    bytes += entry.size
    if (activePaths !== undefined && activePaths.has(entry.path)) activeFiles += 1
  }
  return { dirs: roots, files: entries.length, bytes, activeFiles }
}

/**
 * 删除非活动日志并回收空目录。
 * @returns {{ clearedFiles: number, freedBytes: number, skippedActive: number, failed: Array }}
 */
export function clearOwnedLogs(outputDirs, activePaths) {
  const entries = collectOwnedLogs(outputDirs)
  let clearedFiles = 0
  let freedBytes = 0
  let skippedActive = 0

  const failed = []
  const dirsToPrune = new Map()

  for (const entry of entries) {
    if (activePaths !== undefined && activePaths.has(entry.path)) {
      skippedActive += 1
      continue
    }
    try {
      unlinkSync(entry.path)
      clearedFiles += 1
      freedBytes += entry.size
      dirsToPrune.set(entry.jobsDir, entry.sessionDir)
    } catch (error) {
      failed.push({ file: entry.path, message: error instanceof Error ? error.message : String(error) })
    }
  }

  for (const [jobsDir, sessionDir] of dirsToPrune) {
    try { rmdirSync(jobsDir) } catch {}
    try { rmdirSync(sessionDir) } catch {}
  }

  return { clearedFiles, freedBytes, skippedActive, failed }
}

async function collectOwnedLogsAsync(outputDirs) {
  const found = []
  for (const root of ownedRoots(outputDirs)) {
    let sessions
    try { sessions = await readdir(root, { withFileTypes: true }) } catch { continue }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      const sessionDir = join(root, session.name)
      const jobsDir = join(sessionDir, 'jobs')
      let entries
      try { entries = await readdir(jobsDir, { withFileTypes: true }) } catch { continue }
      for (const entry of entries) {
        if (!entry.isFile() || !isOwnedLogName(entry.name)) continue
        const path = join(jobsDir, entry.name)
        let size = 0
        try {
          const info = await stat(path)
          if (!info.isFile()) continue
          size = info.size
        } catch { continue }
        found.push({ path, size, jobsDir, sessionDir })
      }
    }
  }
  return found
}

export async function scanOwnedLogsAsync(outputDirs, activePaths) {
  const roots = ownedRoots(outputDirs)
  const entries = await collectOwnedLogsAsync(roots)
  let bytes = 0
  let activeFiles = 0
  for (const entry of entries) {
    bytes += entry.size
    if (activePaths !== undefined && activePaths.has(entry.path)) activeFiles += 1
  }
  return { dirs: roots, files: entries.length, bytes, activeFiles }
}

export async function clearOwnedLogsAsync(outputDirs, activePaths) {
  const entries = await collectOwnedLogsAsync(ownedRoots(outputDirs))
  const failed = []
  let clearedFiles = 0, freedBytes = 0, skippedActive = 0
  const dirsToPrune = new Map()
  for (const entry of entries) {
    if (activePaths !== undefined && activePaths.has(entry.path)) { skippedActive += 1; continue }
    try {
      await unlink(entry.path)
      clearedFiles += 1
      freedBytes += entry.size
      dirsToPrune.set(entry.jobsDir, entry.sessionDir)
    } catch (error) {
      failed.push({ file: entry.path, message: error instanceof Error ? error.message : String(error) })
    }
  }
  for (const [jobsDir, sessionDir] of dirsToPrune) {
    try { await rmdir(jobsDir) } catch {}
    try { await rmdir(sessionDir) } catch {}
  }
  return { clearedFiles, freedBytes, skippedActive, failed }
}
