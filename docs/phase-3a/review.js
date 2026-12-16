// A standalone design selector for the offline review.
(() => {
  const host = document.getElementById('hm-review');
  const designs = host.querySelectorAll('[data-design]');
  for (const button of designs) {
    button.addEventListener('click', () => {
      for (const choice of designs) choice.setAttribute('aria-pressed', choice === button);
      for (const app of host.querySelectorAll('.hm-app')) {
        app.hidden = !app.classList.contains(button.dataset.design);
      }
    });
  }
})();
