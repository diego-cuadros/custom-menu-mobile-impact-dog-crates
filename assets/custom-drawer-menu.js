document.addEventListener('click', function (event) {
  console.log("click bottomless!");
    const toggleLink = event.target.closest('.dc_dropdown_toggle');
    if (!toggleLink) return;
    event.preventDefault();

    const parentLi = toggleLink.closest('.dc-custom-link-item');
    const submenu = parentLi.querySelector('.dc_sub-menu-box');
    const chevron = toggleLink.querySelector('.icon-chevron, svg');

    if (submenu) {
      const isOpen = submenu.classList.toggle('is-open');

      if (chevron) {
        chevron.style.transition = 'transform 0.3s ease';
        chevron.style.transform = isOpen ? 'rotate(180deg)' : 'rotate(0deg)';
      }
      toggleLink.setAttribute('aria-expanded', isOpen);
    }
  });