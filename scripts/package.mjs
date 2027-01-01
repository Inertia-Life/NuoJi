import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'

// Keep the offline copy and GitHub Pages byte-identical.
mkdirSync('docs', { recursive: true })
copyFileSync('dist/index.html', '糯记卡片.html')
copyFileSync('dist/index.html', 'docs/index.html')
copyFileSync('THIRD_PARTY_NOTICES.txt', 'docs/THIRD_PARTY_NOTICES.txt')
writeFileSync('docs/.nojekyll', '')
