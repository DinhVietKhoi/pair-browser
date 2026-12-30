// Copy to config.mjs in the app's data folder (see README). Every field is optional.
export default {
  // Hosts an agent may open. Default: localhost only.
  agentHosts: ['localhost', '127.0.0.1', '*.staging.example.com'],

  // Never loaded, by you or by an agent. Strings, '*.' wildcards, RegExp or (host) => boolean.
  blockedHosts: ['app.example.com', 'api.example.com'],

  // Extra patterns to hide from agents. JWTs and token parameters are hidden already.
  redact: [/session=[^;\s]+/g],

  // Profiles are usually created in the app. List one here only if login() below needs its session.
  // private: agents cannot read these tabs.
  profiles: [{ id: 'admin', label: 'Admin', private: true, url: 'https://staging.example.com' }],

  // Background tabs give their memory back after this many minutes. Default: 10.
  sleepAfterMinutes: 10,

  // Asks GitHub twice a day whether a newer version is out. It never installs without a click.
  checkUpdates: true,

  // Where your downloads go. Default: the system Downloads folder.
  downloadsDir: '~/Downloads',

  // Folders where agents may save screenshots, besides shotsDir and the temp folder.
  shotsDir: '~/Pictures/pair-browser',
  fileRoots: ['~/code'],

  // Read from the dev server's environment or .env files, shown next to the address.
  envVars: ['VITE_API_URL'],

  // Lets agents call login_as. Use test accounts only.
  defaultBase: 'http://localhost:3000',
  async login({ account, base, url, open, currentUrl, cookies, profileFetch, devServer }) {
    await open(url);
    if (!currentUrl().includes('/login')) return { reused: true };
    const res = await profileFetch('admin', `${base}/api/test-session`, { method: 'POST', body: JSON.stringify({ account }) });
    const { session } = await res.json();
    await cookies.set({ url: base, name: 'session', value: session, httpOnly: true });
    await open(url);
    return { reused: false };
  },

  // Several sites: each may have its own sign-in, theme key and 2FA key. What a project leaves out comes from above.
  projects: {
    shop: {
      base: 'https://staging.shop.example.com',
      hosts: ['*.shop.example.com'],
      themeKey: 'shop-theme',
      // Where the page goes when the session has ended. Default: a path with login or signin.
      signedOut: /\/welcome\b/,
      // 'env:NAME' or 'file:~/path', holding the base32 key or the otpauth:// address. Never the key itself.
      totp: 'env:SHOP_TEST_2FA',
      async login({ account, url, open, currentUrl, act, totp }) {
        await open(url);
        if (!currentUrl().includes('/welcome')) return { reused: true };
        await act([
          { do: 'fill', target: { label: 'Email' }, value: account },
          { do: 'fill', target: { label: 'Password' }, value: process.env.SHOP_TEST_PASSWORD },
          { do: 'click', target: { role: 'button', name: 'Sign in' } },
          { do: 'wait', target: { label: 'Code' } }
        ]);
        await act([{ do: 'fill', target: { label: 'Code' }, value: await totp() }, { do: 'press', value: 'Enter' }]);
        await open(url);
      }
    }
  },

  // Polled every 3 seconds for the Tests panel. Return `previous` when nothing changed.
  async progress(previous) {
    return previous ?? { title: 'checkout', running: true, total: 2, rows: [{ id: 'C-1', title: 'Pay by card', status: 'pass' }, { id: 'C-2', title: 'Card declined', status: 'running' }] };
  }
};
