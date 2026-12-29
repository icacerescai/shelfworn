// shelfworn.dev/discord goes on to the invitation, and leaves no step in the history to come back to. By script and not
// by a refresh in the page: some of what reads a page for its card follows a refresh, and Discord's has no picture.
location.replace(/** @type {HTMLAnchorElement} */ (document.querySelector('main a')).href)
