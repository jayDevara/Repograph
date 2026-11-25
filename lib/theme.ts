// Runs before paint; system mode stays in CSS so OS changes apply immediately.
export const themeScript = `(function(){try{var t=localStorage.getItem('repograph-theme');document.documentElement.dataset.theme=t==='light'||t==='dark'?t:'system'}catch{}})()`;
