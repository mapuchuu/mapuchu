# Matthew Chu, personal site

Plain static site: `index.html` + `style.css`, plus `pet.js` (the stick figure).

The page loads the minified `pet.min.js`. After editing `pet.js`, rebuild it:

    npx terser pet.js -c -m -o pet.min.js

and bump the `?v=` number on its `<script>` tag in `index.html`.

## Run locally

    ./serve.sh

then open http://localhost:3000. (Needs Python 3, which macOS ships with.)

## To do

- Add minibusboard once it has a URL.
