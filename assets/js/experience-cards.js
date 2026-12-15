// The experience cards open and close with the button in their title. Without JavaScript they are all open.
// The class is set before the page is drawn, so that the cards do not flash open.
document.documentElement.classList.add('js');

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.experience-card').forEach(card => {
    const button = card.querySelector('.exp-toggle');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      button.setAttribute('aria-expanded', String(card.classList.toggle('is-open')));
    });
  });
});
