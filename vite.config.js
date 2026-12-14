import { defineConfig } from 'vite'
import { resolve, parse } from 'path'
import { globSync } from 'fs'

const html_files = globSync('*.html', { cwd: import.meta.dirname })

const input = Object.fromEntries(
    html_files.map((file) => [
        parse(file).name,
        resolve(import.meta.dirname, file),
    ])
)

export default defineConfig({
    build: {
        rolldownOptions: {
            input,
        },
    },
})
