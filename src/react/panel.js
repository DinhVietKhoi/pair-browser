import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createBridge, createStore, initialize } from 'react-devtools-inline/frontend';

const wall = {
  listen(fn) {
    return window.pairReact.on((text) => fn(JSON.parse(text)));
  },
  send: (event, payload) => window.pairReact.send(JSON.stringify({ event, payload }))
};
const bridge = createBridge(window, wall);
const store = createStore(bridge);
const DevTools = initialize(window, { bridge, store });
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
createRoot(document.getElementById('root')).render(createElement(DevTools, { browserTheme: dark ? 'dark' : 'light', showTabBar: true }));
store.addListener('roots', () => (document.getElementById('none').hidden = store.roots.length > 0));
window.pairReact.ready();
