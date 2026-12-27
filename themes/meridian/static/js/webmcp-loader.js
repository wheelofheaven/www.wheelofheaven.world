// Loads the WebMCP tool bundle only where an agent can use it. The spec
// (https://webmachinelearning.github.io/webmcp/) puts the entry point on
// `document.modelContext`; the older `navigator.modelContext` is what
// polyfills and readiness scanners shim into browsers with no native API.
// Either one means an agent is listening, so fetch webmcp.bundle.js and let
// it register the tools. Everyone else pays for this stub alone.
//
// The site build fingerprints the optional bundle in partials/scripts.html.
(function () {
    if (!(document.modelContext || navigator.modelContext)) return;
    const s = document.createElement("script");
    s.src = document.querySelector("[data-webmcp-src]").dataset.webmcpSrc;
    s.async = true;
    document.head.appendChild(s);
})();
