// The look of the page behind a shared list: Mayorly on the phone (src/phone/phone.css), and by daylight where the
// system is light, which the phone itself is not. No fonts are fetched: the name wears the phone's condensed face where
// the system has one like it. Every colour that is read is 4.5 to 1 on its ground, in both.
export const STYLE = `
:root {
  color-scheme: dark light;
  --ground: #0e0d0c; --surface: #181716; --raised: #24221f; --text: #ffffff; --muted: #b4b4b4; --meta: #9a9a9a; --late: #ff8a7a;
  --button: #ffffff; --on-button: #0e0d0c; --ledger: #f0ae3c; --veil: #f0ae3c42; --shade: #7a6032; --ring: var(--ledger);
}
@media (prefers-color-scheme: light) {
  :root {
    --ground: #faf8f5; --surface: #ffffff; --raised: #ebe6df; --text: #1d1b19; --muted: #5a544e; --meta: #6b655f; --late: #b3321f;
    --button: #1d1b19; --on-button: #ffffff; --ring: var(--shade);
  }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--ground); color: var(--text); font: 17px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif; -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent; }
main { max-width: 600px; margin: 0 auto; padding: calc(env(safe-area-inset-top, 0px) + 22px) max(16px, env(safe-area-inset-right, 0px)) calc(env(safe-area-inset-bottom, 0px) + 32px) max(16px, env(safe-area-inset-left, 0px)); }
h1, h2, p, ul { margin: 0; padding: 0; }
h1 { font: 600 34px/1.1 "Barlow Condensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif; overflow-wrap: anywhere; }
h1:focus { outline: none; }
#name { position: relative; padding-left: 25px; }
#name::before { content: ""; position: absolute; left: 0; top: 0.36em; width: 14px; height: 14px; border-radius: 50%; background: var(--ledger); }
h2 { font-size: 14px; font-weight: 600; color: var(--muted); padding: 26px 4px 8px; }
#count { color: var(--meta); font-size: 15px; padding: 5px 0 16px 25px; }
ul { list-style: none; }
.rows { border-radius: 16px; overflow: hidden; }
.rows > li { background: var(--surface); }
.rows > li + li { border-top: 1px solid var(--ground); }
.line { display: flex; align-items: flex-start; }
.words { flex: 1; min-width: 0; padding: 14px 14px 13px 0; }
.look .words, .still .words { padding-left: 16px; }
.title, .note, .does { overflow-wrap: anywhere; }
.level { margin-left: 8px; padding: 1px 5px; border-radius: 6px; background: var(--raised); color: var(--muted); font-size: 13px; font-weight: 600; white-space: nowrap; }
.due { display: block; color: var(--meta); font-size: 14px; }
.due.late { color: var(--late); }
.note { color: var(--muted); font-size: 15px; white-space: pre-wrap; padding-top: 5px; }
.does { font-size: 14px; font-weight: 600; }
.does::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 50%; background: var(--ring); }
.talk { font-size: 15px; color: var(--muted); padding-top: 5px; }
.talk li { overflow-wrap: anywhere; padding: 2px 0; }
.talk b { color: var(--text); font-weight: 600; white-space: pre-wrap; }
.more { flex: none; display: grid; place-items: center; width: 50px; height: 52px; color: var(--meta); }
.more svg { display: block; width: 22px; height: 22px; fill: currentColor; }
.more[aria-expanded="true"] { color: var(--text); }
.do { display: flex; flex-wrap: wrap; gap: 9px; padding: 2px 14px 14px 54px; }
.do form { flex: 1 1 250px; display: flex; gap: 9px; }
button { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: pointer; touch-action: manipulation; }
.tick { flex: none; display: grid; place-items: center; width: 54px; height: 52px; }
.tick i { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--ring); color: transparent; transition: background 120ms, transform 160ms cubic-bezier(0.3, 1.8, 0.5, 1); }
.tick svg { width: 15px; height: 15px; fill: currentColor; }
.tick:active i { transform: scale(0.84); }
.tick[aria-checked="true"] i { background: var(--ledger); border-color: var(--ledger); color: #14110c; }
@media (hover: hover) { .tick:hover i { background: var(--veil); } .tick[aria-checked="true"]:hover i { background: var(--ledger); } }
.over .title { color: var(--muted); text-decoration: line-through; text-decoration-thickness: 1px; }
.lines { padding: 0 0 8px 54px; }
.look .lines { padding-left: 16px; }
.lines li { display: flex; align-items: flex-start; font-size: 15px; }
.lines .tick { width: 40px; height: 44px; margin-left: -8px; }
.lines .tick i { width: 20px; height: 20px; border-radius: 6px; }
.lines .tick svg { width: 12px; height: 12px; }
.lines .words { padding: 11px 14px 10px 2px; }
.look .lines .words { padding: 4px 14px 4px 0; }
.look .lines .over .title::before { content: "\\2713\\00a0"; }
.empty { color: var(--muted); padding: 4px 4px 14px; }
#more { color: var(--meta); font-size: 15px; padding: 12px 4px 0; }
input { font: inherit; color: var(--text); background: var(--raised); border: 0; border-radius: 13px; min-width: 0; width: 100%; height: 48px; padding: 0 15px; }
input::placeholder { color: var(--meta); opacity: 1; }
.btn { height: 48px; padding: 0 18px; border-radius: 13px; background: var(--raised); font-weight: 600; flex: none; }
.btn.main { background: var(--button); color: var(--on-button); }
.btn:active { transform: scale(0.97); }
.btn:disabled { opacity: 0.45; cursor: default; }
#add { position: sticky; bottom: 0; z-index: 2; display: flex; gap: 9px; margin: 0 -16px; padding: 12px 16px calc(env(safe-area-inset-bottom, 0px) + 12px); background: linear-gradient(transparent, var(--ground) 12px); }
#who { background: var(--surface); border-radius: 16px; padding: 15px 16px 16px; margin-bottom: 14px; }
#who label { font-weight: 600; }
#who p { color: var(--muted); font-size: 15px; padding: 3px 0 11px; }
#who div { display: flex; gap: 9px; flex-wrap: wrap; }
#who input { flex: 1 1 260px; }
#said { position: fixed; z-index: 3; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; padding: 0 16px calc(env(safe-area-inset-bottom, 0px) + 14px); pointer-events: none; }
#said.over-add { padding-bottom: 6px; }
#said div { pointer-events: auto; display: flex; align-items: center; gap: 6px; max-width: 568px; min-height: 50px; border-radius: 15px; background: var(--button); color: var(--on-button); padding: 5px 7px 5px 17px; font-size: 16px; box-shadow: 0 0 0 4px var(--ground); animation: up 200ms cubic-bezier(0.2, 1.3, 0.5, 1); }
#said span { padding: 8px 10px 8px 0; overflow-wrap: anywhere; }
#said button { height: 40px; padding: 0 13px; border-radius: 10px; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
#foot { color: var(--meta); font-size: 14px; padding: 30px 4px 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; }
#foot a, #foot button { color: inherit; text-decoration: underline; text-underline-offset: 3px; min-height: 28px; }
#none { padding: 8px 0 4px; }
#none p { color: var(--muted); padding-top: 8px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.tick:focus-visible { outline: none; }
.tick:focus-visible i { outline: 2px solid var(--text); outline-offset: 3px; }
#said button:focus-visible { outline-color: var(--on-button); }
.rows > li { scroll-margin-bottom: 100px; }
.new { animation: in 260ms ease-out; }
@keyframes in { from { opacity: 0; transform: translateY(-5px); } }
@keyframes up { from { opacity: 0; transform: translateY(14px); } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } .btn:active, .tick:active i { transform: none; } }
@media (forced-colors: active) { .tick i { border-color: ButtonText; } .tick[aria-checked="true"] i { background: Highlight; color: HighlightText; forced-color-adjust: none; } }
@media (min-width: 700px) { main { padding-top: 56px; } h1 { font-size: 42px; } }
`.trim()
