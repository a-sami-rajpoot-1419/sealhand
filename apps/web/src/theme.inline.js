// Runs before the page is drawn, so that nobody sees a flash of the wrong colours.
let theme;
try {
  theme = localStorage.getItem('theme');
} catch {
  // Storage can be blocked entirely. The system setting still works.
}
if (theme !== 'light' && theme !== 'dark') {
  theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
document.documentElement.dataset.theme = theme;
