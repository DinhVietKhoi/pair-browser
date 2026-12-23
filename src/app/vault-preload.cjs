const { ipcRenderer, webFrame } = require('electron');
if (/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) {
  const early = ipcRenderer.sendSync('ads:early');
  if (early) webFrame.executeJavaScript(early).catch(() => {});
}
if (process.isMainFrame && /^https?:$/.test(location.protocol)) {
  const waking = ipcRenderer.sendSync('tab:waking');
  if (waking?.kept?.origin === location.origin && !sessionStorage.length) for (const [k, v] of waking.kept.items) sessionStorage.setItem(k, v);
  let filled = false;
  let typed = false;
  const visible = (el) => el.getClientRects().length > 0 && !el.disabled && !el.readOnly;
  const password = () => [...document.querySelectorAll('input[type=password]')].filter(visible);
  const userOf = (pass) => {
    const fields = [...(pass.form ?? document).querySelectorAll('input')].filter((i) => visible(i) && ['text', 'email', 'tel', ''].includes(i.getAttribute('type') ?? ''));
    return fields.filter((i) => i.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1) ?? null;
  };
  const put = (el, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  let present = false;
  const fill = async () => {
    if (!present) return;
    const list = password();
    if (filled || list.length !== 1 || list[0].value || list[0].autocomplete === 'new-password') return;
    filled = true;
    const login = await ipcRenderer.invoke('vault:fill').catch(() => null);
    const [pass] = password();
    if (!login || !pass || pass.value) return;
    const user = userOf(pass);
    if (user?.value && user.value !== login.user) return;
    if (user && !user.value) put(user, login.user);
    put(pass, login.pass);
  };
  const remember = (e) => {
    if (!e.isTrusted) return;
    const pass = password().find((p) => p.value);
    if (!pass) return;
    typed = true;
    ipcRenderer.send('vault:typed', { user: userOf(pass)?.value ?? '', pass: pass.value });
    setTimeout(() => typed && !password().length && ipcRenderer.send('vault:done'), 2500);
  };
  document.addEventListener('submit', remember, true);
  document.addEventListener('click', (e) => e.target.closest?.('button, input[type=submit], [role=button]') && remember(e), true);
  document.addEventListener('keydown', (e) => e.key === 'Enter' && remember(e), true);
  document.addEventListener('focusin', (e) => e.target.matches?.('input') && fill(), true);
  const arrive = (e) => {
    if (!e.isTrusted || present) return;
    present = true;
    fill();
  };
  document.addEventListener('pointerdown', arrive, true);
  document.addEventListener('keydown', arrive, true);
  document.addEventListener('DOMContentLoaded', () => {
    let left = 20;
    const look = setInterval(() => {
      fill();
      if (filled || --left <= 0) clearInterval(look);
    }, 700);
  });
}
