// Verify the same standalone HTML a user opens, without starting a web server.
process.argv[2] = new URL('../糯记卡片.html', import.meta.url).href
await import('./content.e2e.mjs')
await import('./library.e2e.mjs')
await import('./layout.e2e.mjs')
await import('./drag.e2e.mjs')
await import('./views.e2e.mjs')
await import('./sync.e2e.mjs')
await import('./portable.e2e.mjs')
await import('./images.e2e.mjs')
