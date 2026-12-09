// MCP tool surface (ARCHITECTURE §7): thin wrapper over the shared service-tool
// registry in ai/tools.ts. Only `serviceTools` is exposed — the four render/ask
// tools (render_chart, render_table, propose_action, ask_user_question) are
// chat-UI concerns and never appear on this surface (PRD §10 non-goal).
// Write tools register only when allowWrites (HEARTH_MCP_ENABLE_WRITE, read in
// index.ts) is set.
//
// Rental | Home (docs/PLAN-MYHOME.md §3): every tool takes an optional `mode`
// argument and the side a call runs on is resolved PER CALL, so one connector
// can answer both "who's late on rent?" and "what's my home equity?". The tool
// list is static per connection, so side scoping (Rental-only tools in Home,
// Home-only tools in Rental) is enforced at call time, not by hiding tools.
import { AccountModeSchema, type AccountMode } from '@hearth/shared';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { HOME_ONLY_TOOLS, RENTAL_ONLY_TOOLS, serviceTools, type ServiceToolDef } from '../ai/tools';
import { HttpError } from '../lib/errors';
import type { McpSpace, McpSpaceResolver } from './index';

/**
 * Audit coverage per write tool lives in the services (each audits its own
 * action — transaction.created, rent_payment.recorded, report.generated,
 * report.emailed, insight.dismissed, …). The MCP layer only supplies the
 * actor ('system': a machine client invoked the tool) so nothing double-logs.
 */
export interface McpToolOptions {
  accountId: string;
  allowWrites: boolean;
  /** Names hidden from the tool list for this caller's role. A list filter
   *  only: which side's tools may run is enforced per call. */
  deniedTools?: Set<string>;
  /** The connection's own side. Defaults to 'rental'. */
  defaultMode?: AccountMode;
  /** Resolves the account + denied tool names for a side, per call. Without
   *  one, only the connection's own side is reachable. */
  resolveSpace?: McpSpaceResolver;
}

const MODE_HELP = (mode: AccountMode) =>
  `Which side of the user's account: 'rental' (their rental properties) or 'home' (the house they live in). Defaults to '${mode}'.`;

/** Side a tool implies when the caller doesn't say. */
function toolDefaultMode(tool: ServiceToolDef, fallback: AccountMode): AccountMode {
  if (HOME_ONLY_TOOLS.has(tool.name)) return 'home';
  if (RENTAL_ONLY_TOOLS.has(tool.name)) return 'rental';
  return fallback;
}

/** The original description stays first and unchanged; the appended sentence
 *  tells the caller that there is a side to pick. */
function describeTool(tool: ServiceToolDef): string {
  if (HOME_ONLY_TOOLS.has(tool.name)) return `${tool.description} Runs on the Home side.`;
  if (RENTAL_ONLY_TOOLS.has(tool.name)) return `${tool.description} Rental side only.`;
  return `${tool.description} Pass mode: 'home' for the user's own house.`;
}

function errorResult(text: string) {
  return { isError: true, content: [{ type: 'text' as const, text }] };
}

function deniedMessage(tool: ServiceToolDef, mode: AccountMode): string {
  if (HOME_ONLY_TOOLS.has(tool.name) && mode === 'rental') {
    return `${tool.name} runs on the Home side — call it with mode: 'home'.`;
  }
  if (RENTAL_ONLY_TOOLS.has(tool.name) && mode === 'home') {
    return `${tool.name} is Rental-side only — call it with mode: 'rental'.`;
  }
  return `You don't have permission to run ${tool.name}.`;
}

export function registerMcpTools(
  server: McpServer,
  { accountId, allowWrites, deniedTools, defaultMode = 'rental', resolveSpace }: McpToolOptions,
): void {
  // Without a resolver only the connection's own side is reachable: asking for
  // the other one is an error, never a silent fallback to the wrong books.
  const spaceFor = async (mode: AccountMode): Promise<McpSpace | null> => {
    if (resolveSpace) return resolveSpace(mode);
    if (mode === defaultMode) return { accountId, deniedTools: deniedTools ?? new Set() };
    return null;
  };

  for (const tool of serviceTools) {
    if (tool.write && !allowWrites) continue;
    if (deniedTools?.has(tool.name)) continue;
    const toolDefault = toolDefaultMode(tool, defaultMode);
    // Every registry schema is a z.object today; anything else keeps its
    // schema and runs on its default side.
    const takesMode = tool.inputSchema instanceof z.ZodObject;
    const schema = takesMode
      ? (tool.inputSchema as z.AnyZodObject).extend({
          mode: AccountModeSchema.optional().describe(MODE_HELP(toolDefault)),
        })
      : tool.inputSchema;

    server.registerTool(
      tool.name,
      { description: describeTool(tool), inputSchema: schema },
      async (args: unknown) => {
        // Re-parse to apply zod defaults/stripping regardless of SDK version.
        const parsed = schema.parse(args ?? {}) as Record<string, unknown>;
        let input: unknown = parsed;
        let mode = toolDefault;
        if (takesMode) {
          const { mode: rawMode, ...rest } = parsed;
          input = rest;
          mode = (rawMode as AccountMode | undefined) ?? toolDefault;
        }

        let space: McpSpace | null;
        try {
          space = await spaceFor(mode);
        } catch (err) {
          if (err instanceof HttpError) return errorResult(err.message);
          throw err;
        }
        if (!space) {
          return errorResult(
            `The ${mode === 'home' ? 'Home' : 'Rental'} side isn't available on this connection.`,
          );
        }
        if (space.deniedTools.has(tool.name)) return errorResult(deniedMessage(tool, mode));

        const result = await tool.execute(space.accountId, input, 'system');
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
        };
      },
    );
  }
}
