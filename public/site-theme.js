const root = document.documentElement;
const key = "mh-wilds:theme";
function apply() {
  try {
    const theme = localStorage.getItem(key);
    if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  } catch { /* Keep the default when storage is unavailable. */ }
}
apply();
window.addEventListener("storage", (event) => {
  if (event.key === key) apply();
});
