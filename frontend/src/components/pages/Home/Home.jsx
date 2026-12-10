import HomePage from "../../../site/pages/HomePage";

/**
 * Public Home Page. The page itself lives with the rest of the public site
 * (src/site/pages/HomePage.jsx); this entry is kept so the router and tests
 * import Home from the same place as before.
 */
export default function Home({ navigateTo }) {
  return <HomePage navigateTo={navigateTo} />;
}
