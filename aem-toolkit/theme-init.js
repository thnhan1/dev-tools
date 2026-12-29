(() => {
  try {
    const stored = localStorage.getItem('color-scheme');
    if (stored === 'dark' || stored === 'light') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = stored;
    }
  } catch {
    // Ignore storage access errors.
  }
})();
