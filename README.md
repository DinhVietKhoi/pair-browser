<img src="assets/icon.png" width="112" alt="">

# Pair Browser

A desktop browser for building web apps with a coding agent. You click an element and write what should change. The agent gets the React component, the source file and line, the styles and a screenshot, then edits the code and checks the result in its own tab.

[Tiếng Việt](README.vi.md)

![Pair Browser start page](assets/start.png)

## The problem

Your everyday browser holds your mail, your chats and your personal accounts. It is also where you build and test, and where your agent works. That causes trouble for both of you.

**For you**

- To report a UI problem you describe it in words or paste a screenshot. The agent then searches the code for the right component and sometimes picks the wrong one.
- Work tabs, personal tabs, extensions and accounts share one window.
- With several git worktrees running, `localhost:3000` does not say which branch you are looking at.
- Console errors, failed requests and build errors sit in different places, and you copy them by hand.

**For your agent**

- General browser tools work one click at a time. Each click needs a fresh page snapshot, and each snapshot costs tokens.
- Agents sharing one browser share cookies, so one sign-in can log another out.
- Nothing stops an agent from opening production.
- Tokens in URLs and responses can end up in the conversation.

## What it does about it

| Problem | In Pair Browser |
|---|---|
| Describing UI in words | Press **Show agent**, click an element, add a note, press Send. The agent reads component, `file:line`, styles and screenshot. |
| Mixed-up tabs | A separate app with its own cookies. Agent tabs are marked and kept apart from yours. |
| You can't see what the agent is doing | The agent has its own named cursor. Open its tab and watch it move, click and type. |
| Which branch is this? | The address bar shows the git branch of the dev server. The start page lists the servers that are running. |
| Errors in many places | **Issues** gathers console, exception, network and GraphQL errors. One button sends them to the agent. |
| One click per call | `act` runs a whole list of steps, waits after each and returns only what changed, plus toasts, requests and errors. |
| Agents logging each other out | Every account has its own cookie jar. Two agents cannot use the same account at once. |
| Production accidents | Agents open only the hosts you allow. Blocked hosts never load, for them or for you. |
| Leaked tokens | JWTs and token fields are hidden before a result reaches the agent. |

It also fakes GraphQL responses (error, empty, slow) without code changes, shows a page at fixed widths, compares two screenshots, and follows a test run.

## For web development

- **Profiles**: be several people on one site at once, each with its own sign-ins. Give each a name and a color, see which Google account it uses, switch between them, and show only the tabs of the one in use. Pair Browser asks Google for the account's name and picture only when that profile is signed in to Google.
- **Grid**: up to nine live tabs side by side (⌘⇧G), or one page at desktop, tablet and phone size.
- **Commands**: type `>` in the address bar to open the page as another profile or on another environment, slow the network down, go offline, or switch light and dark.
- **Requests** lists GraphQL and REST calls with what was sent and returned. Fake an error, an empty or a slow response with one click, or copy the call as cURL.
- **Storage** shows cookies, local and session storage, and lets you change them. Agents cannot open it, but `evaluate` reaches the storage of their own tabs.
- **React components**: the official React DevTools (components and profiler) for the page, in its own window. The page reloads once when you open it.
- **Record steps**: do something once, then run it again or hand the steps to your agent. Password, card, one-time-code and API-key fields are left out when the page marks or names them as such; look through the steps before you send them.
- **Draw on a screenshot** (⌘⇧S): boxes, arrows, numbers and cover-ups, then send, copy or save.
- JSON opens as a tree.

## For everyday browsing

- **Block ads** is a switch in the bar. It covers YouTube too, with the open source Ghostery engine and public filter lists. Your dev hosts are left alone.
- **Saved passwords** are encrypted with the system keychain, filled after your first click or key press on the page, and imported from a CSV file of another browser. Agents never get them.
- **Dangerous sites** on public phishing and malware lists are stopped before they load.
- **Background tabs sleep** after 10 minutes and give their memory back. A tab stays awake while it plays sound, uses the camera, holds something you typed or ticked, or asks before leaving.
- Tabs come back after a restart. Only the one you were on is loaded.
- **Pinned tabs**, and **tab sets**: save the open tabs under a name and open them all again later. Right-click a tab for more.
- **Sync** keeps bookmarks, tab sets, environments and profile names the same on your computers through a folder in your own iCloud, Google Drive, Dropbox or OneDrive. There is no account and no server. Passwords, sign-ins and history are not synced, and the files in that folder are not encrypted.
- **Address bar**: `@yt cats` searches YouTube (also `@gh`, `@maps`, `@img`, `@wiki`, `@npm`, `@mdn`, `@so`), `12*3.5` shows the result, and `>` lists every command: another search engine, video speed, save as PDF, copy a link without tracking, close duplicate tabs.
- **Reading view** shows only the article. **Translate with Google** opens a translated copy; it sends the page address to Google, so it is off for private profiles and dev sites.
- Drag tabs to reorder them, private tabs, history (⌘Y), downloads (⌘J), bookmarks with import from Chrome, Brave, Cốc Cốc and Edge, find in page, picture in picture, full-page screenshots, color picker, per-site data clearing, permission prompts, and pop-ups only after a click.
- On ordinary sites the dev panel disappears and nothing is recorded.

## Memory

Six identical pages, empty profiles, measured one browser at a time on a 16 GB Mac, in four rounds (macOS `footprint`, all processes). Pages change between rounds, so compare within a column of the same round only.

| | Round 1 | Round 2 | Round 3 | Round 4 (current version) |
|---|---|---|---|---|
| Pair Browser | 807 MB | 835 MB | 661 MB | 743 MB |
| Pair Browser, background tabs asleep | 388 MB | 485 MB | 455 MB | 535 MB |
| Brave | 957 MB | 1,048 MB | 1,654 MB | 988 MB |
| Chrome | 1,451 MB | not measured | 1,783 MB | not measured |
| Cốc Cốc | 1,791 MB | not measured | not measured | not measured |

The app speaks English and Vietnamese. It follows the language of your computer; change it in **Settings > General > Language**.

For many tabs there is the **light grid**: the page you use runs, the others are pictures that sleep. Measured with Wikipedia articles, the grid open:

| | All running | Light grid, tabs asleep |
|---|---|---|
| 20 tabs | 2,243 MB | 406 MB |
| 50 tabs | 7,370 MB | 294 MB |

A sleeping tab does nothing until you click it. For a chat or a dashboard, right-click the tab and choose **Keep Running in the Background**.

It is the same engine, so a heavy page still costs about the same. The difference is in what surrounds it. Chrome and Brave can also put tabs to sleep; that was not compared.

## What it does not do

- No extensions, no passkeys, and no DRM video (Netflix, Spotify).
- The list of dangerous sites is smaller than Google Safe Browsing, which Chrome uses.
- Updates wait for your click: the app shows **Update**, downloads the new version, checks it and restarts. Do it soon, because Chromium security fixes arrive only that way. The `.deb` opens the download page instead. The check asks GitHub twice a day; turn it off with `checkUpdates: false`.
- Windows builds have not been run by hand yet.
- Toasts are recognised for Ant Design, loading states for Ant Design and `aria-busy`. With other libraries the agent waits for the network and the page to go quiet.
- `file:line` needs a Vite dev server on localhost and React 19 in development mode. Elsewhere you still get the element, styles and screenshot.
- It cannot push a message into your agent. Send copies a message for you to paste.
- It does not replace a last check in the browser your users have.

## Install

Download the file for your system from [Releases](https://github.com/DinhVietKhoi/pair-browser/releases): `.dmg` for macOS, `.exe` for Windows, `.AppImage` or `.deb` for Linux.

The builds are not signed by Apple or Microsoft, so the first start is blocked. You do this once; later updates install from inside the app.

- **macOS, "Apple could not verify…"**: open **System Settings > Privacy & Security**, scroll to Security and choose **Open Anyway**.
- **macOS asks about your Desktop or Documents folder**: only after you choose **Show branch names** or load test results, because your project is in that folder. It asks again after an update, since the app is not signed.
- **macOS, "is damaged"**: choose Cancel, then run `xattr -dr com.apple.quarantine "/Applications/Pair Browser.app"` in a terminal. It removes the "downloaded from the internet" mark.
- **Windows, SmartScreen**: choose **More info**, then **Run anyway**.
- **Linux AppImage**: `chmod +x` the file, then open it.

From source (Node 22 or newer):

```sh
npm install
npm start
```

## Connect your agent

Open **Settings > Agents** (⌘,) and press **Copy message**. Paste it in the chat of your agent and it connects itself. To do it by hand, the same page copies the command for Claude Code, Codex, Gemini CLI and VS Code, and the settings for Cursor or any other agent that runs local MCP servers.

You do this once. Then:

- An agent shows up in the toolbar as soon as its session starts, with the folder it works in.
- When the app is closed, the agent opens it with its first call.
- Every agent gets the same working rules through MCP, so you write none yourself. If your agent ignores them, **Copy rules** gives you the text for `AGENTS.md` or its own rules file.

## Use it

1. Start your dev server and choose it on the start page.
2. Press **⌘⇧E**, click an element, write what should change, press **Send**.
3. Paste into your agent. If your agent is connected, Send copies a short message that makes it read your note. Otherwise it copies the whole note.

| Shortcut | |
|---|---|
| ⌘⇧E | Show the agent an element |
| ⌘L | Address bar |
| ⌘⇧P | Commands |
| ⌘⇧G | Tabs or profiles side by side |
| ⌘⇧N | Private tab |
| ⌘Y / ⌘J | History / downloads |
| ⌘T / ⌘W | New tab / close tab |
| ⌘⇧T | Reopen the last closed tab |
| ⌘1 to ⌘9 | Go to a tab |
| ⌘F | Find in page |
| ⌘D | Bookmark |
| ⌘+ / ⌘- / ⌘0 | Zoom |
| ⌘R | Reload |
| ⌘⌥I | DevTools |
| ⌘, | Settings |

On Windows and Linux use Ctrl; history is Ctrl+H. DevTools is Ctrl+Shift+I.

## Tools for the agent

| Tool | |
|---|---|
| `get_selection` | What you picked, with your note |
| `inspect` | Component, `file:line`, styles and size of an element |
| `open`, `login_as`, `tabs`, `close` | Tabs and test accounts |
| `act` | A list of clicks, typing, selects, key presses, drags, file uploads and answers to confirm boxes in one call, with steps that wait for something or read text and table rows |
| `audit` | Low contrast, controls without a name, cut-off text, sideways scrolling and focus you cannot see, in light and dark and at several widths |
| `snapshot`, `wait_for` | Read the page, wait for something |
| `requests`, `console_errors` | GraphQL and REST traffic, filtered by operation name or address, and errors |
| `mock_response` | Fake GraphQL or REST responses |
| `evaluate` | Run JavaScript in the agent's own tab |
| `emulate` | Slow network or CPU, offline, time zone, reduced motion |
| `measure` | Load times, layout shift, blocking time, memory, DOM size |
| `screenshot`, `viewport`, `compare` | Images, sizes and before / after |

Agents act only in their own tabs. Of yours, they can read the ones on hosts in `agentHosts`; everything else you browse is invisible to them. Tabs of a `private` profile are closed to them.

Files to upload must be in the temp folder, `shotsDir` or a folder listed in `fileRoots`.

### Tests in the background

Add `--isolated` to the MCP command and each agent session gets its own hidden browser with empty cookies, deleted when the session ends. Several agents can then test at once. Add `--show` to watch. `config.mjs` still applies; saved profiles and their sign-ins do not.

Playwright scripts run in it too. The file is in the app's data folder after the first start:

```js
import { launch } from '<data folder>/playwright.mjs';
const browser = await launch(chromium); // instead of chromium.launch()
const context = await browser.newContext();
```

Pages are ordinary Playwright pages. Contexts support cookies, routes, init scripts, events and `waitForEvent`, popups, permissions, offline mode, `storageState`, `request`, time zone, locale, viewport, device scale, `ignoreHTTPSErrors` and `baseURL`. An option that is not supported, such as video, throws an error instead of being ignored. There is no tracing.

## Configure

Without configuration agents can open localhost only. To allow other hosts, block production, add sign-in for test accounts or show test progress, copy [`config.example.mjs`](config.example.mjs) to:

| | |
|---|---|
| macOS | `~/Library/Application Support/pair-browser/config.mjs` |
| Windows | `%APPDATA%\pair-browser\config.mjs` |
| Linux | `~/.config/pair-browser/config.mjs` |

That file runs as code inside the app, so keep it to code you trust. It lives outside this repository, which keeps your hosts and accounts out of git.

## How the source line is found

React 19 no longer stores source positions on elements, but in development it keeps the stack of where each element was created. Pair Browser reads that stack and follows the source map Vite serves. Some Babel setups lose their part of the map. In that case it runs the React Compiler step again on your file and uses the result only if it matches the served code exactly. If it cannot be sure of the line, it gives you the file alone.

## Security

- The app talks to the MCP server over a Unix socket that only your user can open, or on Windows a named pipe with a random name kept in your profile. It listens on no network port.
- The app itself goes online at start and a few times a day for the ad filters and the lists of dangerous sites. Addresses you visit are checked on your computer and sent nowhere.
- Agents cannot follow a link or redirect to a host outside `agentHosts`, read your clipboard, or see what another site did in a tab before it came to a dev page.
- Hiding tokens is a safety net and works by pattern. Use test accounts.
- Page content comes from the web. Treat it as untrusted, as you would in any agent browser.

## Tests

```sh
npm test
```

The tests start the app without a window and drive it through the MCP server. On a Mac, `test/window.test.mjs` also checks pictures of a real window that stays off the screen.

## License

[MIT](LICENSE)
