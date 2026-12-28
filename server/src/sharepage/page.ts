import { SCRIPT } from './script.js'
import { STYLE } from './style.js'

export { SCRIPT, STYLE }

// The page behind a shared list, the same for everybody: it says nothing of any list, and asks for its own once it runs
// (server/src/share.ts). In one piece, so a slow line fetches it once and then the list. Modules of text and no files of
// their own, since the server is one bundle and only what it imports is in it.
export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no">
<meta name="theme-color" content="#0e0d0c" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#faf8f5" media="(prefers-color-scheme: light)">
<title>A shared list</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div id="none" hidden>
<h1>This list is no longer shared.</h1>
<p>Ask whoever sent you the link for a new one.</p>
</div>
<div id="page">
<header>
<h1 id="name" tabindex="-1">A shared list</h1>
<p id="count">Getting it.</p>
</header>
<form id="who" hidden>
<label for="called">Who is this?</label>
<p>It goes on what you add, take and write. Any name will do.</p>
<div><input id="called" type="text" maxlength="40" autocomplete="given-name" autocapitalize="words" enterkeyhint="done"><button class="btn main" type="submit">That is me</button><button class="btn" type="button" id="skip">Skip</button></div>
</form>
<p id="empty" class="empty" hidden>Add what is needed next.</p>
<ul id="open" class="rows" aria-label="To do"></ul>
<div id="under"></div>
<p id="more" hidden></p>
<form id="add" hidden>
<label class="sr" for="line">Add something. A day in the words counts, like milk by Friday.</label>
<input id="line" type="text" maxlength="300" placeholder="Add: milk by Friday" autocomplete="off" autocapitalize="sentences" enterkeyhint="send">
<button class="btn main" type="submit">Add</button>
</form>
<section id="ticked" hidden>
<h2>Ticked off today</h2>
<ul id="done" class="rows" aria-label="Ticked off today"></ul>
</section>
<p id="off" class="empty" role="status" hidden>No connection. Trying again.</p>
<footer id="foot"><span id="as" hidden><span id="me"></span> <button type="button" id="rename"></button></span><span>Shared from <a href="/" rel="noreferrer">Mayorly</a></span><a href="/privacy" rel="noreferrer">Privacy</a></footer>
</div>
<noscript><p>This list needs JavaScript to show.</p></noscript>
</main>
<div id="said"></div>
<div id="told" class="sr" role="status" aria-live="polite"></div>
<script>${SCRIPT}</script>
</body>
</html>
`
