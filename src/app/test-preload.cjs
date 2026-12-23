const { ipcRenderer } = require('electron');
if (process.isMainFrame) {
  let trying = false;
  window.addEventListener('beforeunload', () => {
    if (trying || !navigator.userActivation.hasBeenActive) return;
    trying = true;
    const leave = document.createEvent('BeforeUnloadEvent');
    leave.initEvent('beforeunload', false, true);
    window.dispatchEvent(leave);
    trying = false;
    if (leave.defaultPrevented || leave.returnValue !== '') ipcRenderer.sendSync('test:leave');
  });
}
