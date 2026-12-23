import { activate, createBridge, initialize } from 'react-devtools-inline/backend';

if (window === window.top) {
  const plain = (_key, value) => (ArrayBuffer.isView(value) ? Array.from(value) : value);
  let listeners = [];
  let bridge = null;
  initialize(window);
  window.__pairReactIn = (text) => {
    const message = JSON.parse(text);
    listeners.forEach((listen) => listen(message));
  };
  window.__pairReactStart = () => {
    bridge?.shutdown();
    listeners = [];
    bridge = createBridge(window, {
      listen: (fn) => {
        listeners.push(fn);
        return () => (listeners = listeners.filter((x) => x !== fn));
      },
      send: (event, payload) => window.__pairReact(JSON.stringify({ event, payload }, plain))
    });
    activate(window, { bridge });
  };
}
