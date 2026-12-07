// Where the app runs. Inside WordPress the plugin page sets window.SMNET_PM
// (smnet-price-monitor/includes/class-app.php); on its own (Vite / Spring Boot) it is undefined.
export const WP = typeof window !== "undefined" ? window.SMNET_PM || null : null;

// Features switched on in this host. Standalone: everything.
// Standalone: everything the Spring Boot API has (the catalog screen exists only in WordPress).
const WP_ONLY = ["catalog", "manualPair", "pricing", "cleanup", "auto"];
export const feature = (name) => (WP ? !!(WP.features && WP.features[name]) : !WP_ONLY.includes(name));
