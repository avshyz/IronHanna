/** The app was opened from its home-screen icon (set on <html> by the script in index.html), not in a browser tab. */
export const homeScreen = typeof document !== 'undefined' && document.documentElement.classList.contains('standalone')
