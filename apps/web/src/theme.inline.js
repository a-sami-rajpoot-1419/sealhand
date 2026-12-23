// Runs before the page is drawn.

// Encryption needs a secure address. The host also answers plain http, and only some browsers know by
// themselves that this address is always secure.
if (!self.isSecureContext) self.location.protocol = 'https:';

// Nobody should see a flash of the wrong colours.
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
