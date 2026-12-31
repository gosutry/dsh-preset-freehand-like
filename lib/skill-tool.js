/**
 * 沿用官方 dsh-tool-skill 工具定义与调用语义的 skill({ name }) 加载工具。
 *
 * 在插件内注册以复用 freehand-like-skills 的技能目录与 ctx.skills 注册表，
 * 不加载官方 dsh-tool-skill 插件，因此不会产生第二份技能目录或第二套 /name 逻辑。
 */

import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { SkillError, isModelInvocable, isSkillName, renderSkillContent } from '@deepseek-ai/dsh-skill'
import { canSwitchHosts, locatedResourceBase, usableSkill } from './host-policy.js'

export const SKILL_TOOL_NAME = 'skill'

async function lookupFor(ctx, agent, signal) {
  const workingDirectory = ctx.get?.('workingDirectory')
  if (workingDirectory === undefined) return { scope: agent, signal }
  const host = workingDirectory.host(agent.session)
  if (host === undefined) {
    return { cwd: await workingDirectory.ensure(agent, signal), scope: agent, signal }
  }
  return {
    cwd: host.cwd,
    host: host.id,
    ...(canSwitchHosts(ctx, agent) ? {} : { hostIsOnlyMachine: true }),
    scope: agent,
    signal,
  }
}

function skillNotFound(name) {
  return new SkillError('skill "' + name + '" is unknown or no longer available', 'SKILL_NOT_FOUND')
}

function skillNotModelInvocable(name) {
  return new SkillError('skill "' + name + '" is not available for model invocation', 'SKILL_NOT_MODEL_INVOCABLE')
}

export function installSkillTool(ctx) {
  ctx.inject(['tools', 'skills'], (toolCtx) => {
    const skills = toolCtx.skills
    const skillTool = defineTool({
      name: SKILL_TOOL_NAME,
      host: 'independent',
      description: 'Load the full instructions for a skill. Call it before acting on a task that names or clearly matches a skill in the session skill catalog.',
      parameters: {
        name: {
          type: 'string',
          required: true,
          description: 'The exact skill name from the available skills list.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: {
              type: 'string',
              required: true,
            },
            provider: {
              type: 'string',
              required: true,
            },
            resourceBase: {
              oneOf: [
                {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    kind: {
                      type: 'string',
                      required: true,
                      const: 'directory',
                    },
                    path: {
                      type: 'string',
                      required: true,
                    },
                    host: { type: 'string' },
                  },
                },
                {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    kind: {
                      type: 'string',
                      required: true,
                      const: 'url',
                    },
                    url: {
                      type: 'string',
                      required: true,
                    },
                  },
                },
                {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    kind: {
                      type: 'string',
                      required: true,
                      const: 'opaque',
                    },
                    description: {
                      type: 'string',
                      required: true,
                    },
                  },
                },
              ],
            },
            content: {
              type: 'string',
              required: true,
            },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: renderSkillContent(value),
        }],
      },
      async execute(args, exec) {
        if (!isSkillName(args.name)) {
          throw new ToolArgsError(['invalid skill name "' + args.name + '"'])
        }
        const lookup = exec.agent === undefined
          ? { signal: exec.signal }
          : await lookupFor(ctx, exec.agent, exec.signal)

        const summary = (await skills.list(lookup)).find(
          skill => skill.name === args.name && usableSkill(ctx, exec.agent, lookup, skill),
        )
        if (summary === undefined) throw skillNotFound(args.name)
        if (!isModelInvocable(summary)) throw skillNotModelInvocable(args.name)

        const skill = await skills.get(args.name, lookup)
        if (skill === undefined || !usableSkill(ctx, exec.agent, lookup, skill)) throw skillNotFound(args.name)
        if (!isModelInvocable(skill)) throw skillNotModelInvocable(args.name)

        return {
          name: skill.name,
          provider: skill.provider,
          ...locatedResourceBase(ctx, exec.agent, skill.resourceBase),
          content: skill.content,
        }
      },
      presentCall(args) {
        return {
          card: 'generic',
          title: 'Load skill ' + args.name,
          kind: 'read',
          rawInput: args.name,
        }
      },
    })
    toolCtx.tools.register(skillTool)
  })
}
