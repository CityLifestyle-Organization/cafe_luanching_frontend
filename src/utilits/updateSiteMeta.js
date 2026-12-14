import cityLifestyleFavicon from "../assets/images/logo/city-lifestyle-favicon.png";

// Tab title + favicon per route:
//  - Home page ("/")  -> City Lifestyle favicon and title
//  - every other page -> Achieve favicon and title (files in /public, see FAVICON_SETUP.md)
const ACHIEVE_FAVICON = "/favicon.png";
const ACHIEVE_TITLE = "Achieve";
const CITY_FAVICON = cityLifestyleFavicon;
const CITY_TITLE = "City Lifestyle";

// The argument is ignored; kept so existing callers
// (updateSiteMeta(isPrivate) in App.jsx) keep working unchanged.
// It runs on every route change, so it reads the current path itself.
export const updateSiteMeta = () => {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const isHome = path === "/";

  document.title = isHome ? CITY_TITLE : ACHIEVE_TITLE;

  let favicon = document.querySelector('link[rel="icon"]');

  if (!favicon) {
    favicon = document.createElement("link");
    favicon.rel = "icon";
    document.head.appendChild(favicon);
  }

  favicon.type = isHome ? "image/png" : "image/png";
  favicon.href = isHome ? CITY_FAVICON : ACHIEVE_FAVICON;
};