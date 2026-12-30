globalThis.HARMONIOUS_ACCOUNTS=true;
await import('./app.mjs');

// Practice runs in its own tab, with fictional accounts and no live API.
const practice=document.createElement('a');
practice.id='open-practice';
practice.href='/practice';
practice.target='_blank';
practice.rel='noopener noreferrer';
practice.textContent='Practice spaces';
practice.setAttribute('aria-label','Practice spaces with fictional members (opens in a new tab)');
document.getElementById('account-signout')?.before(practice);
