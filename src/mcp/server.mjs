#!/usr/bin/env node
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { basename, resolve as toPath } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { GUIDE } from '../agents.mjs';
import { launchApp, startIsolated } from '../isolated.mjs';
import { findEndpoint } from '../shared-paths.mjs';
import { aboutSession } from './session.mjs';

const ISOLATED = process.argv.includes('--isolated') || process.env.PAIR_ISOLATED === '1';
const SHOW = process.argv.includes('--show');
let instance = null;

const waiting = new Map();
let socket = null;
let connecting = null;
let seq = 0;
const started = Date.now();

const dial = () =>
  new Promise((resolve, reject) => {
    const s = connect(findEndpoint(instance?.home));
    s.once('connect', () => resolve(s));
    s.once('error', reject);
  });

function launch() {
  if (!ISOLATED) return launchApp([], {}, { detached: true }).unref();
  instance?.stop();
  instance = startIsolated({ show: SHOW });
}

async function open(start) {
  let s = ISOLATED && !instance ? null : await dial().catch(() => null);
  if (!s && start) {
    launch();
    const end = Date.now() + 20_000;
    while (!s && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 200));
      s = await dial().catch(() => null);
    }
  }
  if (!s) throw new Error('could not start Pair Browser');
  let buffer = '';
  s.setEncoding('utf8');
  s.on('data', (chunk) => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const m = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    }
  });
  s.on('error', () => {});
  s.on('close', () => {
    socket = null;
    for (const done of waiting.values()) done({ error: 'Pair Browser was closed' });
    waiting.clear();
  });
  return s;
}

async function call(method, input) {
  const params = input.steps ? { ...input, steps: input.steps.map((s) => (s.files ? { ...s, files: s.files.map((f) => (f.startsWith('~') ? f : toPath(f))) } : s)) } : input;
  if (!socket) await connecting?.catch(() => {});
  if (!socket) await join(true);
  return send(method, params);
}

let told = '';
async function tell() {
  if (ISOLATED) return;
  const about = { ...(await aboutSession()), since: started };
  if (!socket || JSON.stringify(about) === told) return;
  told = JSON.stringify(about);
  send('session', about);
}

const join = (start) =>
  (connecting ??= open(start)
    .then((fresh) => {
      socket = fresh;
      const folder = process.cwd() === homedir() ? '' : basename(process.cwd());
      send('hello', { name: server.server.getClientVersion()?.name ?? 'Agent', folder });
      told = '';
      tell();
    })
    .finally(() => (connecting = null)));

function send(method, params) {
  return new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    socket.write(JSON.stringify({ id, method, params }) + '\n');
  });
}

function format(value) {
  if (typeof value.report === 'string') return value.report;
  if (typeof value.page !== 'string' && !Array.isArray(value.added)) return JSON.stringify(value);
  const { page, added, removed, ...head } = value;
  const parts = [JSON.stringify(head)];
  if (added?.length) parts.push('+ ' + added.join('\n+ '));
  if (removed?.length) parts.push('- ' + removed.join('\n- '));
  if (page) parts.push(page);
  return parts.join('\n');
}

const server = new McpServer(
  { name: 'pair-browser', version: '0.1.0' },
  {
    instructions: ISOLATED ? `${GUIDE}

This session has a private browser that is deleted at the end.` : GUIDE
  }
);

const tab = z.string().optional().describe('Tab id. Default: the latest tab of this session. "active": the tab the user is looking at (read-only)');
const target = z
  .union([
    z.string(),
    z.object({
      role: z.string().optional(),
      name: z.string().optional(),
      label: z.string().optional(),
      placeholder: z.string().optional(),
      text: z.string().optional(),
      css: z.string().optional(),
      ref: z.string().optional(),
      nth: z.number().int().optional(),
      within: z.string().optional().describe('ref or css of the container')
    })
  ])
  .describe('ref from a snapshot ("e12"), css, or {role,name} / {label} / {placeholder} / {text}; add nth / within when several match');

const step = z.object({
  do: z.enum(['click', 'fill', 'type', 'select', 'press', 'hover', 'drag', 'upload', 'drop', 'scroll', 'back', 'reload', 'wait', 'read']),
  target: target.optional(),
  value: z.union([z.string(), z.number(), z.array(z.string())]).optional().describe('fill: text ("" clears); select: option label; press: "Enter", "Mod+K" (Mod = Cmd on macOS, Ctrl elsewhere); scroll: pixels; wait: text to wait for'),
  to: target.optional().describe('drag: where to drop it'),
  files: z.array(z.string()).min(1).max(20).optional().describe('upload (target: file input or the button that opens the chooser) and drop (target: drop zone): paths in the temp folder or a configured fileRoots folder'),
  dialog: z.enum(['accept', 'dismiss']).optional().describe('answer to alert / confirm / prompt. Default: confirm is dismissed, the rest accepted'),
  dialog_text: z.string().optional(),
  double: z.boolean().optional(),
  right: z.boolean().optional()
});

const READ = { readOnlyHint: true };
const add = (name, description, inputSchema, annotations) =>
  server.registerTool(name, { description, inputSchema, annotations }, async (params) => {
    try {
      const r = await call(name, params);
      if (r.error) return { isError: true, content: [{ type: 'text', text: r.error }] };
      return { content: [{ type: 'text', text: format(r.result) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  });

add('login_as', 'Open a tab signed in as a test account, reusing the saved session when it is still valid. Needs a login function in config.mjs.', {
  account: z.string().describe('Test account, usually an email'),
  project: z.string().optional().describe('project name in config.mjs, when it lists several'),
  base: z.string().optional().describe('Site origin; default comes from config.mjs'),
  path: z.string().optional().describe('Page to open after sign-in')
});
add('open', 'Open a URL or path, wait until it settles, return the page content and the requests it made.', { url: z.string(), tab, new_tab: z.boolean().optional() });
add('snapshot', 'Read the page in compact form: controls with refs, tables as rows.', { tab, root: target.optional(), max_chars: z.number().int().optional(), max_rows: z.number().int().optional() }, READ);
add('act', 'Run a list of real user actions, waiting after each and stopping at the first failure. Add read steps to get the text or table rows of a target at that moment, and wait steps for something slow, instead of a separate evaluate. Returns what changed on the page (+ added, - removed), toasts, requests and errors.', {
  tab,
  steps: z.array(step).min(1).max(30),
  timeout: z.number().int().max(120_000).optional().describe('max ms to wait after each step, default 20000')
});
const widths = z.array(z.number().int().min(320).max(3840)).min(1).max(4).optional();
const themes = z.array(z.enum(['light', 'dark'])).min(1).max(2).optional();
add('check', 'Look over a whole page in one call: light and dark, computer and phone. Lists sideways scroll, clipped text, columns out of line, low contrast, console errors and failed requests in at most 15 lines, repeats counted once, with file:line on a dev server and a crop of each spot. Call it first after a change.', {
  url: z.string().optional().describe('page to open. Without it: the page as it is now, in its current theme, such as with a dialog open'),
  tab,
  themes: themes.describe('default light and dark when url is given'),
  widths: widths.describe('default 1440 and 390'),
  data: z.union([z.literal(true), z.array(z.enum(['empty', 'long_text', 'many_rows', 'missing_fields', 'error', 'slow'])).min(1)]).optional().describe('also reload the page with hard data made from its real responses. true = all six'),
  name: z.string().max(120).optional().describe('title in the report')
});
add('save_flow', 'Save the steps you just did in this tab, since the last open, as a named flow to run again. Passwords become vars. End with a wait step for the text that proves it worked.', {
  name: z.string(), tab, start: z.string().optional().describe('page to start at; default: the last one opened'), steps: z.array(step).min(1).max(200).optional().describe('instead of the steps you did')
});
add('run_flow', 'Run a saved flow. Says passed in one line, or which step failed and why, with a screenshot. Without a name: list the flows of this project.', {
  name: z.string().optional(), vars: z.record(z.string(), z.union([z.string(), z.number()])).optional().describe('values for {{name}} in the flow'), base: z.string().optional().describe('origin to run on, when not the current one'), tab
});
add('report', 'Write one HTML page for people: every check and run_flow of this session, passed or failed, with pictures.', { title: z.string().max(120) });
add('wait_for', 'Wait for text to appear (text) or disappear (gone), for an element, or for a GraphQL operation to finish.', { tab, text: z.string().optional(), gone: z.string().optional(), target: target.optional(), operation: z.string().optional(), since: z.number().optional(), timeout: z.number().int().max(120_000).optional() }, READ);
add('requests', 'GraphQL requests with variables, status and errors. since = the mark returned by act / open, to get only new ones.', { tab, since: z.number().optional(), operation: z.string().optional().describe('part of an operation name, or of the address of a REST request'), body: z.boolean().optional().describe('include the response'), all: z.boolean().optional().describe('include non-GraphQL requests'), limit: z.number().int().optional() }, READ);
add('console_errors', 'Console errors, exceptions, GraphQL and network failures, and the Vite error overlay.', { tab, since: z.number().optional() }, READ);
add('screenshot', 'Save a screenshot and return its path. widths captures several sizes; theme switches light / dark first.', { tab, path: z.string().optional().describe('.png inside an allowed folder'), target: target.optional(), full: z.boolean().optional(), widths: z.array(z.number().int().min(320).max(3840)).max(6).optional(), theme: z.enum(['light', 'dark']).optional() });
add('viewport', 'Set the tab viewport; omit width to follow the window.', { tab, width: z.number().int().min(320).max(3840).optional(), height: z.number().int().optional() });
add('inspect', 'Which React component renders this element and at which file:line (localhost dev server), plus computed style and size.', { tab, target }, READ);
add('get_selection', 'Get what the user picked in the browser, with their note, component, file:line and a screenshot. It can also be a screenshot they drew on (read the image at shot), or steps they recorded, which act accepts, up to 30 per call, starting at url. left_out lists secret fields they filled: ask them to type those.', { include_received: z.boolean().optional() });
add('mock_response', 'Mock responses in a tab, by GraphQL operation or by REST method + path. Pass the full list; an empty list removes all mocks.', {
  tab,
  mocks: z.array(z.object({ operation: z.string().optional(), path: z.string().startsWith('/').optional().describe('REST path without the query, such as /api/items'), method: z.string().optional().describe('default GET'), mode: z.enum(['error', 'http_error', 'network_error', 'empty', 'long_text', 'many_rows', 'missing_fields', 'slow', 'data']).describe('empty, long_text, many_rows and missing_fields change the real response'), message: z.string().optional(), status: z.number().int().optional(), delay_ms: z.number().int().max(60_000).optional(), data: z.any().optional(), rows: z.number().int().max(1000).optional().describe('many_rows: default 60') }).refine((m) => !!m.operation !== !!m.path, 'give operation or path'))
});
add('evaluate', 'Run JavaScript in one of your tabs and return its JSON value. For checks that snapshot and inspect cannot answer; use act for user actions.', { tab, script: z.string().max(20_000).describe('an expression or a function') });
add('emulate', 'Slow the network or CPU of a tab, or change its time zone or motion setting. Stays until changed.', {
  tab,
  network: z.enum(['normal', 'fast', 'slow', 'offline']).optional().describe('fast: average mobile'),
  cpu: z.number().min(1).max(20).optional().describe('how many times slower, 1 = normal'),
  timezone: z.string().optional().describe('such as Asia/Tokyo, "" to reset'),
  reduced_motion: z.boolean().optional()
});
add('measure', 'Reload the page and report load times, layout shift, blocking time, requests, memory and DOM size.', { tab });
add('audit', 'The details behind check, for one page: text with low contrast, controls without a name, cut-off text without a tooltip and sideways scrolling. themes and widths repeat it for each; keyboard: true also walks the page with Tab and lists stops whose focus cannot be seen.', {
  tab,
  themes: themes.describe('reloads the page in each theme, then puts the theme back'),
  widths,
  keyboard: z.boolean().optional()
});
add('compare', 'Compare two .png screenshots (percent changed, area, diff image), or two pages by address or tab id: headings, buttons, fields, tags and tables matched by role, with the differences in font, spacing, size and colour. Put the page to copy first.', { before: z.string(), after: z.string(), width: z.number().int().min(320).max(3840).optional().describe('pages only, default 1440') });
add('tabs', 'Open tabs with the folder, git branch and API of their dev server.', {}, READ);
add('close', 'Close one tab, or every tab of this session.', { tab });

const knock = () => (socket ? tell().catch(() => {}) : !connecting && join(false).catch(() => {}));
if (!ISOLATED)
  server.server.oninitialized = () => {
    knock();
    setInterval(knock, 5000).unref();
  };
await server.connect(new StdioServerTransport());
const leave = async () => {
  socket?.destroy();
  await instance?.stop();
  process.exit(0);
};
process.stdin.on('end', leave);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, leave);
