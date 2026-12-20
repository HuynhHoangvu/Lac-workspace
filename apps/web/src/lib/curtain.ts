// The black LẠC cover that hides the jump between the login page and the app. It lives outside
// React so that it survives the route change it covers.
let el: HTMLDivElement | null = null;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Lowers the cover. Resolves when the screen is hidden. */
export async function dropCurtain(): Promise<void> {
  if (el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el = document.createElement("div");
  el.className = "lac-curtain";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = "<span>LẠC</span>";
  document.body.append(el);
  setTimeout(liftCurtain, 5000); // never leave the screen covered if a page fails to load
  await wait(420);
}

/** Raises the cover. Called by every page once it is on screen; does nothing without a cover. */
export function liftCurtain() {
  const leaving = el;
  if (!leaving) return;
  el = null;
  leaving.classList.add("is-lifting");
  setTimeout(() => leaving.remove(), 600);
}
