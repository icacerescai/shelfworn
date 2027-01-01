// An address that names where it goes has no door (site.css, main.js). It is said before the first picture: this goes at the
// end of the site's /theme-start.js (build.mjs). `:target` would be told only once all has loaded, and the door seen until then.
if (['#look', '#download', '#support'].includes(location.hash)) document.documentElement.dataset.straight = ''
