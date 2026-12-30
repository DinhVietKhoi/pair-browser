<div align="center">

<img src="assets/icon.png" width="104" alt="">

# Pair Browser

### Point at the bug. Your agent fixes it.

A browser for you and your coding agent. Works with Claude Code, Codex, Gemini CLI, VS Code and any other agent that speaks MCP.

**macOS · Windows · Linux · open source**

[**Install**](#install) · [Connect your agent](#connect-your-agent) · [Tiếng Việt](README.vi.md)

</div>

![A cart page with a checkout button that sticks out of its box. The side panel names the component, CheckoutButton, above a note asking to line it up.](assets/demo.png)

You know which button is broken. Your agent does not. So you type *"the green one, bottom right, no, the other one"*, paste a screenshot, and watch it edit the wrong file.

**Here you just click it:**

1. **Click** the button that looks wrong.
2. **Write** "line this up".
3. **Paste** into your agent. It gets the React component, the styles and a screenshot. With Vite and React 19 it also gets the exact file and line.

Then it fixes the code and checks the result in its own tab, while you watch its cursor move.

## Why you will want it

| Today | With Pair Browser |
|---|---|
| You describe the UI in words | Click it. The agent gets the component, styles and a screenshot |
| "What is it doing in there?" | The agent has its own named cursor. Watch it move, click and type |
| Log out, log in as admin, log out again | Admin on the left, customer on the right, both signed in |
| Copy errors from three DevTools tabs | **Issues** collects them. One button sends them all |
| Which branch is `localhost:3000`? | The git branch is in the address bar |
| Your agents log each other out | Every test account has its own cookies |
| "Did it just open production?" | Agents open only the sites you allow |
| Tokens end up in the chat | JWTs and token fields are hidden before the agent sees them |
| Every click costs the agent a new snapshot | One call runs a whole list of steps and returns only what changed |

**And you can stay in it all day.** Ad blocking that covers YouTube, saved passwords, bookmarks from your old browser, picture in picture and tabs that sleep are built in. In four rounds of [measurements](#memory) it used less memory than Brave each time.

It has no extensions and plays no Netflix. See [what it does not do](#what-it-does-not-do) before you switch.

## For web development

- **Profiles**: be several people on one site at once, each with its own sign-ins. Give each a name and a color, see which Google account it uses, and switch between them: tabs are grouped by profile, and the group in use is open. Pair Browser asks Google for the account's name and picture only when that profile is signed in to Google.
- **Grid**: tabs side by side, nine to a page (⌘⇧G), or one page at desktop, tablet and phone size.
- **Commands**: type `>` in the address bar to open the page as another profile or on another environment, slow the network down, go offline, or switch light and dark.
- **Requests** lists GraphQL and REST calls with what was sent and returned. Fake an error, an empty or a slow response with one click, or copy the call as cURL.
- **Storage** shows cookies, local and session storage, and lets you change them. Agents cannot open it, but `evaluate` reaches the storage of their own tabs.
- **React components**: the official React DevTools (components and profiler) for the page, in its own window. The page reloads once when you open it.
- **Record steps**: do something once, then run it again or hand the steps to your agent. Password, card, one-time-code and API-key fields are left out when the page marks or names them as such; look through the steps before you send them.
- **Draw on a screenshot** (⌘⇧S): boxes, arrows, numbers and cover-ups, then send, copy or save.
- JSON opens as a tree.

## For everyday browsing

- **English and Vietnamese**, following the language of your computer. Change it in **Settings > General > Language**.
- **Tools** in the bar lists the grid, ad blocking, picture in picture, the side panel and more, each with a line that says what it does. Pin the ones you use and their icons stay in the bar.
- **Block ads** is a switch in Tools. It covers YouTube too, with the open source Ghostery engine and public filter lists. Your dev hosts are left alone.
- **Saved passwords** are encrypted with the system keychain, filled after your first click or key press on the page, and imported from a CSV file of another browser. Agents never get them.
- **Dangerous sites** on public phishing and malware lists are stopped before they load.
- **Background tabs sleep** after 10 minutes and give their memory back. A tab stays awake while it plays sound, uses the camera, holds something you typed or ticked, or asks before leaving.
- Tabs come back after a restart. Only the one you were on is loaded.
- **Pinned tabs**, and **tab sets**: save the open tabs under a name and open them all again later. Right-click a tab for more.
- **Sync** keeps bookmarks, tab sets, environments and profile names the same on your computers through a folder in your own iCloud, Google Drive, Dropbox or OneDrive. There is no account and no server. Passwords, sign-ins and history are not synced, and the files in that folder are not encrypted.
- **Address bar**: `@yt cats` searches YouTube (also `@gh`, `@maps`, `@img`, `@wiki`, `@npm`, `@mdn`, `@so`), `12*3.5` shows the result, and `>` lists every command: another search engine, video speed, save as PDF, copy a link without tracking, close duplicate tabs.
- **Reading view** shows only the article. **Translate with Google** opens a translated copy; it sends the page address to Google, so it is off for private profiles and dev sites.
- Drag tabs to reorder them, private tabs, history (⌘Y), downloads (⌘J), bookmarks in a bar under the address (⇧⌘B hides it) with import from Chrome, Brave, Cốc Cốc and Edge, find in page, picture in picture, full-page screenshots, color picker, per-site data clearing, permission prompts, and pop-ups only after a click.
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
| `check` | One call looks over a page in light and dark, on a computer and a phone. At most 15 lines: sideways scroll, clipped text, columns out of line, low contrast, console errors, failed requests, each with `file:line` on a dev server and a crop. `data: true` repeats it with empty, very long, many, missing, failing and slow data |
| `save_flow`, `run_flow` | Keep the steps the agent just did under a name and run them again. Passwords are never saved |
| `report` | One HTML page with every check and flow, passed or failed, with pictures |
| `audit` | The details behind `check`, and keyboard focus you cannot see |
| `snapshot`, `wait_for` | Read the page, wait for something |
| `requests`, `console_errors` | GraphQL and REST traffic, filtered by operation name or address, and errors |
| `mock_response` | Fake GraphQL or REST responses, or real ones made empty, long, many or incomplete |
| `evaluate` | Run JavaScript in the agent's own tab |
| `emulate` | Slow network or CPU, offline, time zone, reduced motion |
| `measure` | Load times, layout shift, blocking time, memory, DOM size |
| `screenshot`, `viewport` | Images and sizes |
| `compare` | Two screenshots pixel by pixel, or two pages by role: fonts, spacing, sizes and colours of headings, buttons, fields, tags and tables |

Agents act only in their own tabs. Of yours, they can read the ones on hosts in `agentHosts`; everything else you browse is invisible to them. Tabs of a `private` profile are closed to them.

Files to upload must be in the temp folder, `shotsDir` or a folder listed in `fileRoots`.

### Tests in the background

Add `--isolated` to the MCP command and each agent session gets its own hidden browser with empty cookies, deleted when the session ends. Several agents can then test at once. Add `--show` to watch. `config.mjs` still applies; saved profiles and their sign-ins do not.

### Your Playwright tests

Run the tests a project already has, from the folder of that project. No spec changes and nothing is added to the project:

```sh
node "<data folder>/playwright-test.mjs" e2e/login.spec.ts --workers 5
```

It takes the same arguments as `playwright test` and uses the project's own config, `webServer`, reporters and `@playwright/test`. Each worker gets its own hidden Pair Browser; add `--headed` to watch. When a script of the project starts the tests, set `NODE_OPTIONS="--import=file:///<data folder>/playwright-test.mjs"` instead (write spaces in the path as `%20`).

Only `chromium` projects run in Pair Browser; `firefox` and `webkit` start as usual. Video is not recorded, and a trace holds the steps of the test but not the page. HTTP credentials, proxy and client certificates are not supported and stop the test with a message. A fake clock is shared by the contexts that are open at the same time.

Your own scripts can start it too:

```js
import { launch } from '<data folder>/playwright.mjs';
const browser = await launch(chromium); // instead of chromium.launch()
const context = await browser.newContext();
```

Pages are ordinary Playwright pages. An option that is not supported, such as video, throws an error instead of being ignored.

Both files are in the app's data folder after the first start: `~/Library/Application Support/pair-browser` on macOS, `%APPDATA%\pair-browser` on Windows, `~/.config/pair-browser` on Linux.

## Configure

Without configuration agents can open localhost only. To allow other hosts, block production, add sign-in for test accounts or show test progress, copy [`config.example.mjs`](config.example.mjs) to:

| | |
|---|---|
| macOS | `~/Library/Application Support/pair-browser/config.mjs` |
| Windows | `%APPDATA%\pair-browser\config.mjs` |
| Linux | `~/.config/pair-browser/config.mjs` |

`projects` holds a sign-in for each site, with 2FA codes when it needs them. When a session ends, the agent's next page signs in again by itself. Flows are saved in `flows` next to `config.mjs`, one folder for each project.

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
