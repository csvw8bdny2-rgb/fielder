(function () {
  const defaultLabels = new Set(['', 'fieldon', 'fielder']);

  function defaultLogoLabel(value) {
    const label = String(value || '').trim();
    return defaultLabels.has(label.toLowerCase()) ? 'Fielder' : label;
  }

  // Keep the platform wordmark visible and preserve any tenant-specific logo text.
  function renderTenantLogo(element, value) {
    if (!element) return;
    const label = defaultLogoLabel(value);
    const image = document.createElement('img');
    image.src = '/assets/brand/fieldon-horizontal-dark.svg';
    image.alt = 'Fielder';
    image.className = 'fielder-brand-wordmark';
    element.replaceChildren(image);
    if (label !== 'Fielder') {
      const badge = document.createElement('span');
      badge.className = 'fielder-tenant-badge';
      badge.textContent = label;
      badge.title = label;
      element.appendChild(badge);
    }
  }

  window.FielderBrand = { defaultLogoLabel, renderTenantLogo };
})();
