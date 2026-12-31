/**
 * freehand-like 完整工具输出日志。
 *
 * 监听后台 jobs 事件，把顶层与当前 preset 作用域的 shell 工具完整输出写入
 * <outputDir>/<sessionId>/jobs/<jobId>.log；当内存环形缓冲丢失或作业结束时，
 * 补拷 spill 文件，并在工具结果开头附加日志路径提示。
 */

import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

import { scopeOf } from '@deepseek-ai/dsh-scope'
import { DEFAULT_OUTPUT_DIR, PACKAGE_ROOT } from './log-cleanup.js'
import { getShellToolNamesForScope } from './shell-registry.js'

export const name = 'freehand-like-output-log'

export { DEFAULT_OUTPUT_DIR, PACKAGE_ROOT }

// 校验并规范化 output-log 配置，相对路径以包根目录为基准。
function validateConfig(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('freehand-like/output-log: config must be an object')
  }
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    throw new TypeError('freehand-like/output-log: enabled must be a boolean')
  }
  if (config.outputDir !== undefined && (typeof config.outputDir !== 'string' || config.outputDir.trim() === '')) {
    throw new TypeError('freehand-like/output-log: outputDir must be a non-empty string')
  }
  const outputDir = config.outputDir === undefined
    ? DEFAULT_OUTPUT_DIR
    : isAbsolute(config.outputDir)
      ? config.outputDir
      : resolve(PACKAGE_ROOT, config.outputDir)
  return { enabled: config.enabled !== false, outputDir }
}

const MAX_TRACKED_JOBS = 4096

function trimMap(map, limit = MAX_TRACKED_JOBS) {
  while (map.size > limit) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

// 把 sessionId / jobId 转成安全文件名片段，防止路径穿越。
function safeSegment(value, fallback = '_') {
  const text = typeof value === 'string' && value.length > 0 ? value : fallback
  const cleaned = text.replace(/[^A-Za-z0-9._-]/g, '_')
  return cleaned === '' || /^\.+$/.test(cleaned) ? fallback : cleaned
}

/** 计算某个作业的日志路径。 */
export function jobLogPath(outputDir, sessionId, jobId) {
  return join(outputDir, safeSegment(sessionId, '_unowned'), 'jobs', `${safeSegment(jobId)}.log`)
}

// 时间戳统一输出为 UTC ISO 字符串，缺失时写 (unknown)。
function utc(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : '(unknown)'
}

// 日志头：作业元数据、命令与输出分隔线。
function formatJobHeader(job, callId) {
  const lines = [
    '# freehand-like shell output log',
    `job_id: ${job.id}`,
    `session_id: ${job.owner ?? '(unowned)'}`,
    `kind: ${job.kind}`,
    `started_at: ${utc(job.startedAt)}`,
  ]
  if (typeof callId === 'string' && callId.length > 0) lines.push(`tool_call_id: ${callId}`)
  lines.push('command:', job.label, '--- output ---', '')
  return lines.join('\n')
}

// 日志尾：结束状态、退出码、原因及 spill 文件副本位置。
function formatJobFooter(job, cause, streamCopies) {
  const lines = [
    '',
    '--- status ---',
    `status: ${job.status}`,
    `finished_at: ${utc(job.finishedAt)}`,
    ...(job.exitCode === undefined ? [] : [`exit_code: ${job.exitCode}`]),
    ...(job.detail === undefined ? [] : [`detail: ${job.detail}`]),
    ...(cause === undefined ? [] : [`cause: ${cause}`]),
    ...streamCopies.length === 0 ? [] : ['complete_stream_files:'],
    ...streamCopies.map(copy => `  ${copy.label}: ${copy.path}`),
    '',
  ]
  return lines.join('\n')
}

/**
 * 生成给模型看的日志提示。
 * 主日志残缺而有 spill 旁路副本时，完整输出应指向旁路文件。
 */
export function formatLogNotice(info) {
  const mainPath = info !== null && typeof info === 'object' && typeof info.mainPath === 'string'
    ? info.mainPath
    : undefined
  const sidecars = info !== null && typeof info === 'object' && Array.isArray(info.sidecars)
    ? info.sidecars.filter(copy => copy !== null && typeof copy === 'object' && typeof copy.path === 'string')
    : []
  const status = info !== null && typeof info === 'object' && typeof info.status === 'string'
    ? info.status
    : undefined

  if (status === 'running' || status === 'stopping') {
    return mainPath === undefined ? '' : `[freehand-like live output: ${mainPath}]`
  }
  if (sidecars.length > 0) {
    const lines = [`[freehand-like full output: ${sidecars.map(copy => copy.path).join(', ')}]`]
    if (mainPath !== undefined) lines.push(`[freehand-like main log (partial): ${mainPath}]`)
    return lines.join('\n')
  }
  if (mainPath === undefined) return ''
  if (info !== null && typeof info === 'object' && info.lossy === true) {
    return `[freehand-like output log (incomplete; no spill file): ${mainPath}]`
  }
  if (info !== null && typeof info === 'object' && info.complete === true) {
    return `[freehand-like full output: ${mainPath}]`
  }
  return `[freehand-like output log: ${mainPath}]`
}

/**
 * 在工具结果第一个 text block 前插入日志提示。
 * 传入字符串时保持旧行为，传入状态对象时按主日志/旁路文件状态生成提示。
 */
export function withLogNotice(content, pathOrInfo) {
  const notice = typeof pathOrInfo === 'string'
    ? `[freehand-like full output: ${pathOrInfo}]`
    : formatLogNotice(pathOrInfo)
  const blocks = Array.isArray(content) ? content : []
  if (notice.length === 0) return blocks
  if (blocks.length > 0 && blocks[0] !== null && typeof blocks[0] === 'object' && blocks[0].type === 'text') {
    const first = blocks[0]
    const text = typeof first.text === 'string' && first.text.length > 0 ? `${notice}\n${first.text}` : notice
    return [{ ...first, text }, ...blocks.slice(1)]
  }
  return [{ type: 'text', text: notice }, ...blocks]
}

// 根据 spill 文件名推断通道标签（stdout / stderr / stream-N）。
function spillChannel(spillPath, index) {
  const base = basename(spillPath)
  if (/-stdout\.log$/i.test(base)) return 'stdout'
  if (/-stderr\.log$/i.test(base)) return 'stderr'
  return `stream-${index + 1}`
}

// 生成与主日志同目录的 sidecar 文件名。
function sidecarPath(state, label) {
  const stripped = state.path.endsWith('.log') ? state.path.slice(0, -4) : state.path
  return `${stripped}.${safeSegment(label, 'stream')}.log`
}

// 写入日志；已关闭或空内容直接忽略。
function writeState(state, text) {
  if (state.closed || typeof text !== 'string' || text.length === 0) return
  writeSync(state.fd, text)
}

// 把宿主 spill 文件复制到本插件日志目录，并登记为活动文件。
// 同一源文件只复制一次；每次调用返回该 job 当前全部旁路副本。
function copySpills(state, spillPaths, onFile) {
  if (!(state.copiedSources instanceof Set)) state.copiedSources = new Set()
  if (!Array.isArray(state.copies)) state.copies = []
  if (!(state.spillLabels instanceof Map)) state.spillLabels = new Map()
  if (!Array.isArray(spillPaths)) return state.copies
  for (let index = 0; index < spillPaths.length; index += 1) {
    const source = spillPaths[index]
    if (typeof source !== 'string' || source.length === 0) continue
    if (state.copiedSources.has(source)) continue
    const baseLabel = spillChannel(source, index)
    const count = (state.spillLabels.get(baseLabel) ?? 0) + 1
    state.spillLabels.set(baseLabel, count)
    const label = count === 1 ? baseLabel : `${baseLabel}-${count}`
    const destination = sidecarPath(state, label)
    try {
      if (typeof onFile === 'function') onFile(destination)
      copyFileSync(source, destination)
      state.copiedSources.add(source)
      state.copies.push({ label, path: destination })
      if (state.record !== undefined) state.record.sidecars = state.copies.slice()
    } catch {

    }
  }
  return state.copies
}

/**
 * 从上次游标继续读取作业输出并写入文件。
 * 若环形缓冲发生丢失或出现空洞，会写入可读的标记行。
 */
function drainJob(jobs, state) {
  let read
  try {
    read = jobs.readAt(state.jobId, state.cursor, state.owner)
  } catch (error) {
    state.warnedRead ??= false
    if (!state.warnedRead) {
      state.warnedRead = true
      state.logWarn(`failed to read job ${state.jobId} output: ${error instanceof Error ? error.message : String(error)}`)
    }
    return undefined
  }
  if (read.lossy && !state.lossy) {
    state.lossy = true
    if (state.record !== undefined) state.record.lossy = true
    writeState(state, '\n[freehand-like: in-memory output ring lost earlier bytes]\n')
  }
  for (const chunk of read.chunks) {
    if (chunk.gapBefore) writeState(state, `\n[freehand-like: output gap before byte ${chunk.at}]\n`)
    if (typeof chunk.text === 'string' && chunk.text.length > 0) writeState(state, chunk.text)
  }
  state.cursor = Math.max(state.cursor, read.next)
  return read
}

/**
 * 插件入口：订阅 jobs 事件、注册活动日志，并包装工具结果。
 */
export function apply(ctx, config = {}) {
  const options = validateConfig(config)
  if (!options.enabled) return

  // 当前 preset 生成代的作用域；shell 名从顶层 + 本作用域链实际注册结果取。
  const presetScope = scopeOf(ctx)

  // jobId -> 写入状态；jobPaths / logRecords 用于把工具调用与日志路径关联起来。
  const states = new Map()

  const jobPaths = new Map()

  // 作业结束后仍需保留的轻量日志元数据，供后续 job_output 提示使用。
  const logRecords = new Map()

  // toolCallId -> jobId；调用结束后仍能定位到对应的日志记录。
  const callPaths = new Map()

  const pendingCallIds = new Map()
  // 实际注册的工具名与作业 kind 都动态获取，不写死具体工具名。
  const callToolNames = new Map()
  const shellJobKinds = new Set()
  // 有 PTC 子调用的 run_code 父 callId；这类 run_code 不额外落外层日志。
  const runCodeParentsWithSubcalls = new Set()
  const isShellToolName = (name) => typeof name === 'string' && name.length > 0
    && getShellToolNamesForScope(presetScope).has(name)
  let disposed = false
  let hostSettings
  let jobsService

  const warn = (message) => { ctx.logger?.warn?.(`freehand-like/output-log: ${message}`) }

  // 把日志路径登记到设置服务，清理日志时会跳过这些活动文件。
  const trackActiveFile = (state, path) => {
    if (state.knownFiles === undefined) state.knownFiles = new Set()
    if (state.knownFiles.has(path)) return
    state.knownFiles.add(path)
    if (hostSettings === undefined || typeof hostSettings.registerActiveLog !== 'function') return
    const release = hostSettings.registerActiveLog(path)
    if (typeof release === 'function') state.activeReleases.push(release)
  }

  // 写结束标记、fsync、关闭文件描述符并释放活动日志登记。
  const closeState = (state, note) => {
    if (state.closed) return
    try {
      if (note !== undefined) writeState(state, note)
      fsyncSync(state.fd)
    } catch {}
    try { closeSync(state.fd) } catch {}
    state.closed = true
    if (Array.isArray(state.activeReleases)) {
      for (const release of state.activeReleases.splice(0)) {
        try { release() } catch {}
      }
    }
  }

  // 作业注册：创建日志文件并写入头部。
  const onRegistered = (job) => {
    if (disposed) return
    const pendingCallId = pendingCallIds.get(job.id)
    if (pendingCallId === undefined && !shellJobKinds.has(job.kind)) return
    const path = jobLogPath(options.outputDir, job.owner, job.id)
    try {
      mkdirSync(dirname(path), { recursive: true })
      const fd = openSync(path, 'w', 0o600)
      const record = {
        jobId: job.id,
        owner: job.owner,
        mainPath: path,
        status: typeof job.status === 'string' ? job.status : 'running',
        lossy: false,
        sidecars: [],
        complete: false,
      }
      const state = {
        jobId: job.id,
        owner: job.owner,
        path,
        fd,
        cursor: 0,
        lossy: false,
        closed: false,
        knownFiles: new Set(),
        activeReleases: [],
        copiedSources: new Set(),
        spillLabels: new Map(),
        copies: [],
        record,
      }
      writeState(state, formatJobHeader(job, pendingCallId))
      states.set(job.id, state)
      logRecords.set(job.id, record)
      trimMap(logRecords)
      trackActiveFile(state, path)
      jobPaths.set(job.id, path)
      trimMap(jobPaths)
      if (pendingCallId !== undefined) {
        callPaths.set(pendingCallId, job.id)
        pendingCallIds.delete(job.id)
      }
    } catch (error) {
      warn(`failed to create log for job ${job.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // 收到输出增量：按游标写入；发生 lossy 时补拷 spill 文件。
  const onOutput = (jobs, event) => {
    const state = states.get(event.id)
    if (state === undefined) return
    const read = drainJob(jobs, state)
    if (read?.lossy) {

      try {
        const spillPaths = jobs.get(event.id, state.owner)?.output.spillPaths
        if (Array.isArray(spillPaths) && spillPaths.length > 0) {
          copySpills(state, spillPaths, destination => trackActiveFile(state, destination))
        }
      } catch {}
    }
  }

  // 作业结束：读完剩余输出、补拷 spill、写尾部并关闭文件。
  const onSettled = (jobs, job, cause) => {
    const state = states.get(job.id)
    if (state === undefined) return
    let read
    try {
      read = drainJob(jobs, state)
    } catch (error) {
      warn(`failed to drain job ${job.id} at settlement: ${error instanceof Error ? error.message : String(error)}`)
    }
    const spillPaths = job.output?.spillPaths
    let copies = Array.isArray(state.copies) ? state.copies : []
    if (Array.isArray(spillPaths) && spillPaths.length > 0) {
      copies = copySpills(state, spillPaths, destination => trackActiveFile(state, destination))
    }
    if (state.record !== undefined) {
      state.record.status = typeof job.status === 'string' ? job.status : state.record.status
      state.record.lossy = state.lossy
      state.record.sidecars = copies.slice()
      state.record.complete = state.lossy !== true
    }
    writeState(state, formatJobFooter(job, cause, copies))
    closeState(state)
    states.delete(job.id)
  }

  // 向设置服务登记日志目录和活动日志，供清理接口使用。
  ctx.inject(['freehandLikeSettings'], (settingsCtx) => {
    try {
      hostSettings = settingsCtx.freehandLikeSettings
      if (hostSettings !== undefined && typeof hostSettings.registerOutputDir === 'function') {
        hostSettings.registerOutputDir(options.outputDir)
      }
      for (const state of states.values()) {
        if (state.knownFiles === undefined) continue
        for (const path of state.knownFiles) {
          if (typeof hostSettings?.registerActiveLog !== 'function') break
          const release = hostSettings.registerActiveLog(path)
          if (typeof release === 'function') state.activeReleases.push(release)
        }
      }
      settingsCtx.effect(() => () => { hostSettings = undefined }, 'freehand-like/output-log.settings')
    } catch (error) {
      warn(`settings service registration failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  // 订阅 jobs 事件流；owner 设为 scope，只接收当前作用域的作业。
  ctx.inject(['jobs'], (jobsCtx) => {
    const jobs = jobsCtx.jobs
    jobsService = jobs
    const subscribe = jobs.events.subscribe({ owners: 'scope' }, (event) => {
      try {
        if (event.type === 'registered') onRegistered(event.job)
        else if (event.type === 'output') onOutput(jobs, event)
        else if (event.type === 'settled') onSettled(jobs, event.job, event.cause)
      } catch (error) {
        warn(`job event handler failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
    jobsCtx.effect(() => () => {
      disposed = true
      jobsService = undefined
      try { subscribe() } catch {}
      for (const state of [...states.values()]) {
        closeState(state, '\n[freehand-like: log closed before job settlement]\n')
      }
      states.clear()
      logRecords.clear()
      callPaths.clear()
      pendingCallIds.clear()
      callToolNames.clear()
      shellJobKinds.clear()
    }, 'freehand-like/output-log.cleanup')
  })

  // 读取作业当前状态；仅用于提示判断，失败时不影响日志本身。
  const viewJob = (jobId, exec) => {
    try {
      return jobsService?.get?.(jobId, exec.agent?.id)
    } catch {
      return undefined
    }
  }

  // 根据 jobId 生成带状态和旁路文件信息的日志描述。
  const describeJobLog = (jobId, exec) => {
    if (typeof jobId !== 'string' || jobId.length === 0) return undefined
    const record = logRecords.get(jobId)
    if (record !== undefined) {
      const view = record.status === 'running' || record.status === 'stopping'
        ? viewJob(jobId, exec)
        : undefined
      return {
        jobId,
        mainPath: record.mainPath,
        sidecars: Array.isArray(record.sidecars) ? record.sidecars.slice() : [],
        status: typeof view?.status === 'string' ? view.status : record.status,
        lossy: record.lossy,
        complete: record.complete,
      }
    }
    const mainPath = jobPaths.get(jobId) ?? (typeof exec.agent?.id === 'string' && exec.agent.id.length > 0
      ? jobLogPath(options.outputDir, exec.agent.id, jobId)
      : undefined)
    if (mainPath === undefined) return undefined
    const view = viewJob(jobId, exec)
    return {
      jobId,
      mainPath,
      sidecars: [],
      status: typeof view?.status === 'string' ? view.status : undefined,
      lossy: undefined,
      complete: false,
    }
  }

  // 根据工具调用或返回的 jobId 找到对应日志记录。
  const logInfoFor = (exec, result) => {
    const directJobId = callPaths.get(exec.callId)
    if (directJobId !== undefined) {
      callPaths.delete(exec.callId)
      return describeJobLog(directJobId, exec)
    }
    if (!result.isError && result.value !== null && typeof result.value === 'object') {
      const jobId = result.value.jobId
      if (typeof jobId === 'string' && jobId.length > 0 && logRecords.has(jobId)) {
        return describeJobLog(jobId, exec)
      }
    }
    const args = exec.arguments
    const jobId = args !== null && typeof args === 'object' ? args.job_id : undefined
    if (typeof jobId === 'string' && jobId.length > 0 && logRecords.has(jobId)) {
      return describeJobLog(jobId, exec)
    }
    return undefined
  }

  // 记住有 PTC 子调用的父调用，用于判断 run_code 是否只做了纯程序输出。
  const rememberSubcallParent = (parentCallId) => {
    if (typeof parentCallId !== "string" || parentCallId.length === 0) return
    runCodeParentsWithSubcalls.add(parentCallId)
    if (runCodeParentsWithSubcalls.size > 4096) {
      const oldest = runCodeParentsWithSubcalls.values().next().value
      if (oldest !== undefined) runCodeParentsWithSubcalls.delete(oldest)
    }
  }

  // 记住一次调用对应的工具名。原生顶层调用用 tool/call；
  // PTC 子调用用 tool/ptc-dispatch-start（字段是 subCallId 和 name）。
  const rememberCallTool = (callId, toolName) => {
    if (typeof callId !== 'string' || callId.length === 0) return
    if (typeof toolName !== 'string' || toolName.length === 0) return
    callToolNames.set(callId, toolName)
    if (callToolNames.size > 4096) {
      const oldest = callToolNames.keys().next().value
      if (oldest !== undefined) callToolNames.delete(oldest)
    }
  }

  // 从会话事件中记住 jobId 与 toolCallId 的对应关系，供结果包装使用。
  ctx.on('session/event', (_session, event) => {
    if (event.type === 'tool/call') {
      rememberCallTool(event.data?.callId, event.data?.name)
      return
    }
    if (event.type === 'tool/ptc-dispatch-start') {
      rememberSubcallParent(event.data?.parentCallId)
      rememberCallTool(event.data?.subCallId, event.data?.name)
      return
    }
    if (event.type !== 'job/registered') return
    const data = event.data
    const callId = data?.toolCall?.callId
    if (typeof callId !== 'string' || callId.length === 0) return
    const toolName = callToolNames.get(callId)
    const shell = isShellToolName(toolName)
    if (shell && typeof data.kind === 'string') shellJobKinds.add(data.kind)
    if (!shell && !shellJobKinds.has(data.kind)) return
    callToolNames.delete(callId)
    const existing = jobPaths.get(data.jobId)
    if (existing !== undefined) {
      callPaths.set(callId, data.jobId)
      return
    }
    pendingCallIds.set(data.jobId, callId)
    trimMap(pendingCallIds)
  })

  // 仅当 run_code 没调用任何子工具、且自身有实际输出时，才把外层程序输出落盘。
  const contentText = (content) => {
    const parts = []
    for (const block of Array.isArray(content) ? content : []) {
      if (block === null || typeof block !== "object") continue
      if (block.type === "text" && typeof block.text === "string") parts.push(block.text)
      else if (block.type === "image") parts.push("[image]")
    }
    return parts.join("\n")
  }

  const meaningfulRunCodeOutput = (content) => {
    const text = contentText(content).trim()
    return text.length > 0 && text !== "(run_code completed with no output)"
  }

  const formatRunCodeLog = (exec, output) => {
    const args = exec.arguments !== null && typeof exec.arguments === "object" ? exec.arguments : {}
    const description = typeof args.description === "string" ? args.description : ""
    const code = typeof args.code === "string" ? args.code : ""
    return [
      "# freehand-like run_code output log",
      "call_id: " + String(exec.callId ?? ""),
      "session_id: " + String(exec.agent?.id ?? ""),
      "kind: run_code",
      "description: " + description,
      "--- program ---",
      code,
      "--- output ---",
      output,
      "",
    ].join("\n")
  }

  // 在工具结果被接受后追加日志提示；主日志残缺时明确指向 spill 旁路。
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const originalContent = result.content
    const decision = await next()
    const hadSubcalls = runCodeParentsWithSubcalls.delete(exec.callId)
    if (decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
    if (disposed) return decision
    if (exec.name === "run_code" && !hadSubcalls) {
      if (!meaningfulRunCodeOutput(originalContent)) return decision
      try {
        const sessionId = typeof exec.agent?.id === "string" && exec.agent.id.length > 0 ? exec.agent.id : "_unowned"
        const path = join(
          options.outputDir,
          safeSegment(sessionId, "_unowned"),
          "jobs",
          "run_code-" + safeSegment(exec.callId, "call") + ".log",
        )
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, formatRunCodeLog(exec, contentText(originalContent)), { mode: 0o600 })
        const content = decision.content ?? result.content
        return { ...decision, content: withLogNotice(content, { mainPath: path, status: "completed", complete: true, lossy: false }) }
      } catch (error) {
        warn("run_code log failed: " + (error instanceof Error ? error.message : String(error)))
        return decision
      }
    }
    try {
      const info = logInfoFor(exec, result)
      if (info === undefined) return decision
      const mainPath = typeof info.mainPath === 'string' && existsSync(info.mainPath) ? info.mainPath : undefined
      const sidecars = Array.isArray(info.sidecars)
        ? info.sidecars.filter(copy => copy !== null && typeof copy === 'object'
            && typeof copy.path === 'string' && existsSync(copy.path))
        : []
      if (mainPath === undefined && sidecars.length === 0) return decision
      const content = decision.content ?? result.content
      return { ...decision, content: withLogNotice(content, { ...info, mainPath, sidecars }) }
    } catch (error) {
      warn(`model notice failed: ${error instanceof Error ? error.message : String(error)}`)
      return decision
    }
  }, { prepend: true })
}
