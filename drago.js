/*
 * Drago: shows a web page in the visitor's Indian language, using translation files you host.
 *
 * Install (put drago.js and a translations/ folder next to your pages):
 *   <script src="drago.js" data-langs="hi,bn,mr,te,ta,gu,kn" data-base="translations/" defer></script>
 *   translations/hi.json etc: { "Exact English text": "Translation", ... }
 *
 * Which language a visitor gets: ?lang=xx, then their saved choice, then their browser's language list.
 *   data-auto="first" (default): the first entry that is the page's own language or one of data-langs wins.
 *   data-auto="any": skip the page's own language and take the first supported one.
 *   data-auto="off": never switch automatically.
 *   The page's own language is <html lang> (default "en"), or data-source="en".
 *   If the page stays as it is but the browser also lists a supported language, a small dismissible
 *   button offers it (data-suggest="off" disables; it is not shown when the picker is off).
 *
 * Known limits:
 *   - Exact match only, one text node at a time. Text containing live values (prices, names, counts) needs
 *     the full final sentence in the file; a sentence split by <b>, <a> etc. is matched piece by piece.
 *   - Text inside images, CSS content, iframes and shadow DOM is not translated.
 *   - Search engines may not index text changed in the browser.
 *   - <input type="submit" value="..."> with a name sends the translated value to your server.
 *     Use <button value="..."> where the server depends on the value.
 * Opt out any element with translate="no" or data-drago-skip. Hide the picker with data-picker="off".
 */
(function () {
  'use strict';

  var DEFAULT_SOURCE = 'en';
  var STORE_KEY = 'drago:lang';
  var DISMISS_KEY = 'drago:dismissed';
  var NAMES = {
    en: 'English', hi: 'हिन्दी', bn: 'বাংলা', mr: 'मराठी', te: 'తెలుగు',
    ta: 'தமிழ்', gu: 'ગુજરાતી', kn: 'ಕನ್ನಡ'
  };
  var ENGLISH_NAMES = {
    en: 'English', hi: 'Hindi', bn: 'Bengali', mr: 'Marathi', te: 'Telugu',
    ta: 'Tamil', gu: 'Gujarati', kn: 'Kannada'
  };
  var ATTRS = ['placeholder', 'title', 'alt', 'aria-label', 'value'];
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, NOSCRIPT: 1, TEMPLATE: 1 };

  /* ---- pure logic (tested in Node) ---- */

  function normalize(text) {
    return String(text).replace(/\s+/g, ' ').trim();
  }

  function parseLangs(value) {
    var seen = [];
    String(value || '').split(',').forEach(function (part) {
      var code = part.trim().toLowerCase();
      if (/^[a-z]{2,3}(-[a-z0-9]+)*$/.test(code) && seen.indexOf(code) === -1) seen.push(code);
    });
    return seen;
  }

  function primarySubtag(tag) {
    return String(tag || '').trim().split('-')[0].toLowerCase();
  }

  // Returns a supported code, the page's own language (`source`), or null if the value means nothing here.
  // "original" always means the page's own language; so does "en" unless English is a translation.
  function resolveCode(value, langs, source) {
    source = source || DEFAULT_SOURCE;
    if (typeof value !== 'string') return null;
    var code = value.trim().toLowerCase();
    if (code === 'original' || code === source) return source;
    if (langs.indexOf(code) !== -1) return code;
    return code === DEFAULT_SOURCE ? source : null;
  }

  function langFromQuery(search) {
    var match = /[?&]lang=([^&#]*)/.exec(search || '');
    return match ? match[1] : null;
  }

  // The first browser language that is supported; with `stopAtSource`, the page's own language also counts.
  function firstPreferred(preferred, langs, source, stopAtSource) {
    for (var i = 0; i < (preferred || []).length; i++) {
      var primary = primarySubtag(preferred[i]);
      if (primary === source) {
        if (stopAtSource) return source;
      } else if (langs.indexOf(primary) !== -1) {
        return primary;
      }
    }
    return null;
  }

  // First match wins: ?lang=, saved choice, browser languages (according to `auto`), the page's own language.
  function chooseLanguage(options) {
    var langs = options.langs || [];
    var source = options.source || DEFAULT_SOURCE;
    var chosen = resolveCode(options.query, langs, source) || resolveCode(options.saved, langs, source);
    if (chosen) return chosen;
    if (options.auto === 'off') return source;
    return firstPreferred(options.preferred, langs, source, options.auto !== 'any') || source;
  }

  // A language to offer when the page was left as it is without the visitor having chosen that, else null.
  function suggestLanguage(options) {
    var langs = options.langs || [];
    var source = options.source || DEFAULT_SOURCE;
    if (options.dismissed || resolveCode(options.query, langs, source) ||
        resolveCode(options.saved, langs, source)) return null;
    if (chooseLanguage(options) !== source) return null;
    return firstPreferred(options.preferred, langs, source, false);
  }

  // Translation of `text` with its leading and trailing whitespace kept, or null if there is none.
  function lookup(dictionary, text) {
    if (!dictionary) return null;
    var key = normalize(text);
    if (!key || !Object.prototype.hasOwnProperty.call(dictionary, key)) return null;
    var value = dictionary[key];
    if (typeof value !== 'string' || !value) return null;
    return /^\s*/.exec(text)[0] + value + /\s*$/.exec(text)[0];
  }

  // Re-keys a loaded file so that stray whitespace in its keys does not stop a match.
  function prepareDictionary(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var out = Object.create(null);
    Object.keys(raw).forEach(function (key) { out[normalize(key)] = raw[key]; });
    return out;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalize: normalize, parseLangs: parseLangs, resolveCode: resolveCode,
      langFromQuery: langFromQuery, chooseLanguage: chooseLanguage, suggestLanguage: suggestLanguage,
      lookup: lookup, prepareDictionary: prepareDictionary
    };
  }

  /* ---- browser ---- */

  if (typeof window === 'undefined' || typeof document === 'undefined' || window.Drago) return;

  var script = document.currentScript || document.querySelector('script[src*="drago"]');
  function option(name, fallback) {
    var value = script && script.getAttribute(name);
    return value === null || value === undefined ? fallback : value;
  }

  var langs = parseLangs(option('data-langs', 'hi,bn,mr,te,ta,gu,kn'));
  var base = option('data-base', 'translations/');
  var showPicker = option('data-picker', 'on') !== 'off';
  var originalHtmlLang = document.documentElement.getAttribute('lang');
  var source = primarySubtag(option('data-source', originalHtmlLang)) || DEFAULT_SOURCE;
  var auto = option('data-auto', 'first');
  var suggest = option('data-suggest', 'on') !== 'off';
  var targets = langs.filter(function (code) { return code !== source; });

  var textRecords = new WeakMap(); // text node -> { original, applied }
  var attrRecords = new WeakMap(); // element -> { attribute: { original, applied } }
  var files = {};                  // code -> promise of dictionary
  var dictionary = null;
  var current = source;
  var request = 0;
  var select = null;
  var pill = null;

  function skipsSelf(el) {
    return SKIP_TAGS[el.nodeName.toUpperCase()] === 1 ||
      el.getAttribute('translate') === 'no' ||
      el.hasAttribute('data-drago-skip') ||
      (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false');
  }

  function isSkipped(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (skipsSelf(el)) return true;
    }
    return false;
  }

  // Given what is in the page now, returns what should be there, updating the record.
  function next(record, value) {
    // If the page itself changed the value since we wrote it, that is the new original.
    if (value !== record.applied) record.original = value;
    var translated = lookup(dictionary, record.original);
    record.applied = translated === null ? record.original : translated;
    return record.applied;
  }

  function translateText(node) {
    var value = node.nodeValue;
    var record = textRecords.get(node);
    if (!record) {
      if (lookup(dictionary, value) === null) return;
      record = { original: value, applied: value };
      textRecords.set(node, record);
    }
    var wanted = next(record, value);
    if (wanted === value) return;
    var parent = node.parentNode;
    // An <option> without a value submits its text, so pin the original before translating it.
    if (parent && parent.nodeName === 'OPTION' && !parent.hasAttribute('value')) {
      parent.setAttribute('value', normalize(record.original));
    }
    node.nodeValue = wanted;
  }

  function translateAttribute(el, name) {
    if (name === 'value' &&
        !(el.nodeName === 'INPUT' && /^(button|submit|reset)$/i.test(el.getAttribute('type') || ''))) return;
    var value = el.getAttribute(name);
    if (value === null) return;
    var records = attrRecords.get(el);
    var record = records && records[name];
    if (!record) {
      if (lookup(dictionary, value) === null) return;
      if (!records) attrRecords.set(el, records = {});
      record = records[name] = { original: value, applied: value };
    }
    var wanted = next(record, value);
    if (wanted !== value) el.setAttribute(name, wanted);
  }

  function translateAttributes(el) {
    for (var i = 0; i < ATTRS.length; i++) translateAttribute(el, ATTRS[i]);
  }

  // Assumes the ancestors of `node` have already been checked.
  function walk(node) {
    if (node.nodeType === 3) {
      translateText(node);
    } else if (node.nodeType === 1) {
      // A textarea's content is the visitor's; its placeholder is still ours to translate.
      if (skipsSelf(node)) return;
      translateAttributes(node);
      if (node.nodeName === 'TEXTAREA') return;
      for (var child = node.firstChild; child; child = child.nextSibling) walk(child);
    }
  }

  function inTextarea(node) {
    return node && node.nodeName === 'TEXTAREA';
  }

  function onMutations(mutations) {
    try {
      mutations.forEach(function (mutation) {
        var target = mutation.target;
        if (mutation.type === 'characterData') {
          if (!inTextarea(target.parentNode) && !isSkipped(target.parentNode)) translateText(target);
        } else if (mutation.type === 'attributes') {
          if (!isSkipped(target)) translateAttribute(target, mutation.attributeName);
        } else if (!inTextarea(target) && !isSkipped(target)) {
          Array.prototype.forEach.call(mutation.addedNodes, function (node) {
            if (node.parentNode) walk(node);
          });
        }
      });
    } catch (error) { /* never break the host page */ }
  }

  function save(key, value) {
    try { window.localStorage.setItem(key, value); } catch (error) { /* storage blocked */ }
  }

  function saved(key) {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }

  // If the address says ?lang=, keep it in step so a reload does not undo the visitor's choice.
  function updateAddress(code) {
    try {
      if (langFromQuery(window.location.search) === null) return;
      var url = new URL(window.location.href);
      url.searchParams.set('lang', code);
      window.history.replaceState(window.history.state, '', url.href);
    } catch (error) { /* not essential */ }
  }

  function load(code) {
    if (code === source) return Promise.resolve(null);
    if (!files[code]) {
      files[code] = fetch(base + code + '.json')
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(prepareDictionary)
        .then(function (result) {
          if (!result) throw new Error('not a translation file');
          return result;
        });
      files[code].catch(function () { delete files[code]; }); // allow a later retry
    }
    return files[code];
  }

  function apply(code, loaded) {
    var changed = code !== current;
    dictionary = loaded;
    current = code;
    var html = document.documentElement;
    if (code !== source) html.setAttribute('lang', code);
    else if (originalHtmlLang !== null) html.setAttribute('lang', originalHtmlLang);
    else html.removeAttribute('lang');
    walk(html);
    if (select) select.value = code;
    if (changed) {
      document.dispatchEvent(new CustomEvent('drago:change', { detail: { language: code } }));
    }
  }

  // Resolves to the language that is active afterwards. Never rejects.
  function change(value, remember) {
    var code = resolveCode(value, targets, source);
    if (!code) return Promise.resolve(current);
    var mine = ++request;
    return load(code).then(function (loaded) {
      if (mine !== request) return current; // a newer choice won
      apply(code, loaded);
      if (remember) {
        save(STORE_KEY, code);
        updateAddress(code);
        removeSuggestion();
      }
      return current;
    }).catch(function () {
      if (mine === request && select) select.value = current;
      return current;
    });
  }

  // Removing the focused button would drop keyboard users to the top of the page.
  function removeSuggestion() {
    if (!pill) return;
    var hadFocus = pill.contains(document.activeElement);
    pill.parentNode.removeChild(pill);
    pill = null;
    if (hadFocus && select) select.focus();
  }

  function addSuggestion(code) {
    function button(label, onClick) {
      var el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', label);
      el.addEventListener('click', onClick);
      pill.appendChild(el);
      return el;
    }
    pill = document.createElement('div');
    pill.className = 'drago-suggest';
    var name = document.createElement('span');
    name.lang = code;
    name.textContent = NAMES[code] || code;
    button('Switch to ' + (ENGLISH_NAMES[code] || code), function () { change(code, true); }).appendChild(name);
    button('Dismiss suggestion', function () {
      save(DISMISS_KEY, '1');
      removeSuggestion();
    }).textContent = '\u00d7';
    select.parentNode.insertBefore(pill, select.previousSibling); // before the picker's label
  }

  function addPicker() {
    var style = document.createElement('style');
    style.textContent =
      '.drago-picker{position:fixed;right:12px;bottom:12px;z-index:2147483647;margin:0;padding:0;display:flex;gap:8px;align-items:center}' +
      '.drago-suggest{display:flex;background:#fff;border:2px solid #333;border-radius:999px;box-shadow:0 2px 10px rgba(0,0,0,.25)}' +
      '.drago-picker .drago-suggest button{flex:0 0 auto;font:16px/1.5 system-ui,sans-serif;color:#111;background:none;' +
      'border:0;margin:0;padding:0 14px;min-height:40px;min-width:40px;width:auto;border-radius:999px 0 0 999px;' +
      'cursor:pointer;white-space:nowrap}' +
      '.drago-picker .drago-suggest button+button{border-left:1px solid #bbb;padding:0 8px;border-radius:0 999px 999px 0}' +
      '.drago-picker .drago-suggest button:focus-visible{outline:3px solid #1a5fd0;outline-offset:2px}' +
      '.drago-picker label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
      '.drago-picker select{font:16px/1.5 system-ui,sans-serif;color:#111;background:#fff;border:2px solid #333;' +
      'border-radius:8px;padding:8px 10px;min-height:44px;max-width:calc(100vw - 24px);box-shadow:0 2px 10px rgba(0,0,0,.25);cursor:pointer}' +
      '.drago-picker select:focus-visible{outline:3px solid #1a5fd0;outline-offset:2px}' +
      '@media print{.drago-picker{display:none}}';
    var box = document.createElement('div');
    box.className = 'drago-picker';
    box.setAttribute('translate', 'no');
    box.setAttribute('data-drago-skip', '');
    var label = document.createElement('label');
    label.setAttribute('for', 'drago-language');
    label.setAttribute('lang', 'en');
    label.textContent = 'Choose language';
    select = document.createElement('select');
    select.id = 'drago-language';
    [source].concat(targets).forEach(function (code) {
      var item = document.createElement('option');
      item.value = code;
      item.lang = code;
      item.textContent = NAMES[code] || code;
      select.appendChild(item);
    });
    select.value = current;
    select.addEventListener('change', function () { change(select.value, true); });
    box.appendChild(label);
    box.appendChild(select);
    (document.head || document.documentElement).appendChild(style);
    document.body.appendChild(box);
  }

  window.Drago = {
    setLanguage: function (code) { return change(code, true); },
    get language() { return current; },
    get languages() { return [source].concat(targets); }
  };

  function start() {
    try {
      if (showPicker) addPicker();
      new MutationObserver(onMutations).observe(document.documentElement, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS
      });
      var preferred = navigator.languages || (navigator.language ? [navigator.language] : []);
      var options = {
        query: langFromQuery(window.location.search), saved: saved(STORE_KEY), dismissed: saved(DISMISS_KEY),
        preferred: preferred, langs: targets, source: source, auto: auto
      };
      var offer = suggestLanguage(options);
      if (offer && suggest && showPicker) addSuggestion(offer);
      change(chooseLanguage(options), false);
    } catch (error) { /* never break the host page */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
