# Matthew Chu, personal site

Live at https://mapuchu.com (GitHub Pages; the domain is set by `CNAME`, DNS is on Cloudflare).

Plain static site: `index.html` + `style.css`, plus `pet.js` (the stick figure).

The page loads the minified `pet.min.js`. After editing `pet.js`, rebuild it:

    ./minify.sh

That regenerates `pet.min.js` with terser and bumps the `?v=` number on its
`<script>` tag in `index.html` so browsers fetch the new file. (Needs Node.)

## Run locally

    ./serve.sh

then open http://localhost:3000. (Needs Python 3, which macOS ships with.)

## To do

- Add minibusboard once it has a URL.
